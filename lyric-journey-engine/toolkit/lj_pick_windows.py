#!/usr/bin/env python3
"""Rank source windows where the transcript matches the lyric sheet.

usage: lj_pick_windows.py --transcript FILE --lyrics FILE --target 15
                          [--audio SONG] [--out candidates.json] [--max 8]
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from ljlib.windows import pick_windows


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--transcript", required=True)
    ap.add_argument("--lyrics", required=True)
    ap.add_argument("--target", type=float, default=15.0)
    ap.add_argument("--audio", default=None, help="optional song file for beat snap")
    ap.add_argument("--out", default=None)
    ap.add_argument("--max", type=int, default=8)
    args = ap.parse_args(argv)
    tr = json.loads(Path(args.transcript).read_text())
    lyrics = Path(args.lyrics).read_text()
    result = pick_windows(tr, lyrics, target=args.target, audio_path=args.audio, max_candidates=args.max)
    text = json.dumps(result, indent=2)
    if args.out:
        Path(args.out).parent.mkdir(parents=True, exist_ok=True)
        Path(args.out).write_text(text)
        print(f"wrote {args.out}")
    else:
        print(text)
    if not result["candidates"]:
        print("NO CANDIDATES (no vocal windows matched the sheet)", file=sys.stderr)
        return 2
    print(f"{len(result['candidates'])} candidates  (target {args.target:.1f}s)")
    for c in result["candidates"]:
        print(
            f"  #{c['rank']}  {c['start']:.3f}-{c['end']:.3f}  ({c['duration']:.2f}s)  "
            f"score={c['scores']['total']:.2f}  hook={c['scores']['hook']:.2f}  dens={c['scores']['density']:.2f}"
        )
        print(f"      {c['sung_text']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
