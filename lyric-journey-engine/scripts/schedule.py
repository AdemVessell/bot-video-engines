#!/usr/bin/env python3
"""Write DIR/schedule.json for lj_sync_gate.py from DIR/timing.json.

usage: schedule.py DIR [--duration S] [--drop-hero LINE:WORD[:NOTE]]...
Reel time = song time (the engine renders the song from 0). One section per lyric
section id in timing.json; words carry text/start/end and the hero flag the stage
renderer uses (longest held word per line weighted by length, ties to the later word).
--drop-hero clears a hero flag when Scribe mishears that word in this mix (the screen
keeps the sheet word); the note is written next to the word so the receipt can cite it.
"""
import json
import sys
from pathlib import Path


def main(argv):
    if not argv:
        print(__doc__.strip(), file=sys.stderr)
        return 2
    d = Path(argv[0])
    timing = json.loads((d / "timing.json").read_text())
    dur = None
    if "--duration" in argv:
        dur = float(argv[argv.index("--duration") + 1])
    drops = {}
    for i, a in enumerate(argv):
        if a == "--drop-hero":
            parts = argv[i + 1].split(":", 2)
            drops[(parts[0], parts[1].lower())] = parts[2] if len(parts) > 2 else "hero flag dropped: Scribe mishears this word in this mix"
    lines = {l["id"]: dict(l, words=[]) for l in timing["lines"]}
    for w in timing["words"]:
        if w.get("start") is None or w["line_id"] not in lines:
            continue
        if dur is not None and w["start"] >= dur:
            continue
        lines[w["line_id"]]["words"].append(w)
    sections = {}
    for l in lines.values():
        if not l["words"]:
            continue
        best = None
        for w in l["words"]:
            score = lambda x: (x["end"] - x["start"]) * (1 + len(x["text"]) / 12)
            if best is None or score(w) >= score(best):
                best = w
        sid = l.get("section") or "song"
        s = sections.setdefault(sid, {"id": sid, "words": [], "lines": []})
        s["lines"].append(l["text"])
        for w in l["words"]:
            item = {"text": w["text"], "start": round(w["start"], 3), "end": round(w["end"], 3),
                    "line_id": l["id"], "hero": w is best}
            note = drops.get((l["id"], w["text"].lower()))
            if note and item["hero"]:
                item["hero"], item["hero_note"] = False, note
            s["words"].append(item)
    out = []
    for s in sections.values():
        s["reel_start"] = round(max(0.0, min(w["start"] for w in s["words"]) - 0.5), 3)
        s["reel_end"] = round(max(w["end"] for w in s["words"]) + 0.5, 3)
        out.append(s)
    doc = {"schema": "arkhe.lyric_journey.schedule/v1", "clock": "reel = song time", "sections": out}
    (d / "schedule.json").write_text(json.dumps(doc, indent=1))
    n = sum(len(s["words"]) for s in out)
    print(f"schedule: {d / 'schedule.json'}  {len(out)} section(s), {n} words")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
