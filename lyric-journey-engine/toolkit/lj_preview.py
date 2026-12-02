#!/usr/bin/env python3
"""Cut a 6-8 s preview of each scheduled section with a sung-vs-shown overlay.

usage: lj_preview.py <final.mp4> <schedule.json> <outdir>
                     [--transcript FILE] [--seconds 7] [--width 720]
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from ljlib.audio import ffprobe_duration
from ljlib.scribe import transcribe, enrich, group_lines
from ljlib.textnorm import tokenize


FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"


def _font(size):
    try:
        return ImageFont.truetype(FONT, size=size)
    except OSError:
        return ImageFont.load_default()


def current_phrase(words, t, pad=0.15, max_words=8) -> str:
    around = []
    for w in words:
        if w.get("start") is None:
            continue
        if w.get("type") and w.get("type") not in ("word", None):
            continue
        s, e = float(w["start"]), float(w.get("end") or w["start"])
        if s - 0.6 <= t <= e + 0.8:
            around.append(w)
    if not around:
        return "(no sung words)"
    around.sort(key=lambda w: w["start"])
    return " ".join(w["text"] for w in around[:max_words])


def shown_phrase(displayed, t, hold=0.4) -> str:
    active = []
    for w in displayed:
        s, e = float(w["start"]), float(w.get("end") or w["start"])
        if s - 0.05 <= t <= e + hold:
            active.append(w["text"])
    if active:
        return " ".join(active)
    # nearest upcoming
    later = [w for w in displayed if float(w["start"]) >= t]
    if later:
        return "(next: " + later[0]["text"] + ")"
    return "(no displayed words)"


def overlay_frame(rgb, t, sung, shown, label, local_t):
    im = Image.fromarray(rgb)
    d = ImageDraw.Draw(im, "RGBA")
    W, H = im.size
    # banners
    d.rectangle([0, 0, W, int(H * 0.18)], fill=(0, 0, 0, 180))
    d.rectangle([0, int(H * 0.78), W, H], fill=(0, 0, 0, 200))
    f_sm = _font(max(16, W // 28))
    f_lg = _font(max(20, W // 22))
    d.text((16, 10), f"{label}   t={t:.2f}s  (local {local_t:.2f}s)", font=f_sm, fill=(180, 220, 255, 255))
    d.text((16, 10 + W // 20), "SUNG", font=f_sm, fill=(120, 255, 160, 255))
    d.text((16, 10 + W // 12), sung[:80], font=f_lg, fill=(255, 255, 255, 255))
    y0 = int(H * 0.80)
    d.text((16, y0), "SHOWN", font=f_sm, fill=(255, 180, 80, 255))
    d.text((16, y0 + W // 22), shown[:80], font=f_lg, fill=(255, 255, 255, 255))
    return im


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("video")
    ap.add_argument("schedule")
    ap.add_argument("outdir")
    ap.add_argument("--transcript", default=None, help="existing Scribe pack of the final file (skips a new call if you pass the gate's final_transcript.json)")
    ap.add_argument("--seconds", type=float, default=7.0)
    ap.add_argument("--width", type=int, default=720)
    ap.add_argument("--no-cache", action="store_true")
    args = ap.parse_args(argv)

    video = Path(args.video)
    sched = json.loads(Path(args.schedule).read_text())
    outdir = Path(args.outdir)
    outdir.mkdir(parents=True, exist_ok=True)
    seconds = min(8.0, max(6.0, args.seconds))

    if args.transcript:
        packed = json.loads(Path(args.transcript).read_text())
        if "lines" not in packed:
            packed = enrich(packed, duration=packed.get("duration"))
    else:
        # transcribe the whole file once (cached)
        from ljlib.audio import extract_wav
        wav = outdir / "preview_audio.wav"
        extract_wav(video, wav, sr=48000, ac=2)
        packed = transcribe(wav, duration=ffprobe_duration(wav), use_cache=not args.no_cache)
        packed = enrich(packed)

    sung_words = packed.get("words") or []
    probe = json.loads(subprocess.check_output([
        "ffprobe", "-v", "error", "-select_streams", "v:0",
        "-show_entries", "stream=width,height,r_frame_rate", "-of", "json", str(video),
    ]))
    st = probe["streams"][0]
    src_w, src_h = int(st["width"]), int(st["height"])
    out_w = args.width
    out_h = int(round(src_h * (out_w / src_w)))
    if out_h % 2:
        out_h += 1
    fps_n, fps_d = st.get("r_frame_rate", "30/1").split("/")
    fps = float(fps_n) / float(fps_d or 1)

    import numpy as np
    written = []
    for s in sched.get("sections") or []:
        sid = s.get("id") or "section"
        t0, t1 = float(s["reel_start"]), float(s["reel_end"])
        dur = t1 - t0
        take = min(seconds, max(6.0, min(8.0, dur)))
        # start a little into the section so lyrics have begun, but keep 6-8s
        ss = t0
        if dur > take + 0.5:
            ss = t0 + min(0.4, dur - take)
        tmpdir = Path(tempfile.mkdtemp(prefix="ljprev_"))
        raw = tmpdir / "clip.mp4"
        subprocess.check_call([
            "ffmpeg", "-y", "-ss", f"{ss:.3f}", "-t", f"{take:.3f}", "-i", str(video),
            "-vf", f"scale={out_w}:{out_h}", "-an",
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "23",
            str(raw),
        ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        # decode frames
        rgb = subprocess.check_output([
            "ffmpeg", "-v", "error", "-i", str(raw),
            "-f", "rawvideo", "-pix_fmt", "rgb24", "-",
        ])
        n = len(rgb) // (out_w * out_h * 3)
        frames = np.frombuffer(rgb, dtype=np.uint8).reshape(n, out_h, out_w, 3)
        displayed = s.get("words") or []
        proc = subprocess.Popen([
            "ffmpeg", "-y",
            "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{out_w}x{out_h}", "-r", f"{fps:.5f}",
            "-i", "pipe:0",
            "-ss", f"{ss:.3f}", "-t", f"{take:.3f}", "-i", str(video),
            "-map", "0:v", "-map", "1:a?",
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "23",
            "-c:a", "aac", "-b:a", "128k", "-shortest",
            "-movflags", "+faststart",
            str(outdir / f"preview_{sid}.mp4"),
        ], stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        assert proc.stdin is not None
        for i in range(n):
            t = ss + i / fps
            sung = current_phrase(sung_words, t)
            shown = shown_phrase(displayed, t)
            im = overlay_frame(frames[i].copy(), t, sung, shown, sid, t - t0)
            proc.stdin.write(np.asarray(im).tobytes())
        proc.stdin.close()
        err = proc.stderr.read() if proc.stderr else b""
        proc.wait()
        dest = outdir / f"preview_{sid}.mp4"
        if proc.returncode != 0:
            print(f"ffmpeg failed for {sid}: {err[-500:].decode('utf-8','replace')}", file=sys.stderr)
            return 2
        written.append(str(dest))
        print(f"wrote {dest}  ({take:.1f}s from {ss:.2f})")
    (outdir / "previews.json").write_text(json.dumps({"clips": written, "seconds": seconds}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
