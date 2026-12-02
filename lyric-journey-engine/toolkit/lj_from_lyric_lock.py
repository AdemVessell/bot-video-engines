#!/usr/bin/env python3
"""Convert arkhe-lyric-lock timed.json into the formats Lyric Video Bot already accepts.

Outputs (any combination):
  --out-response FILE   ElevenLabs-shaped JSON for
                        `lj_align_window.py --response` or `lj align --response`
                        {characters: [{text, start, end}],
                         words: [{text, start, end, loss}],
                         loss: float}
  --out-timing FILE     arkhe.lyric_journey.timing/v1 (output / project-song clock)
  --out-window-timing FILE
                        arkhe.lyric_journey.window_timing/v1 (clip / song / output)

The lyric *sheet* is the text. timed.json only supplies times. Sheet tokens are
emitted byte-for-byte (punctuation included). Times are mapped with the same
letter-level difflib used by the engine's align_elevenlabs.convert().

Clocks:
  song     timed.json seconds (the audio Lyric Lock was run on)
  window   song - window_start          (project song = exact window wav)
  cut      song - cut_start             (padded window.wav for lj_align_window)

  output_time = (song_time - window_start) + offset

Example — Made Well neon window, then feed lj_align_window:

  python3 $LJ_TOOLS/lj_from_lyric_lock.py timed.json \\
      --lyrics window_lyrics.txt --window 33.000,59.118 --pad 0.5 \\
      --time-origin cut --out-response elevenlabs_response.json

  python3 $LJ_TOOLS/lj_align_window.py \\
      --audio SONG --transcript FILE --lyrics window_lyrics.txt \\
      --window 33.000,59.118 --pad 0.5 --offset 0 \\
      --response elevenlabs_response.json --outdir DIR
"""
from __future__ import annotations

import argparse
import difflib
import hashlib
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

SCHEMA_TIMING = "arkhe.lyric_journey.timing/v1"
SCHEMA_WINDOW = "arkhe.lyric_journey.window_timing/v1"
MIN_WORD = 0.04

# Reused from lyric-journey align_elevenlabs / mode_a: letters only, keep apostrophes.
_NON_LETTER = re.compile(r"[^a-z0-9']")


def sha256_text(s: str) -> str:
    return hashlib.sha256(s.encode("utf-8")).hexdigest()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()


def norm(s: str) -> str:
    return _NON_LETTER.sub("", s.lower())


def parse_sheet_lines(text: str) -> list[dict]:
    """Display lines and whitespace-split tokens, skipping blank / [section] / # lines."""
    lines = []
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or line.startswith("["):
            continue
        tokens = [t for t in line.split() if t]
        if not tokens:
            continue
        lines.append({"id": f"L{len(lines)}", "text": line, "tokens": tokens})
    return lines


def sheet_words(lines: list[dict]) -> list[dict]:
    words = []
    for L in lines:
        for tok in L["tokens"]:
            words.append({
                "id": f"W{len(words)}",
                "text": tok,  # byte-for-byte sheet token
                "line_id": L["id"],
                "section": None,
            })
    return words


def load_lock_words(timed: dict) -> list[dict]:
    raw = timed.get("words") or []
    out = []
    for w in raw:
        if w.get("unplaced"):
            continue
        text = w.get("text")
        if text is None or w.get("start") is None or w.get("end") is None:
            continue
        # Skip CTC star / blank tokens if they ever leak through
        if str(text).strip() in {"", "*", "-"}:
            continue
        conf = w.get("confidence")
        try:
            conf_f = float(conf) if conf is not None else None
        except (TypeError, ValueError):
            conf_f = None
        # ElevenLabs "loss" is ~1; higher is worse. Map confidence in [0,1] to 1-conf.
        if conf_f is None:
            loss = 1.0
        else:
            loss = max(0.0, 1.0 - conf_f)
        out.append({
            "text": str(text),
            "start": float(w["start"]),
            "end": float(w["end"]),
            "confidence": conf_f,
            "loss": loss,
            "source": w.get("source"),
            "line_id": w.get("line_id"),
        })
    out.sort(key=lambda w: (w["start"], w["end"]))
    return out


def in_window(w: dict, lo: float, hi: float) -> bool:
    mid = 0.5 * (w["start"] + w["end"])
    # Keep a word if its mid, start, or end overlaps the padded window.
    return not (w["end"] < lo or w["start"] > hi or mid < lo - 1e-9 and w["end"] < lo)


