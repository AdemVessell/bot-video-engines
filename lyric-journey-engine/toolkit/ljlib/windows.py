\
"""Pick source windows whose sung words match lyric-sheet lines."""
from __future__ import annotations

from collections import Counter
from typing import Any

from .textnorm import sheet_lines, tokens_of_line, tokenize, find_subsequence, is_content
from .audio import beat_track, snap_time


def _spoken(transcript: dict) -> list[dict]:
    words = []
    for w in transcript.get("words") or []:
        if w.get("type") in (None, "word") and w.get("start") is not None:
            toks = tokenize(w.get("text") or "")
            if not toks:
                continue
            words.append({
                "text": w["text"],
                "norm": toks[0] if len(toks) == 1 else " ".join(toks),
                "toks": toks,
                "start": float(w["start"]),
                "end": float(w.get("end") or w["start"]),
            })
    return words


def flatten_toks(spoken: list[dict]) -> tuple[list[str], list[int]]:
    """Token stream and the spoken-word index of each token."""
    toks, owners = [], []
    for i, w in enumerate(spoken):
        for t in w["toks"]:
            toks.append(t)
            owners.append(i)
    return toks, owners


def line_hits(spoken, sheet: list[str]) -> list[dict]:
    toks, owners = flatten_toks(spoken)
    hits = []
    counts = Counter()
    parsed = [(i, ln, tokens_of_line(ln)) for i, ln in enumerate(sheet)]
    # hook-ness later uses how often a line's token seq occurs
    for i, ln, need in parsed:
        if not need:
            continue
        raw = find_subsequence(toks, need, max_gaps=min(2, max(1, len(need) // 5)))
        raw.sort(key=lambda h: (h["gaps"], h["end"] - h["start"]))
        used = []
        for h in raw:
            a, b = owners[h["start"]], owners[h["end"]]
            span = (spoken[a]["start"], spoken[b]["end"])
            # Reject matches that jumped to a later repeat: any successive
            # matched-token start gap over 8 s is a section jump, not a held vowel.
            starts = [spoken[owners[k]]["start"] for k in range(h["start"], h["end"] + 1)
                      if k == h["start"] or (k > 0 and owners[k] != owners[k - 1] and toks[k] in need)]
            # simpler: starts of spoken words covering the matched span, in order of needle
            word_starts = []
            seen_w = set()
            for k in range(h["start"], h["end"] + 1):
                wi = owners[k]
                if wi in seen_w:
                    continue
                seen_w.add(wi)
                word_starts.append(spoken[wi]["start"])
            jumped = any(b2 - a2 > 8.0 for a2, b2 in zip(word_starts, word_starts[1:]))
            if jumped:
                continue
            if any(abs(span[0] - u[0]) < 0.25 for u in used):
                continue
            used.append(span)
            counts[i] += 1
            hits.append({
                "line_index": i,
                "line": ln,
                "word_start": a,
                "word_end": b,
                "start": span[0],
                "end": span[1],
                "gaps": h["gaps"],
                "n_tokens": len(need),
            })
    for h in hits:
        h["repetitions"] = counts[h["line_index"]]
    hits.sort(key=lambda h: (h["start"], h["line_index"]))
    return hits, counts


def _hero_flags(sheet: list[str], counts: Counter) -> set[int]:
    hero = set()
    for i, ln in enumerate(sheet):
        if "!" in ln or ln.strip().isupper() or any(w.isupper() and len(w) > 2 for w in ln.split()):
            hero.add(i)
        if counts.get(i, 0) >= 2:
            hero.add(i)
    return hero


def _group_runs(hits: list[dict], max_gap: float = 4.5) -> list[list[dict]]:
    """Grow each hit forward through nearby following sheet lines (a stanza).

    A gap of a few seconds is a musical rest, not a new section. A new run starts
    when the opening hook line of this stanza repeats, or when the gap is long.
    """
    if not hits:
        return []
    hits = sorted(hits, key=lambda h: (h["start"], h["line_index"]))
    used = [False] * len(hits)
    runs = []
    for i, seed in enumerate(hits):
        if used[i]:
            continue
        run = [seed]
        used[i] = True
        last = seed
        changed = True
        while changed:
            changed = False
            for j, h in enumerate(hits):
                if used[j]:
                    continue
                gap = h["start"] - last["end"]
                limit = max_gap
                if last.get("repetitions", 1) >= 2 and h.get("repetitions", 1) >= 2:
                    limit = max(max_gap, 8.5)
                if gap < -0.2 or gap > limit:
                    continue
                # next or same-block line, not a jump backwards to an earlier verse line
                if h["line_index"] < last["line_index"] and not (
                    h["line_index"] == seed["line_index"] and gap > 1.0
                ):
                    continue
                # repeating the seed line with a gap is a new chorus — leave it
                if h["line_index"] == seed["line_index"] and h["start"] - seed["end"] > 1.0:
                    continue
                # skip exact duplicate of a line already in the run at nearly the same time
                if any(abs(h["start"] - x["start"]) < 0.25 and h["line_index"] == x["line_index"] for x in run):
                    used[j] = True
                    continue
                run.append(h)
                used[j] = True
                last = h
                changed = True
                break
        run.sort(key=lambda h: (h["start"], h["line_index"]))
        runs.append(run)
    return runs


def _window_from_hits(hits: list[dict], target: float, pad_phrase: float = 0.12) -> dict:
    start = hits[0]["start"] - pad_phrase
    end = hits[-1]["end"] + pad_phrase
    start = max(0.0, start)
    # if too long, keep a contiguous subset closest to target, preferring more lines
    dur = end - start
    chosen = hits
    # Only trim bloated runs (verse leakage or two choruses stuck together).
    # Never drop lines from a compact hook just to land nearer the target length.
    if dur > max(32.0, 2.2 * target) and len(hits) > 1:
        best = None
        n_unique = len({h["line_index"] for h in hits})
        for i in range(len(hits)):
            for j in range(i, len(hits)):
                sl = hits[i : j + 1]
                a = max(0.0, sl[0]["start"] - pad_phrase)
                b = sl[-1]["end"] + pad_phrase
                d = b - a
                if d < 6.0:
                    continue
                u = len({h["line_index"] for h in sl})
                score = 2.0 * u - 0.15 * abs(d - target) - (0.5 if u < n_unique and d > target else 0)
                if best is None or score > best[0]:
                    best = (score, sl, a, b)
        if best:
            _, chosen, start, end = best
    return {
        "start": start,
        "end": end,
        "hits": chosen,
        "sung_text": " / ".join(_unique_sung(chosen)),
        "line_indices": [h["line_index"] for h in chosen],
        "n_lines": len({h["line_index"] for h in chosen}),
    }


def _unique_sung(hits: list[dict]) -> list[str]:
    out, seen = [], set()
    for h in hits:
        key = (h["line_index"], round(h["start"], 2))
        if key in seen:
            continue
        seen.add(key)
        out.append(h["line"])
    return out


def _has_vocals(transcript: dict, start: float, end: float) -> bool:
    for s in transcript.get("segments") or []:
        if s.get("kind") != "vocal":
            continue
        if s["end"] > start + 0.05 and s["start"] < end - 0.05:
            return True
    # fallback: any word overlaps
    for w in transcript.get("words") or []:
        if w.get("type") not in (None, "word"):
            continue
        if w.get("start") is None:
            continue
        if float(w["start"]) < end and float(w.get("end") or w["start"]) > start:
            return True
    return False


def _density(spoken, start, end) -> float:
    cover = 0.0
    for w in spoken:
        a, b = max(w["start"], start), min(w["end"], end)
        if b > a:
            cover += b - a
    dur = max(end - start, 1e-6)
    return cover / dur


def score_window(win: dict, counts: Counter, hero: set[int], spoken, target: float) -> dict:
    reps = [counts.get(i, 1) for i in win["line_indices"]]
    hook = 0.0
    if reps:
        hook = sum(1 for r in reps if r >= 2) / len(reps)
        hook += 0.15 * (max(reps) - 1)
    dens = _density(spoken, win["start"], win["end"])
    hero_frac = sum(1 for i in win["line_indices"] if i in hero) / max(1, len(win["line_indices"]))
    dur = win["end"] - win["start"]
    # Wide plateau around the target: a complete 12-28 s hook beats a 5 s fragment.
    if 0.7 * target <= dur <= max(28.0, 1.9 * target):
        length_pen = 0.0
    elif dur < 8.0:
        length_pen = 1.2 + (8.0 - dur) / 8.0
    else:
        length_pen = abs(dur - target) / max(target, 1.0)
    complete = min(1.0, win["n_lines"] / 4.0)
    # penalize short fragments of a single repeated line
    fragment_pen = 0.9 if (win["n_lines"] <= 1 and dur < 0.7 * target) else 0.0
    total = 2.2 * hook + 1.2 * dens + 1.0 * hero_frac + 2.4 * complete - 0.7 * length_pen - fragment_pen
    win["scores"] = {
        "hook": round(hook, 3),
        "density": round(dens, 3),
        "hero": round(hero_frac, 3),
        "completeness": round(complete, 3),
        "length_penalty": round(length_pen, 3),
        "total": round(total, 3),
    }
    return win


def snap_window(win: dict, beats: list[float] | None, phrase_bounds: list[float], limit=0.22) -> dict:
    grid = list(phrase_bounds)
    if beats:
        grid = sorted(set(grid + list(beats)))
    win["start_unsnapped"] = win["start"]
    win["end_unsnapped"] = win["end"]
    # start: prefer earlier phrase/beat (lead-in), end: later
    win["start"] = max(0.0, snap_time(win["start"], grid, limit=limit, direction="left"))
    win["end"] = snap_time(win["end"], grid, limit=limit, direction="right")
    if win["end"] <= win["start"] + 1.0:
        win["start"], win["end"] = win["start_unsnapped"], win["end_unsnapped"]
    return win


def phrase_bounds(spoken: list[dict], gap: float = 0.45) -> list[float]:
    bounds = []
    if not spoken:
        return bounds
    bounds.append(spoken[0]["start"])
    for prev, cur in zip(spoken, spoken[1:]):
        if cur["start"] - prev["end"] > gap:
            bounds.append(prev["end"])
            bounds.append(cur["start"])
    bounds.append(spoken[-1]["end"])
    return bounds


def pick_windows(
    transcript: dict,
    lyrics: str,
    target: float = 15.0,
    audio_path: str | None = None,
    max_candidates: int = 8,
    min_duration: float = 5.0,
) -> dict:
    sheet = sheet_lines(lyrics)
    spoken = _spoken(transcript)
    hits, counts = line_hits(spoken, sheet)
    hero = _hero_flags(sheet, counts)
    runs = _group_runs(hits)
    beats = []
    beat_info = None
    if audio_path:
        beat_info = beat_track(audio_path)
        beats = beat_info.get("beats") or []
    bounds = phrase_bounds(spoken)
    cands = []
    seen = set()
    for run in runs:
        win = _window_from_hits(run, target)
        win = snap_window(win, beats, bounds)
        if win["end"] - win["start"] < min_duration:
            continue
        if not _has_vocals(transcript, win["start"], win["end"]):
            continue
        key = (round(win["start"], 2), round(win["end"], 2), tuple(win["line_indices"]))
        if key in seen:
            continue
        seen.add(key)
        score_window(win, counts, hero, spoken, target)
        cands.append(win)
    cands.sort(key=lambda w: w["scores"]["total"], reverse=True)
    deduped = []
    seen_span = []
    for w in cands:
        if any(abs(w["start"] - a) < 0.35 and abs(w["end"] - b) < 0.35 for a, b in seen_span):
            continue
        seen_span.append((w["start"], w["end"]))
        deduped.append(w)
    cands = deduped
    out = []
    for i, w in enumerate(cands[:max_candidates]):
        out.append({
            "rank": i + 1,
            "start": round(w["start"], 3),
            "end": round(w["end"], 3),
            "duration": round(w["end"] - w["start"], 3),
            "sung_text": w["sung_text"],
            "sheet_lines": w["line_indices"],
            "n_lines": w["n_lines"],
            "scores": w["scores"],
            "start_unsnapped": round(w["start_unsnapped"], 3),
            "end_unsnapped": round(w["end_unsnapped"], 3),
            "has_vocals": True,
        })
    return {
        "schema": "arkhe.lyric_journey.window_candidates/v1",
        "target_duration": target,
        "sheet_line_count": len(sheet),
        "sheet_lines": sheet,
        "n_hits": len(hits),
        "line_repetitions": {str(i): int(c) for i, c in counts.items()},
        "beats": beat_info,
        "candidates": out,
    }
