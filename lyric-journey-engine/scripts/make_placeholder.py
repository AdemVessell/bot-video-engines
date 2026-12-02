#!/usr/bin/env python3
"""Seeded soft aurora/nebula placeholder clip. Offline, 0 credits, no network.

usage: make_placeholder.py [out.mp4]
  1280x720, 30 fps, 8 s, H.264 yuv420p. Same seed always produces the same bytes
  of raw frames (ffmpeg's encoder is not bit-stable across machines).
"""
import os
import subprocess
import sys

import numpy as np

SEED = 20261112
W, H, FPS, DUR = 1280, 720, 30, 8


def upsample(grid, h, w):
    gh, gw = grid.shape
    ys = np.linspace(0, gh - 1, h, dtype=np.float32)
    xs = np.linspace(0, gw - 1, w, dtype=np.float32)
    y0 = np.floor(ys).astype(np.int32)
    x0 = np.floor(xs).astype(np.int32)
    y1 = np.minimum(y0 + 1, gh - 1)
    x1 = np.minimum(x0 + 1, gw - 1)
    fy = (ys - y0)[:, None]
    fx = (xs - x0)[None, :]
    g00 = grid[y0[:, None], x0[None, :]]
    g01 = grid[y0[:, None], x1[None, :]]
    g10 = grid[y1[:, None], x0[None, :]]
    g11 = grid[y1[:, None], x1[None, :]]
    return (g00 * (1 - fy) * (1 - fx) + g01 * (1 - fy) * fx +
            g10 * fy * (1 - fx) + g11 * fy * fx)


def fbm(h, w, rng, octaves=5, base=16):
    acc = np.zeros((h, w), dtype=np.float32)
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        scale = base * (2 ** o)
        gh, gw = max(2, h // max(1, (max(h, w) // scale))), max(2, w // max(1, (max(h, w) // scale)))
        # keep a usable grid size per octave
        gh = max(2, min(h, 4 * (2 ** o)))
        gw = max(2, min(w, 8 * (2 ** o)))
        acc += amp * upsample(rng.random((gh, gw)).astype(np.float32), h, w)
        tot += amp
        amp *= 0.55
    return acc / tot


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else 'placeholder.mp4'
    os.makedirs(os.path.dirname(os.path.abspath(out)) or '.', exist_ok=True)
    rng = np.random.default_rng(SEED)
    # fields a little larger than the frame so we can scroll them
    pad = 160
    FH, FW = H + pad, W + pad
    ink = fbm(FH, FW, rng)
    veil = fbm(FH, FW, rng)
    glow = fbm(FH, FW, rng)
    # a soft vertical falloff so the nebula sits in the middle like ink in water
    yy = np.linspace(-1.0, 1.0, FH, dtype=np.float32)[:, None]
    xx = np.linspace(-1.0, 1.0, FW, dtype=np.float32)[None, :]
    well = np.exp(-0.55 * (xx * xx + 0.7 * yy * yy))

    n = FPS * DUR
    ff = subprocess.Popen(
        ['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y',
         '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS),
         '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast',
         '-crf', '18', '-an', '-movflags', '+faststart', out],
        stdin=subprocess.PIPE,
    )
    for i in range(n):
        t = i / FPS
        # slow drift, not a spin or a strobe
        sx = int(round((0.5 + 0.5 * np.sin(t * 0.23)) * (pad - 2)))
        sy = int(round((0.5 + 0.5 * np.cos(t * 0.17)) * (pad - 2)))
        sx2 = int(round((0.5 + 0.5 * np.cos(t * 0.13 + 1.1)) * (pad - 2)))
        sy2 = int(round((0.5 + 0.5 * np.sin(t * 0.19 + 0.6)) * (pad - 2)))
        a = ink[sy:sy + H, sx:sx + W]
        b = veil[sy2:sy2 + H, sx2:sx2 + W]
        c = glow[sy2:sy2 + H, sx:sx + W]
        w = well[sy:sy + H, sx:sx + W]
        g = np.clip(c * c * 1.15, 0, 1)
        r = 0.04 + 0.18 * a + 0.45 * b * w + 0.85 * g * w
        gch = 0.05 + 0.28 * a + 0.22 * b * w + 0.35 * g * w
        bch = 0.10 + 0.42 * a + 0.38 * b * w + 0.25 * g * w
        # a faint teal ribbon
        ribbon = np.clip(b * a * 1.4, 0, 1) * w
        gch += 0.18 * ribbon
        bch += 0.12 * ribbon
        frame = np.stack([np.clip(r, 0, 1), np.clip(gch, 0, 1), np.clip(bch, 0, 1)], axis=2)
        frame = np.clip((frame - 0.5) * 1.22 + 0.48, 0, 1)
        ff.stdin.write((frame * 255).astype(np.uint8).tobytes())
    ff.stdin.close()
    if ff.wait() != 0:
        raise SystemExit('ffmpeg failed writing ' + out)
    print(f'wrote {out} · {n} frames · seed {SEED}')


if __name__ == '__main__':
    main()
