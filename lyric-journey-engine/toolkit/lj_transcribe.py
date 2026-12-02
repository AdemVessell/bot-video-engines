#!/usr/bin/env python3
"""Full-song Scribe v2 transcript with cache, line list, and vocal map.

usage: lj_transcribe.py <song.wav> <outdir> [--no-cache]
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from ljlib.audio import ffprobe_duration
from ljlib.scribe import transcribe, enrich, lyrics_heard_text


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("song")
    ap.add_argument("outdir")
    ap.add_argument("--no-cache", action="store_true")
    args = ap.parse_args(argv)
    song = Path(args.song)
    out = Path(args.outdir)
    out.mkdir(parents=True, exist_ok=True)
    dur = ffprobe_duration(song)
    packed = transcribe(song, duration=dur, use_cache=not args.no_cache)
    packed = enrich(packed, duration=dur)
    dest = out / "transcript.json"
    dest.write_text(json.dumps(packed, indent=2))
    (out / "lyrics_heard.txt").write_text(lyrics_heard_text(packed.get("lines") or []))
    (out / "segments.json").write_text(json.dumps(packed.get("segments") or [], indent=2))
    n_words = sum(1 for w in packed.get("words") or [] if w.get("type") == "word")
    n_voc = sum(1 for s in packed.get("segments") or [] if s.get("kind") == "vocal")
    n_ins = sum(1 for s in packed.get("segments") or [] if s.get("kind") == "instrumental")
    print(f"wrote {dest}")
    print(f"  cache={packed.get('cache')} words={n_words} vocals={n_voc} instrumental={n_ins} dur={dur:.3f}s")
    print(f"  text: {(packed.get('text') or '')[:240]}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