def shift_words(words: list[dict], origin: float) -> list[dict]:
    out = []
    for w in words:
        nw = dict(w)
        nw["start"] = round(w["start"] - origin, 5)
        nw["end"] = round(w["end"] - origin, 5)
        out.append(nw)
    return out


def _letter_hits(sheet: list[dict], reply: list[dict], s0: int, s1: int, r0: int, r1: int) -> dict[int, list[int]]:
    """Letter-level hits for a subspan (sheet[s0:s1] vs reply[r0:r1]), keys are global sheet indices."""
    s_chars, s_owner, r_chars, r_owner = [], [], [], []
    for i in range(s0, s1):
        for c in norm(sheet[i]["text"]):
            s_chars.append(c)
            s_owner.append(i)
    for j in range(r0, r1):
        for c in norm(reply[j]["text"]):
            r_chars.append(c)
            r_owner.append(j)
    hits: dict[int, list[int]] = {i: [] for i in range(s0, s1)}
    if not s_chars or not r_chars:
        return hits
    sm = difflib.SequenceMatcher(a=s_chars, b=r_chars, autojunk=False)
    for tag, a, b, c, d in sm.get_opcodes():
        if tag != "equal":
            continue
        for k in range(b - a):
            hits[s_owner[a + k]].append(r_owner[c + k])
    return hits


def map_sheet_times(sheet: list[dict], reply: list[dict]) -> tuple[list[dict], list[dict]]:
    """Map reply times onto sheet tokens. Sheet text is unchanged.

    Token-level SequenceMatcher runs first so a timed word that is *not* on the
    display sheet (e.g. an omitted "(Oh-oh-oh-oh)") is skipped instead of
    having its letters donate time to a neighbour like "(On". Letter-level
    mapping is used only inside unmatched blocks, which covers punctuation
    splits ("(On" / "way)" vs "On" / "way") and a single reply token that
    covers a whole phrase.
    """
    hits: dict[int, list[int]] = {i: [] for i in range(len(sheet))}
    s_toks = [norm(w["text"]) for w in sheet]
    r_toks = [norm(w["text"]) for w in reply]
    if s_toks and r_toks:
        sm = difflib.SequenceMatcher(a=s_toks, b=r_toks, autojunk=False)
        for tag, a, b, c, d in sm.get_opcodes():
            if tag == "equal":
                for k in range(b - a):
                    # 1:1 token; every letter of the sheet token is owned by this reply word
                    i, j = a + k, c + k
                    hits[i].extend([j] * (len(s_toks[i]) or 1))
            elif tag in {"replace", "delete", "insert"}:
                # insert (b==a, d>c): extra reply words, ignored.
                # delete / replace: letter-level on this subspan only.
                if a < b and c < d:
                    sub = _letter_hits(sheet, reply, a, b, c, d)
                    for i, js in sub.items():
                        hits[i].extend(js)

    # which sheet words landed in each reply word, with letter counts
    # which sheet words landed in each reply word, with letter counts
    shares: dict[int, list[tuple[int, int]]] = {j: [] for j in range(len(reply))}
    for i, owners in hits.items():
        if not owners:
            continue
        # unique reply words in order, count letters
        counts: dict[int, int] = {}
        order = []
        for j in owners:
            if j not in counts:
                order.append(j)
                counts[j] = 0
            counts[j] += 1
        for j in order:
            shares[j].append((i, counts[j]))

    spans: dict[int, list[tuple[float, float]]] = {i: [] for i in range(len(sheet))}
    for j, owners in shares.items():
        if not owners:
            continue
        s, e = reply[j]["start"], reply[j]["end"]
        total = sum(c for _, c in owners) or 1
        acc = 0
        for i, cnt in owners:
            spans[i].append((s + (e - s) * acc / total, s + (e - s) * (acc + cnt) / total))
            acc += cnt

    words, review = [], []
    for i, w in enumerate(sheet):
        letters = norm(w["text"])
        n_letters = len(letters) or 1
        n_hits = len(hits.get(i) or [])
        cov = n_hits / n_letters
        out = dict(w, start=None, end=None, loss=None, coverage=round(cov, 3), source="aligned")
        if spans[i]:
            out["start"] = min(s for s, _ in spans[i])
            out["end"] = max(e for _, e in spans[i])
            losses = [reply[j]["loss"] for j in hits[i] if reply[j].get("loss") is not None]
            out["loss"] = sum(losses) / len(losses) if losses else None
            if len({j for j in hits[i]}) and any(len(shares[j]) > 1 for j in set(hits[i])):
                review.append((i, "shares one aligned word with its neighbour; the span was divided by letters"))
            if cov < 0.99:
                review.append((i, f"only {cov:.0%} of its letters aligned"))
        else:
            out["source"] = "interpolated"
            review.append((i, "not aligned; placed evenly in the gap around it"))
        words.append(out)
    return words, review


