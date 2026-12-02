#!/usr/bin/env python3
"""Cut a chosen window, forced-align only sheet lines the transcript confirms, emit timing.json.

usage:
  lj_align_window.py --audio SONG --transcript FILE --lyrics FILE
                     --window START,END --outdir DIR
                     [--pad 0.5] [--offset 0] [--response REPLY.json]
                     [--dry-run]
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from ljlib.audio import extract_wav, ffprobe_duration
from ljlib.align_client import request_alignment, reply_words, flag_suspicious
from ljlib.textnorm import sheet_lines, tokens_of_line, line_in_tokens, tokenize
from ljlib.scribe import enrich


def confirmed_lines(transcript: dict, lyrics: str, start: float, end: float, pad: float) -> list[str]:
    lo, hi = start - pad, end + pad
    sung = []
    for w in transcript.get("words") or []:
        if w.get("type") not in (None, "word") or w.get("start") is None:
            continue
        if float(w["end"] or w["start"]) < lo or float(w["start"]) > hi:
            continue
        sung.extend(tokenize(w.get("text") or ""))
    out = []
    for ln in sheet_lines(lyrics):
        info = line_in_tokens(sung, tokens_of_line(ln), min_frac=0.8)
        if info["present"]:
            out.append(ln)
    return out


def map_words(words: list[dict], cut_start_song: float, window_start: float, offset: float) -> list[dict]:
    """clip times are relative to the cut file (starts at cut_start_song).
    song_time = clip + cut_start_song
    output_time = (song_time - window_start) + offset
    """
    mapped = []
    for w in words:
        if w.get("start") is None:
            mapped.append({**w, "clip_start": None, "song_start": None, "output_start": None})
            continue
        cs, ce = float(w["start"]), float(w["end"] if w.get("end") is not None else w["start"])
        song_s = cs + cut_start_song
        song_e = ce + cut_start_song
        mapped.append({
            **{k: w[k] for k in w if k not in {"start", "end"}},
            "clip_start": round(cs, 4),
            "clip_end": round(ce, 4),
            "song_start": round(song_s, 4),
            "song_end": round(song_e, 4),
            "output_start": round((song_s - window_start) + offset, 4),
            "output_end": round((song_e - window_start) + offset, 4),
            "rejected": bool(w.get("rejected")),
            "reject_reasons": w.get("reject_reasons") or [],
        })
    return mapped


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--audio", required=True)
    ap.add_argument("--transcript", required=True)
    ap.add_argument("--lyrics", required=True)
    ap.add_argument("--window", required=True, help="START,END in song seconds")
    ap.add_argument("--outdir", required=True)
    ap.add_argument("--pad", type=float, default=0.5)
    ap.add_argument("--offset", type=float, default=0.0, help="output_time = (song - window_start) + offset")
    ap.add_argument("--response", default=None, help="reuse a saved Forced Alignment reply (no API call)")
    ap.add_argument("--dry-run", action="store_true", help="cut + confirm lines, do not call the aligner")
    ap.add_argument("--keep-repeats", action="store_true",
                    help="keep repeated confirmed sheet lines (e.g. a hook line sung twice in one window)")
    args = ap.parse_args(argv)

    start_s, end_s = [float(x) for x in args.window.split(",")]
    if end_s <= start_s:
        print("window end must be after start", file=sys.stderr)
        return 2
    out = Path(args.outdir)
    out.mkdir(parents=True, exist_ok=True)
    tr = json.loads(Path(args.transcript).read_text())
    if "segments" not in tr:
        try:
            tr = enrich(tr, duration=tr.get("duration"))
        except Exception:
            pass
    lyrics = Path(args.lyrics).read_text()
    pad = max(0.0, args.pad)
    cut_start = max(0.0, start_s - pad)
    dur_song = ffprobe_duration(args.audio)
    cut_end = min(dur_song, end_s + pad)
    confirmed = confirmed_lines(tr, lyrics, start_s, end_s, pad)
    # A sheet often writes a hook twice; send each unique line once for this window,
    # unless the same line is sung more than once inside the window (--keep-repeats).
    if not args.keep_repeats:
        seen = set()
        uniq = []
        for ln in confirmed:
            k = " ".join(ln.lower().split())
            if k in seen:
                continue
            seen.add(k)
            uniq.append(ln)
        confirmed = uniq
    (out / "confirmed_lines.txt").write_text("\n".join(confirmed) + ("\n" if confirmed else ""))
    if not confirmed:
        print("REJECT: no sheet lines are confirmed as sung in this window. Refusing to align.", file=sys.stderr)
        (out / "timing.json").write_text(json.dumps({
            "schema": "arkhe.lyric_journey.window_timing/v1",
            "ok": False,
            "reason": "no_confirmed_lyrics",
            "window": [start_s, end_s],
        }, indent=2))
        return 3

    clip = out / "window.wav"
    extract_wav(args.audio, clip, ss=cut_start, t=cut_end - cut_start, sr=48000, ac=2)
    text = "\n".join(confirmed)
    (out / "align_text.txt").write_text(text + "\n")

    if args.dry_run:
        payload = {
            "schema": "arkhe.lyric_journey.window_timing/v1",
            "ok": True,
            "dry_run": True,
            "window": [start_s, end_s],
            "pad": pad,
            "cut": [cut_start, cut_end],
            "offset": args.offset,
            "confirmed_lines": confirmed,
            "words": [],
            "note": "dry-run: window cut and lines confirmed; aligner not called",
        }
        (out / "timing.json").write_text(json.dumps(payload, indent=2))
        print(f"dry-run: {len(confirmed)} confirmed lines, cut {clip} ({cut_end-cut_start:.3f}s)")
        for ln in confirmed:
            print(f"  OK  {ln}")
        return 0

    reply_path = Path(args.response) if args.response else (out / "elevenlabs_response.json")
    if args.response:
        reply = json.loads(Path(args.response).read_text())
    else:
        reply = request_alignment(clip, text, reply_path)

    words = reply_words(reply)
    flagged = flag_suspicious(words)
    mapped = map_words(words, cut_start, start_s, args.offset)
    kept = [w for w in mapped if not w.get("rejected")]
    payload = {
        "schema": "arkhe.lyric_journey.window_timing/v1",
        "ok": True,
        "window": [start_s, end_s],
        "pad": pad,
        "cut": [cut_start, cut_end],
        "offset": args.offset,
        "output_formula": "output_time = (song_time - window_start) + offset",
        "confirmed_lines": confirmed,
        "n_words": len(mapped),
        "n_kept": len(kept),
        "n_rejected": len(mapped) - len(kept),
        "flagged": flagged,
        "words": mapped,
    }
    (out / "timing.json").write_text(json.dumps(payload, indent=2))
    print(f"timing.json: {len(kept)} kept / {len(mapped)} words, {len(flagged)} flagged")
    if flagged:
        print(f"  rejected {len(payload['n_rejected']) if False else payload['n_rejected']} suspicious words")
        return 4 if not kept else 0
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
