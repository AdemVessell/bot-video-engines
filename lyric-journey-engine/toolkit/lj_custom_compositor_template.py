#!/usr/bin/env python3
"""Template for a job-specific lyric-video compositor (Post Visualizer pattern).

Copy this file into a job folder and rename it (for example render_job.py).
Keep the *clock* in WordClock / timing.json; this script only draws frames.

The Lustre promo compositor at a typical job path such as
`<job>/build/render_reel_v3.py` already follows this shape: a frame loop,
section clocks (CANDLE_SONG0 + local), typography driven by timings_locked.json,
layered plates, and a 2.5D camera. When you recut windows, do not rewrite the
look from scratch — retarget the WordClock and section start constants.

Pattern, borrowed from Post Visualizer job renderers (ether / vhs / atlantis /
earth) without importing those folders:

    from pv.core import Plan          # their engine clock
    WT = Plan(spec).WT                # [(start, end), ...] in output seconds
    # typography, portals, camera kicks all read WT[i]

Here the portable stand-in is ljlib.wordclock.WordClock, loaded from a
window timing.json or a schedule section.

This template can render a short smoke clip if you pass --smoke (no job assets
required). It is not a finished music video.
"""
from __future__ import annotations

import argparse
import json
import math
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from ljlib.wordclock import WordClock

W, H, FPS = 1080, 1920, 30
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"


def font(size: int):
    try:
        return ImageFont.truetype(FONT, size=size)
    except OSError:
        return ImageFont.load_default()


def smoothstep(u: float) -> float:
    u = max(0.0, min(1.0, u))
    return u * u * (3 - 2 * u)


def camera_push(frame: Image.Image, local: float, dur: float, push=0.10, start_scale=1.06) -> Image.Image:
    u = smoothstep(local / max(dur, 1e-6))
    scale = start_scale + push * u
    nw, nh = int(W * scale), int(H * scale)
    big = frame.resize((nw, nh), Image.Resampling.BILINEAR)
    x, y = (nw - W) // 2, (nh - H) // 2
    return big.crop((x, y, x + W, y + H))


def plate_or_gradient(path: Path | None, t: float) -> Image.Image:
    if path and path.is_file():
        im = Image.open(path).convert("RGB").resize((W, H), Image.Resampling.LANCZOS)
        return im
    # procedural stand-in so the template runs without job plates
    top = (18, 10, 28)
    bot = (40, 22, 18)
    arr = np.zeros((H, W, 3), dtype=np.uint8)
    for y in range(H):
        k = y / (H - 1)
        arr[y] = [int(top[i] * (1 - k) + bot[i] * k) for i in range(3)]
    # slow light sweep
    cx = int((0.3 + 0.4 * (0.5 + 0.5 * math.sin(t * 0.7))) * W)
    xx = np.arange(W)
    glow = np.exp(-0.5 * ((xx - cx) / (W * 0.18)) ** 2)
    arr = np.clip(arr.astype(np.float32) + glow[None, :, None] * 40, 0, 255).astype(np.uint8)
    return Image.fromarray(arr)


def draw_type(base: Image.Image, clock: WordClock, t: float) -> Image.Image:
    """Type lands 40 ms before onset (clock.lead) and kicks on the word."""
    im = base.convert("RGBA")
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    cur = clock.current(t)
    # stack recent words
    for w in clock.words:
        land = w["start"] - clock.lead
        if t < land or t > w["end"] + 0.28:
            continue
        appear = smoothstep((t - land) / 0.16)
        fade = 1.0
        if t > w["end"]:
            fade = 1.0 - smoothstep((t - w["end"]) / 0.28)
        alpha = int(255 * appear * fade)
        hero = w.get("hero")
        size = 140 if hero else 88
        # kick: scale pulse at onset
        kick = 1.0
        if w["start"] <= t <= w["start"] + 0.18:
            kick = 1.0 + 0.12 * (1 - (t - w["start"]) / 0.18)
        f = font(int(size * kick))
        text = w["text"]
        bbox = d.textbbox((0, 0), text, font=f)
        tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
        x = (W - tw) // 2
        y = int(H * (0.38 if hero else 0.55))
        fill = (255, 230, 200, alpha) if hero else (245, 244, 240, alpha)
        # simple shadow
        d.text((x + 3, y + 4), text, font=f, fill=(0, 0, 0, int(alpha * 0.7)))
        d.text((x, y), text, font=f, fill=fill)
    return Image.alpha_composite(im, layer).convert("RGB")


def render_frame(t: float, clock: WordClock, plate: Path | None, dur: float) -> Image.Image:
    base = plate_or_gradient(plate, t)
    base = camera_push(base, t, dur, push=0.08, start_scale=1.05)
    return draw_type(base, clock, t)


def load_clock(timing_or_schedule: Path, section_id: str | None = None) -> WordClock:
    data = json.loads(Path(timing_or_schedule).read_text())
    words = []
    if "words" in data and data.get("schema", "").startswith("arkhe.lyric_journey.window_timing"):
        for w in data["words"]:
            if w.get("rejected"):
                continue
            if w.get("output_start") is None:
                continue
            words.append({
                "text": w.get("text"),
                "start": w["output_start"],
                "end": w["output_end"],
                "hero": w.get("hero"),
            })
    elif "sections" in data:
        sec = data["sections"][0]
        if section_id:
            sec = next(s for s in data["sections"] if s.get("id") == section_id)
        # schedule times are already output/reel seconds
        t0 = float(sec.get("reel_start") or 0.0)
        for w in sec.get("words") or []:
            words.append({
                "text": w["text"],
                "start": float(w["start"]) - t0,  # local to the section
                "end": float(w.get("end") or w["start"]) - t0,
                "hero": w.get("hero"),
            })
    else:
        # raw list
        words = data if isinstance(data, list) else data.get("words") or []
    return WordClock(words)


def smoke(dest: Path, seconds: float = 3.0):
    words = [
        {"text": "WORD", "start": 0.4, "end": 1.2, "hero": True},
        {"text": "CLOCK", "start": 1.25, "end": 2.4, "hero": False},
    ]
    clock = WordClock(words)
    n = int(round(seconds * FPS))
    cmd = [
        "ffmpeg", "-y",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS),
        "-i", "pipe:0",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "23",
        "-t", f"{seconds:.3f}", "-an", "-movflags", "+faststart", str(dest),
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    assert proc.stdin
    for i in range(n):
        im = render_frame(i / FPS, clock, None, seconds)
        proc.stdin.write(np.asarray(im).tobytes())
    proc.stdin.close()
    err = proc.stderr.read() if proc.stderr else b""
    proc.wait()
    if proc.returncode != 0:
        raise RuntimeError(err[-800:].decode("utf-8", "replace"))
    print("smoke", dest, dest.stat().st_size)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--smoke", action="store_true")
    ap.add_argument("--out", default=str(Path("/tmp/lj_compositor_smoke.mp4")))
    ap.add_argument("--timing", default=None, help="timing.json or schedule.json")
    ap.add_argument("--section", default=None)
    ap.add_argument("--plate", default=None)
    args = ap.parse_args(argv)
    if args.smoke:
        smoke(Path(args.out))
        return 0
    if not args.timing:
        print("pass --smoke or --timing FILE", file=sys.stderr)
        return 2
    clock = load_clock(Path(args.timing), args.section)
    print("WordClock", clock.summary())
    print("This template is a starting point: copy it into the job and draw your plates.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