def interpolate(words: list[dict], duration: float) -> None:
    i, n = 0, len(words)
    while i < n:
        if words[i]["start"] is not None:
            i += 1
            continue
        j = i
        while j < n and words[j]["start"] is None:
            j += 1
        lo = words[i - 1]["end"] if i > 0 else 0.0
        hi = words[j]["start"] if j < n else duration
        if lo is None:
            lo = 0.0
        if hi is None:
            hi = duration
        if hi < lo:
            hi = lo
        gap = j - i
        step = (hi - lo) / max(gap, 1)
        if step < MIN_WORD and gap:
            step = MIN_WORD
        for m in range(gap):
            words[i + m]["start"] = lo + m * step
            words[i + m]["end"] = lo + (m + 1) * step
            words[i + m]["source"] = "interpolated"
        i = j


def tidy(words: list[dict], duration: float, review: list) -> None:
    for i, w in enumerate(words):
        w["start"] = min(max(0.0, float(w["start"])), duration)
        if i and w["start"] < words[i - 1]["start"]:
            review.append((i, "started before the word sung before it; moved after it"))
            w["start"] = words[i - 1]["start"] + 0.001
        w["end"] = min(max(float(w["end"]), w["start"] + MIN_WORD), duration)
    for i in range(len(words) - 1):
        if words[i]["end"] > words[i + 1]["start"]:
            words[i]["end"] = max(words[i + 1]["start"], words[i]["start"] + 0.001)
    for w in words:
        w["start"] = round(float(w["start"]), 3)
        w["end"] = round(float(w["end"]), 3)


def build_characters(words: list[dict]) -> list[dict]:
    chars = []
    for w in words:
        text = w["text"]
        s, e = float(w["start"]), float(w["end"])
        n = max(len(text), 1)
        dur = e - s
        for j, ch in enumerate(text):
            chars.append({
                "text": ch,
                "start": round(s + dur * j / n, 5),
                "end": round(s + dur * (j + 1) / n, 5),
            })
    return chars


def build_el_response(words: list[dict]) -> dict:
    el_words = []
    losses = []
    for w in words:
        item = {
            "text": w["text"],
            "start": float(w["start"]),
            "end": float(w["end"]),
            "loss": float(w["loss"]) if w.get("loss") is not None else 1.0,
        }
        el_words.append(item)
        losses.append(item["loss"])
        # Keep a trailing space / newline token so the character stream is closer
        # to an ElevenLabs reply. reply_words() drops tokens with no letters.
        # We do not add them: letter alignment does not need them, and a fake
        # space can steal duration from the next word if a caller uses raw words.
    mean_loss = sum(losses) / len(losses) if losses else 0.0
    return {
        "characters": build_characters(words),
        "words": el_words,
        "loss": mean_loss,
        "source": "arkhe-lyric-lock",
    }


def needs_review(words: list[dict], review: list[tuple[int, str]]) -> list[dict]:
    out = []
    for i, why in review:
        w = words[i]
        out.append({
            "word_id": w["id"],
            "text": w["text"],
            "line_id": w["line_id"],
            "start": w["start"],
            "reason": why,
        })
    return out


def build_timing_v1(
    words: list[dict],
    lines: list[dict],
    *,
    lyrics_text: str,
    window: tuple[float, float],
    offset: float,
    pad: float,
    origin: str,
    lock_sha: str | None,
    timed_path: str,
    section: str,
) -> dict:
    # words here are on the *output / project-song* clock (window origin + offset)
    out_words = []
    for w in words:
        out_words.append({
            "id": w["id"],
            "text": w["text"],
            "line_id": w["line_id"],
            "section": section,
            "start": w["start"],
            "end": w["end"],
            "source": w.get("source") or "aligned",
        })
    out_lines = []
    for L in lines:
        ws = [w for w in out_words if w["line_id"] == L["id"]]
        if not ws:
            continue
        out_lines.append({
            "id": L["id"],
            "text": L["text"],
            "section": section,
            "start": ws[0]["start"],
            "end": ws[-1]["end"],
        })
    duration = round((window[1] - window[0]) + offset, 3)
    return {
        "schema": SCHEMA_TIMING,
        "audio": {
            "path": None,
            "duration_s": duration,
        },
        "lyrics": {
            "path": "lyrics.txt",
            "sha256": sha256_text(lyrics_text if lyrics_text.endswith("\n") else lyrics_text + "\n")
            if False else sha256_text(lyrics_text),
            "n_lines": len(out_lines),
            "n_words": len(out_words),
        },
        "source": {
            "aligner": "arkhe-lyric-lock/mms_fa",
            "license": "application MIT; MMS_FA weights CC-BY-NC 4.0",
            "commit": lock_sha,
            "timed": timed_path,
            "converter": "lj_from_lyric_lock.py",
            "time_origin": origin,
            "converted_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "window_song_s": [window[0], window[1]],
            "pad_s": pad,
            "offset_s": offset,
        },
        "lines": out_lines,
        "words": out_words,
        "needs_review": [],
        "manual_corrections": [],
        "end_trims": [],
        "corrections_file": None,
    }


