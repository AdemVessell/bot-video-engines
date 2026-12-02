#!/usr/bin/env python3
"""QA gate: transcribe the final muxed file and compare it to the on-screen schedule.

PASS only if, for every section:
  word match >= 90%, median |onset error| <= 0.15 s, p95 <= 0.30 s,
  and no displayed line is absent from the audio.

usage: lj_sync_gate.py <final.mp4> <schedule.json> [--outdir DIR] [--sections id,id]
Exit 0 on PASS, 1 on FAIL, 2 on usage/input error.
"""
from __future__ import annotations

import argparse
import json
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from ljlib.audio import extract_wav, ffprobe_duration
from ljlib.scribe import transcribe, enrich
from ljlib.sync import compare_section


def load_schedule(path: Path) -> dict:
    data = json.loads(path.read_text())
    if "sections" not in data:
        raise ValueError("schedule.json must have a top-level 'sections' list")
    return data


def section_words_from_transcript(packed: dict, t0: float, t1: float) -> list[dict]:
    out = []
    for w in packed.get("words") or []:
        if w.get("start") is None:
            continue
        s, e = float(w["start"]), float(w.get("end") or w["start"])
        if e < t0 or s > t1:
            continue
        item = dict(w)
        # local times stay as file times (same clock as the schedule, which is reel time)
        out.append(item)
    return out


def render_md(rep: dict) -> str:
    lines = []
    lines.append(f"# Sync QA  —  {'PASS' if rep['pass'] else 'FAIL'}")
    lines.append("")
    lines.append(f"File: `{rep['file']}`")
    lines.append(f"Schedule: `{rep['schedule']}`")
    lines.append(f"Scribe cache: {rep.get('scribe_cache')}")
    lines.append("")
    for s in rep["sections"]:
        flag = "PASS" if s["result"]["pass"] else "FAIL"
        r = s["result"]
        lines.append(f"## {s['id']}  —  {flag}")
        lines.append("")
        lines.append(f"- Reel span: {s['reel_start']:.3f}–{s['reel_end']:.3f}s")
        lines.append(f"- Displayed words: {r['n_displayed']}, sung words: {r['n_sung']}, matched: {r['n_matched']}")
        lines.append(f"- Word match: {r['word_match_rate']:.1%}")
        med = r["median_abs_onset_error"]
        p95 = r["p95_abs_onset_error"]
        lines.append(f"- Median |onset error|: {med if med is not None else 'n/a'} s")
        lines.append(f"- p95 |onset error|: {p95 if p95 is not None else 'n/a'} s")
        if r.get("audio_events"):
            lines.append(f"- Audio events: {r['audio_events']}")
        if r.get("absent_lines"):
            lines.append("- Absent displayed lines:")
            for ln in r["absent_lines"]:
                lines.append(f"  - {ln}")
        if r.get("missing_hero_words"):
            lines.append("- Missing hero words: " + ", ".join(h["text"] for h in r["missing_hero_words"]))
        if r.get("reasons"):
            lines.append("- Reasons:")
            for reason in r["reasons"]:
                lines.append(f"  - {reason}")
        lines.append("")
    return "\n".join(lines) + "\n"


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("video")
    ap.add_argument("schedule")
    ap.add_argument("--outdir", default=None)
    ap.add_argument("--sections", default=None, help="comma-separated section ids to check")
    ap.add_argument("--no-cache", action="store_true")
    args = ap.parse_args(argv)

    video = Path(args.video)
    sched_path = Path(args.schedule)
    if not video.is_file():
        print(f"missing video: {video}", file=sys.stderr)
        return 2
    sched = load_schedule(sched_path)
    want = None
    if args.sections:
        want = {x.strip() for x in args.sections.split(",") if x.strip()}
    sections = [s for s in sched["sections"] if want is None or s.get("id") in want or s.get("name") in want]
    if not sections:
        print("no sections to check", file=sys.stderr)
        return 2

    outdir = Path(args.outdir) if args.outdir else (video.parent / "sync_qa")
    outdir.mkdir(parents=True, exist_ok=True)
    wav = outdir / "final_audio.wav"
    extract_wav(video, wav, sr=48000, ac=2)
    dur = ffprobe_duration(wav)
    packed = transcribe(wav, duration=dur, use_cache=not args.no_cache)
    packed = enrich(packed, duration=dur)
    (outdir / "final_transcript.json").write_text(json.dumps(packed, indent=2))

    results = []
    all_pass = True
    for s in sections:
        sid = s.get("id") or s.get("name") or "section"
        t0, t1 = float(s["reel_start"]), float(s["reel_end"])
        sung = section_words_from_transcript(packed, t0, t1)
        displayed = s.get("words") or []
        lines = s.get("lines") or []
        # displayed times must already be in the same clock as the video (reel/output seconds)
        result = compare_section(displayed, sung, lines=lines or None)
        if not result["pass"]:
            all_pass = False
        results.append({
            "id": sid,
            "reel_start": t0,
            "reel_end": t1,
            "result": result,
        })
        flag = "PASS" if result["pass"] else "FAIL"
        print(f"[{flag}] {sid}  match={result['word_match_rate']:.1%}  "
              f"med={result['median_abs_onset_error']}  p95={result['p95_abs_onset_error']}")
        for reason in result["reasons"]:
            print(f"       - {reason}")

    report = {
        "schema": "arkhe.lyric_journey.sync_report/v1",
        "pass": all_pass,
        "file": str(video.resolve()),
        "schedule": str(sched_path.resolve()),
        "scribe_cache": packed.get("cache"),
        "duration": dur,
        "thresholds": {
            "word_match_rate": 0.90,
            "median_abs_onset_error": 0.15,
            "p95_abs_onset_error": 0.30,
        },
        "sections": results,
    }
    (outdir / "sync_report.json").write_text(json.dumps(report, indent=2))
    md = render_md(report)
    (outdir / "sync_report.md").write_text(md)
    print(f"wrote {outdir / 'sync_report.json'}  overall={'PASS' if all_pass else 'FAIL'}")
    return 0 if all_pass else 1


if __name__ == "__main__":
    raise SystemExit(main())
