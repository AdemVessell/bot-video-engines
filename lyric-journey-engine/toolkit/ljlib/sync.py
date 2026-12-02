
"""Compare a displayed lyric schedule to a Scribe transcript of the final file."""
from __future__ import annotations

import math
from typing import Any

from .textnorm import tokenize, nw_align, is_content, line_in_tokens, tokens_of_line, tokens_equal


def content_words(items: list[dict], text_key="text") -> list[dict]:
    out = []
    for w in items:
        typ = w.get("type")
        if typ and typ not in ("word", None):
            continue
        if w.get("start") is None:
            continue
        toks = tokenize(w.get(text_key) or w.get("text") or "")
        if not toks:
            continue
        # If a displayed token splits, keep the first as the onset token
        out.append({
            "text": w.get(text_key) or w.get("text"),
            "norm": toks[0] if len(toks) == 1 else toks,
            "toks": toks,
            "start": float(w["start"]),
            "end": float(w.get("end") or w["start"]),
            "hero": bool(w.get("hero")),
            "line": w.get("line"),
        })
    return out


def flatten_display(words: list[dict]) -> tuple[list[str], list[int]]:
    toks, owners = [], []
    for i, w in enumerate(words):
        for t in w["toks"]:
            toks.append(t)
            owners.append(i)
    return toks, owners


def compare_section(displayed: list[dict], sung_words: list[dict], lines: list[str] | None = None) -> dict:
    disp = content_words(displayed)
    sung = content_words(sung_words)
    d_toks, d_own = flatten_display(disp)
    s_toks, s_own = flatten_display(sung)

    path, _score = nw_align(d_toks, s_toks)
    matches = []
    used_s = set()
    used_d = set()
    onset_errors = []
    for i, j in path:
        if i is None or j is None:
            continue
        if not tokens_equal(d_toks[i], s_toks[j]):
            continue
        di, sj = d_own[i], s_own[j]
        if di in used_d or sj in used_s:
            continue
        used_d.add(di)
        used_s.add(sj)
        # Onset is scored on the first token of the displayed word only.
        if i > 0 and d_own[i] == d_own[i - 1]:
            continue
        err = sung[sj]["start"] - disp[di]["start"]
        onset_errors.append(abs(err))
        matches.append({
            "displayed": disp[di]["text"],
            "sung": sung[sj]["text"],
            "displayed_start": disp[di]["start"],
            "sung_start": sung[sj]["start"],
            "onset_error": round(err, 4),
        })

    # Second pass: unmatched displayed word ↔ unique unmatched sung word
    # at nearly the same onset (Scribe often splits or respells unusual lyric words).
    for di, dw in enumerate(disp):
        if di in used_d:
            continue
        cands = [sj for sj, sw in enumerate(sung) if sj not in used_s and abs(sw["start"] - dw["start"]) <= 0.12]
        if len(cands) != 1:
            continue
        sj = cands[0]
        dt = (dw["toks"] or [""])[0]
        st = (sung[sj]["toks"] or [""])[0]
        prefix_ok = min(len(dt), len(st)) >= 4 and dt[:3] == st[:3]
        if not (tokens_equal(dt, st) or prefix_ok):
            continue
        used_d.add(di)
        used_s.add(sj)
        err = sung[sj]["start"] - dw["start"]
        onset_errors.append(abs(err))
        matches.append({
            "displayed": dw["text"],
            "sung": sung[sj]["text"],
            "displayed_start": dw["start"],
            "sung_start": sung[sj]["start"],
            "onset_error": round(err, 4),
            "fuzzy": True,
        })

    n_disp = len(disp)
    n_matched = len(used_d)
    match_rate = (n_matched / n_disp) if n_disp else 0.0

    def pct(xs, p):
        if not xs:
            return None
        ys = sorted(xs)
        k = min(len(ys) - 1, max(0, int(math.ceil(p / 100 * len(ys)) - 1)))
        return ys[k]

    median = None
    p95 = None
    if onset_errors:
        ys = sorted(onset_errors)
        mid = len(ys) // 2
        median = ys[mid] if len(ys) % 2 else 0.5 * (ys[mid - 1] + ys[mid])
        p95 = pct(ys, 95)

    # line presence
    sung_toks = s_toks
    line_reports = []
    absent_lines = []
    # prefer explicit lines; else group displayed words by 'line' field or whole section as one
    groups: list[tuple[str, list[dict]]]
    if lines:
        groups = [(ln, []) for ln in lines]
        # attach words whose line text matches, else leave empty and just use the string
    else:
        by = {}
        order = []
        for w in disp:
            key = w.get("line") or ""
            if key not in by:
                by[key] = []
                order.append(key)
            by[key].append(w)
        if len(order) == 1 and order[0] == "":
            groups = [(" ".join(w["text"] for w in disp), disp)]
        else:
            groups = [(k, by[k]) for k in order if k]

    for ln, _ws in (groups or []):
        if not ln:
            continue
        info = line_in_tokens(sung_toks, tokens_of_line(ln), min_frac=0.8)
        rec = {"line": ln, "present": bool(info["present"]), "frac": round(float(info["frac"]), 3)}
        line_reports.append(rec)
        if not rec["present"]:
            absent_lines.append(ln)

    missing_heroes = []
    for i, w in enumerate(disp):
        if w.get("hero") and i not in used_d:
            missing_heroes.append({"text": w["text"], "start": w["start"]})

    sung_only = any(w.get("type") == "word" for w in sung_words) or bool(sung)
    audio_events = [w for w in sung_words if w.get("type") == "audio_event"]
    no_speech = (not sung) and (n_disp > 0)

    reasons = []
    ok_match = match_rate >= 0.90
    ok_med = (median is not None and median <= 0.15) or n_disp == 0
    ok_p95 = (p95 is not None and p95 <= 0.30) or n_disp == 0
    ok_lines = not absent_lines
    if n_disp == 0:
        reasons.append("no displayed words in schedule")
        passed = False
    else:
        if no_speech:
            reasons.append("no sung words in the section audio (display has lyrics)")
        if not ok_match:
            reasons.append(f"word match {match_rate:.0%} < 90%")
        if not onset_errors and n_disp:
            reasons.append("no matched onsets to score")
            ok_med = False
            ok_p95 = False
        else:
            if not ok_med:
                reasons.append(f"median |onset error| {median:.3f}s > 0.15s")
            if not ok_p95:
                reasons.append(f"p95 |onset error| {p95:.3f}s > 0.30s")
        if not ok_lines:
            reasons.append("displayed line(s) absent from audio: " + " | ".join(absent_lines[:4]))
        if missing_heroes:
            reasons.append("missing hero words: " + ", ".join(h["text"] for h in missing_heroes[:6]))
        passed = ok_match and ok_med and ok_p95 and ok_lines and not no_speech and not missing_heroes

    return {
        "n_displayed": n_disp,
        "n_sung": len(sung),
        "n_matched": n_matched,
        "word_match_rate": round(match_rate, 4),
        "median_abs_onset_error": None if median is None else round(float(median), 4),
        "p95_abs_onset_error": None if p95 is None else round(float(p95), 4),
        "absent_lines": absent_lines,
        "lines": line_reports,
        "missing_hero_words": missing_heroes,
        "no_speech": no_speech,
        "audio_events": [e.get("text") for e in audio_events],
        "matches": matches[:80],
        "reasons": reasons,
        "pass": passed,
    }