def build_window_timing(
    words_clip: list[dict],
    *,
    confirmed: list[str],
    window: tuple[float, float],
    cut: tuple[float, float],
    offset: float,
    pad: float,
) -> dict:
    cut_start, cut_end = cut
    window_start, window_end = window
    mapped = []
    for w in words_clip:
        cs, ce = float(w["start"]), float(w["end"])
        song_s = cs + cut_start
        song_e = ce + cut_start
        mapped.append({
            "text": w["text"],
            "loss": w.get("loss"),
            "rejected": False,
            "clip_start": round(cs, 4),
            "clip_end": round(ce, 4),
            "song_start": round(song_s, 4),
            "song_end": round(song_e, 4),
            "output_start": round((song_s - window_start) + offset, 4),
            "output_end": round((song_e - window_start) + offset, 4),
            "reject_reasons": [],
            "source": w.get("source"),
            "id": w.get("id"),
            "line_id": w.get("line_id"),
        })
    return {
        "schema": SCHEMA_WINDOW,
        "ok": True,
        "window": [window_start, window_end],
        "pad": pad,
        "cut": [cut_start, cut_end],
        "offset": offset,
        "output_formula": "output_time = (song_time - window_start) + offset",
        "confirmed_lines": confirmed,
        "n_words": len(mapped),
        "n_kept": len(mapped),
        "n_rejected": 0,
        "flagged": [],
        "words": mapped,
        "source": "arkhe-lyric-lock / lj_from_lyric_lock.py",
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("timed", help="path to Lyric Lock timed.json")
    ap.add_argument("--lyrics", required=True, help="lyric sheet whose tokens must be preserved byte-for-byte")
    ap.add_argument("--window", default=None, help="START,END in song seconds. If omitted, use every placed word.")
    ap.add_argument("--pad", type=float, default=0.5, help="window pad used when time-origin is cut (default 0.5)")
    ap.add_argument("--offset", type=float, default=0.0, help="output_time = (song - window_start) + offset")
    ap.add_argument("--cut-start", type=float, default=None, help="override cut start (default max(0, window_start-pad))")
    ap.add_argument("--duration", type=float, default=None, help="song duration used to cap interpolated words")
    ap.add_argument("--time-origin", choices=("song", "window", "cut"), default="cut",
                    help="clock of --out-response times (default cut, for lj_align_window --response)")
    ap.add_argument("--section", default="chorus_1", help="section label written into timing/v1 words")
    ap.add_argument("--lock-sha", default=None, help="arkhe-lyric-lock commit sha recorded in timing source")
    ap.add_argument("--out-response", default=None)
    ap.add_argument("--out-timing", default=None, help="arkhe.lyric_journey.timing/v1 (output clock)")
    ap.add_argument("--out-window-timing", default=None, help="arkhe.lyric_journey.window_timing/v1")
    args = ap.parse_args(argv)

    if not (args.out_response or args.out_timing or args.out_window_timing):
        print("error: give at least one of --out-response, --out-timing, --out-window-timing", file=sys.stderr)
        return 2

    timed_path = Path(args.timed)
    timed = json.loads(timed_path.read_text(encoding="utf-8"))
    lyrics_text = Path(args.lyrics).read_text(encoding="utf-8")
    # Preserve the file's exact trailing newline state in sha, but parse with the raw text.
    lines = parse_sheet_lines(lyrics_text)
    if not lines:
        print("error: no lyric lines in the sheet", file=sys.stderr)
        return 2
    sheet = sheet_words(lines)
    lock_words = load_lock_words(timed)
    if not lock_words:
        print("error: no placed words in timed.json", file=sys.stderr)
        return 2

    if args.window:
        parts = [float(x) for x in args.window.split(",")]
        if len(parts) != 2 or parts[1] <= parts[0]:
            print("error: --window must be START,END with END > START", file=sys.stderr)
            return 2
        window_start, window_end = parts
    else:
        window_start = lock_words[0]["start"]
        window_end = lock_words[-1]["end"]

    pad = max(0.0, args.pad)
    cut_start = args.cut_start if args.cut_start is not None else max(0.0, window_start - pad)
    cut_end = window_end + pad
    lo, hi = cut_start, cut_end
    sliced = [w for w in lock_words if in_window(w, lo, hi)]
    if not sliced:
        print(f"error: no timed.json words overlap song window {window_start}-{window_end} (pad {pad})", file=sys.stderr)
        return 3

    # Map on the song clock, then shift for the requested origin.
    mapped, review = map_sheet_times(sheet, sliced)
    duration_song = args.duration
    if duration_song is None:
        duration_song = max(window_end + pad, sliced[-1]["end"], max((w["end"] or 0) for w in mapped if w["end"]) or 0)
    interpolate(mapped, duration_song)
    tidy(mapped, duration_song, review)

    if args.time_origin == "song":
        origin = 0.0
    elif args.time_origin == "window":
        origin = window_start
    else:
        origin = cut_start

    # Response clock
    response_words = shift_words(mapped, origin)
    # tidy again on the shifted clock so starts stay >= 0
    resp_dur = max((w["end"] for w in response_words), default=0.0)
    # Don't re-run tidy in a way that re-clips using song duration.
    for w in response_words:
        if w["start"] < 0:
            w["end"] = round(w["end"] - w["start"], 3)
            w["start"] = 0.0

    # Output / project-song clock (window origin + offset) for timing/v1
    output_words = []
    for w in mapped:
        ow = dict(w)
        ow["start"] = round((w["start"] - window_start) + args.offset, 3)
        ow["end"] = round((w["end"] - window_start) + args.offset, 3)
        output_words.append(ow)
    out_dur = round((window_end - window_start) + args.offset, 3)
    interpolate  # already done on song clock
    for w in output_words:
        if w["start"] < 0:
            w["end"] = round(min(out_dur, w["end"] - w["start"]), 3)
            w["start"] = 0.0
        w["end"] = min(w["end"], out_dur)

    review_items = needs_review(output_words, review)

    if args.out_response:
        payload = build_el_response(response_words)
        payload["meta"] = {
            "converter": "lj_from_lyric_lock.py",
            "timed": str(timed_path),
            "time_origin": args.time_origin,
            "origin_s": origin,
            "window_song_s": [window_start, window_end],
            "cut_s": [cut_start, cut_end],
            "n_sheet_words": len(sheet),
            "n_lock_words_in_window": len(sliced),
        }
        Path(args.out_response).parent.mkdir(parents=True, exist_ok=True)
        Path(args.out_response).write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
        print(f"wrote {args.out_response}: {len(payload['words'])} words, origin={args.time_origin} ({origin}s)")

    if args.out_timing:
        timing = build_timing_v1(
            output_words, lines,
            lyrics_text=lyrics_text,
            window=(window_start, window_end),
            offset=args.offset, pad=pad, origin=args.time_origin,
            lock_sha=args.lock_sha, timed_path=str(timed_path),
            section=args.section,
        )
        # Prefer sha of the lyrics file as-is when the path exists (already hashed from text).
        timing["needs_review"] = review_items
        Path(args.out_timing).parent.mkdir(parents=True, exist_ok=True)
        Path(args.out_timing).write_text(json.dumps(timing, indent=2) + "\n", encoding="utf-8")
        print(f"wrote {args.out_timing}: {len(timing['words'])} words, {len(timing['lines'])} lines, "
              f"{len(review_items)} review notes")

    if args.out_window_timing:
        clip_words = shift_words(mapped, cut_start)
        wt = build_window_timing(
            clip_words,
            confirmed=[L["text"] for L in lines],
            window=(window_start, window_end),
            cut=(cut_start, cut_end),
            offset=args.offset, pad=pad,
        )
        Path(args.out_window_timing).parent.mkdir(parents=True, exist_ok=True)
        Path(args.out_window_timing).write_text(json.dumps(wt, indent=2) + "\n", encoding="utf-8")
        print(f"wrote {args.out_window_timing}: {wt['n_kept']} kept")

    # Always print a one-line mapping summary
    for w in output_words:
        flag = "" if w.get("source") == "aligned" else f"  [{w.get('source')}]"
        print(f"  {w['id']:4} {w['start']:7.3f}-{w['end']:7.3f}  {w['text']!r}{flag}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
