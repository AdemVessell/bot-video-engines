#!/usr/bin/env python3
"""Plan Grok Imagine shots for a project's style and format. Makes NO calls.

usage: imagine_plan.py DIR SKILL_DIR [--count N]
Writes DIR/imagine_plan.json (what to ask the bot's built-in Imagine tools for) and
DIR/assets.imagine.json (an assets.json v2 skeleton pointing at the files those calls
will produce). Copy the skeleton over assets.json once the files exist.

Aspect rule: ask the tool for the nearest aspect it supports (styles.json
imagine_aspect: portrait 4:5 asks for 3:4); the stage renderer cover-crops to the
frame, so 3:4 fills 4:5 by trimming top and bottom.
"""
import json
import sys
from pathlib import Path

NO_TEXT = "no text, no letters, no captions, no logos, no watermarks, no real people's likenesses"
# per-style shot grammar: which tool, what role the footage plays, how the compositor grades it
GRAMMAR = {
    "journey": dict(tool="GenerateVideo", role="bed", count=3, kind="video",
                    look="slow forward dolly through a vast cinematic landscape at {mood}, volumetric light, deep perspective, filmic, 35mm",
                    grade="journey v1 backdrop plane inside the 3D world (mode backdrop, opacity 0.6-0.9)"),
    "kinetic": dict(tool="GenerateImage", role="bed", count=2, kind="still",
                    look="high-contrast black and white documentary photograph, hard flash, bold graphic shapes, {mood}",
                    grade="grayscale + contrast 1.6 duotone field at 32% under the poster (multiply on light fields, screen on dark)"),
    "neon": dict(tool="GenerateVideo", role="bed", count=2, kind="video",
                 look="rain-soaked city street at night, neon reflections in puddles, slow handheld drift, {mood}",
                 grade="darkened, blurred, overlay into the brick wall at 55%"),
    "minimal": dict(tool="GenerateImage", role="bed", count=1, kind="still",
                    look="quiet minimalist architectural photograph, soft daylight, large empty negative space, {mood}",
                    grade="grayscale print at 16% multiply under the grid"),
    "zine": dict(tool="GenerateImage", role="bed", count=2, kind="still",
                 look="gritty 1990s punk flyer photograph, crowd or street detail, harsh flash, {mood}",
                 grade="photocopied: grayscale + contrast 2.4 at 60% multiply"),
    "dreamy": dict(tool="GenerateVideo", role="bed", count=2, kind="video",
                   look="soft pastel clouds and drifting light at golden hour, shallow focus, gentle slow motion, {mood}",
                   grade="blurred 6px, soft-light at 45% into the gradient sky"),
    "chromo": dict(tool=None, role=None, count=0, kind=None, look="", grade="none: chromostereopsis quantises to pure primaries; footage is not used"),
    "phosphor": dict(tool="GenerateVideo", role="bed", count=1, kind="video",
                     look="simple high-contrast silhouettes against black, radar or satellite imagery feel, {mood}",
                     grade="tinted green phosphor, additive at 35% under the ASCII field"),
    "plate": dict(tool="GenerateImage", role="plate", count=1, kind="still",
                  look="documentary photograph, sharp, rich detail, several distinct points of interest, natural light, {mood}",
                  grade="the hero plate: camera push/pan over it, brackets lock to its points of interest; give pois [[fx,fy,label]] or let the engine find them"),
    "paper": dict(tool="GenerateImage", role="bed", count=1, kind="still",
                  look="warm vintage printed photograph of a landscape, muted colours, {mood}",
                  grade="sepia 0.5 at 25% multiply on the sky sheet"),
}


def windows(lines, dur, n):
    """n windows covering the song, cut at line boundaries."""
    if n <= 0:
        return []
    cuts = [0.0]
    for i in range(1, n):
        target = dur * i / n
        best = min((l["start"] for l in lines), key=lambda s: abs(s - target), default=target)
        cuts.append(best if best > cuts[-1] + 1 else target)
    cuts.append(dur)
    return [(round(cuts[i], 3), round(cuts[i + 1], 3)) for i in range(n)]


def main(argv):
    if len(argv) < 2:
        print(__doc__.strip(), file=sys.stderr)
        return 2
    d, skill = Path(argv[0]), Path(argv[1])
    count = int(argv[argv.index("--count") + 1]) if "--count" in argv else None
    styles = json.loads((skill / "template/journey/styles.json").read_text())
    preset = {}
    for sub in ("stage", "journey"):
        p = d / sub / "preset.json"
        if p.exists():
            preset = json.loads(p.read_text())
            break
    style, fmt = preset.get("style", styles["default_style"]), preset.get("format", styles["default_format"])
    g = GRAMMAR.get(style, GRAMMAR["kinetic"])
    w, h = styles["formats"][fmt]
    aspect = styles["imagine_aspect"][fmt]
    timing = json.loads((d / "timing.json").read_text())
    lines = timing["lines"]
    drive = d / "assets" / "drive.json"
    dur = json.loads(drive.read_text()).get("duration") if drive.exists() else None
    dur = float(dur or max(l["end"] for l in lines) + 2)
    n = g["count"] if count is None else count
    if not g["tool"]:
        n = 0
    title = json.loads((d / "project.json").read_text()).get("title", "")
    shots, assets = [], []
    for i, (t0, t1) in enumerate(windows(lines, dur, n)):
        sung = " / ".join(l["text"] for l in lines if t0 <= l["start"] < t1)
        mood = f"the mood of the song \"{title}\"" + (f" (lyric cue: {sung[:120]})" if sung else "")
        sid = f"{style}_{i + 1:02d}"
        ext = "mp4" if g["kind"] == "video" else "png"
        prompt = f"{g['look'].format(mood=mood)}. Composition for a {aspect} frame, important detail away from the edges. {NO_TEXT}."
        shot = {"id": sid, "tool": g["tool"], "aspect_ratio": aspect, "role": g["role"], "kind": g["kind"],
                "t0": t0, "t1": t1, "prompt": prompt, "save_as": f"assets/imagine/{sid}.{ext}",
                "crop": "none" if aspect == {"vertical": "9:16", "square": "1:1", "classic": "3:4", "widescreen": "16:9"}.get(fmt) else f"cover-crop {aspect} to {w}x{h}"}
        if g["kind"] == "video":
            shot["duration_s"] = round(min(10.0, t1 - t0), 2)
            shot["loops"] = (t1 - t0) > shot["duration_s"]
        shots.append(shot)
        assets.append({"id": sid, "path": shot["save_as"], "kind": g["kind"], "role": g["role"], "t0": t0, "t1": t1,
                       "fade": 0.5, "fx": 0.5, "fy": 0.5, "source": "grok-imagine", "prompt": prompt, "tool_aspect": aspect})
    plan = {"schema": "arkhe.lyric_journey.imagine_plan/v1", "style": style, "format": fmt, "frame": [w, h],
            "tool_aspect": aspect, "grade": g["grade"], "calls_made": 0, "shots": shots,
            "rules": ["Use only the bot's built-in Imagine tools (GenerateImage / GenerateVideo); no API keys, no other generators.",
                      "Ask before spending: show this plan and the shot count first.",
                      "Never put lyrics or any text in the footage; the engine sets the type."]}
    (d / "imagine_plan.json").write_text(json.dumps(plan, indent=1))
    (d / "assets.imagine.json").write_text(json.dumps({"schema": "arkhe.lyric_journey.assets/v2", "assets": assets}, indent=1))
    print(f"imagine plan: {style} {fmt} {w}x{h}, ask for {aspect}, {len(shots)} shot(s) -> {d / 'imagine_plan.json'} (no calls made)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
