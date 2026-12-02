# Lyric Journey engine 0.2.0 (rc1, recipient-untested)

Renders a lyric video from a song and a lyric sheet in one of ten named styles and five
formats, with optional Grok Imagine stills or clips graded by each style, and an ffmpeg mux
of the untouched master WAV. Two renderers: `journey` (three.js 3D camera journey) and
`stage` (a canvas 2D compositor per style plus one WebGL finish pass).

- **Linux-first.** Playwright + headless Chrome (GPU via `/dev/dri` when present, else
  SwiftShader) and ffmpeg (libx264, no VideoToolbox).
- **The engine never spends credits.** Forced Alignment happens only when `lj align` is
  run with `ELEVENLABS_API_KEY` or `--response`. `lj selftest` is fully offline (0 credits)
  and uses a fake alignment reply plus a procedural placeholder clip.
- Install to `~/lj-engine/0.2.0-rc1/` with the pi## Styles (pick by name)

| Style    | Renderer | Look |
|----------|----------|------|
| journey  | journey  | Cinematic 3D camera journey, dusk worlds, film grain. Worlds: `plain`, `sea`, `night`, `sky`. |
| kinetic  | stage    | Swiss-punk poster: palette wipes, breathing disc with knock-out, receipt stack, slammed hero word. |
| neon     | stage    | Tube sign on a wet brick wall: stutter-on, colour spill, puddle reflection, rain. |
| minimal  | stage    | Editorial paper page: hairline grid, Inter line, huge Instrument Serif italic hero. |
| zine     | stage    | Photocopy collage: ransom chips, torn edges, tape, marker scribble. Alias `grunge`. |
| dreamy   | stage    | Pastel skies, bokeh, light leaks; hero word blooms in a halo. |
| chromo   | stage    | Chromostereopsis CRT: red word masses on a blue cell field, BASIC PRINT lyrics, quantised primaries. Aliases `crt`, `chromostereopsis`. |
| phosphor | stage    | Green-phosphor terminal: ASCII field, wireframe globe, typed lyric, amber lock-on. Aliases `ascii`, `retro-ascii`. |
| plate    | stage    | Physics Now: photo plate, eased push/pan, brackets locked to plate pixels, label slab, readouts. Aliases `physics`, `physics-now`. |
| paper    | stage    | Cut-paper diorama: torn parallax hills, unfolding word slips, torn sheet wipes. Alias `tactile`. |

Every stage style calls `S.mark()` for each word it shows; `lj check` verifies each word at
onset − 40 ms (shown once, alpha ≥ 0.9, inside a 2% safe frame, ≥ 2.8% of the short side,
luminance spread ≥ 0.22).

## Formats

| Format     | Aspect | Size      | Imagine tool aspect |
|------------|--------|-----------|---------------------|
| vertical   | 9:16   | 1080×1920 | 9:16 |
| portrait   | 4:5    | 1080×1350 | 3:4 (cover-cropped) |
| square     | 1:1    | 1080×1080 | 1:1 |
| classic    | 3:4    | 1080×1440 | 3:4 |
| widescreen | 16:9   | 1920×1080 | 16:9 |

ght copy 720×1280
- `widescreen` / `16:9`: 1920×1080, light copy 1280×720
- `square` / `1:1`: 1080×1080, light copy 720×720

## Commands

```
lj doctor
lj styles
lj new DIR --song FILE --lyrics FILE [--title T] [--style S] [--format F] [--world W]
lj align DIR [--response FILE]
lj fix DIR
lj timing-check DIR [--final]
lj earcheck DIR [PROMPTS.json]
lj check DIR
lj stills DIR [TIMES]
lj render DIR [--final]
lj light DIR [MP4]
lj verify DIR [MP4]
lj play DIR
lj restyle DIR --style S [--format F] [--world W]
lj schedule DIR
lj imagine-plan DIR [--count N]
lj selftest
```

Python: `$LJ_PYTHON` (needs numpy and soundfile), else `python3`. Node: `$LJ_NODE` or `node`.
Playwright: `$LJ_PLAYWRIGHT` or the vendored `vendor/playwright-core`. Chrome: `$LJ_CHROME`,
else pinned Chrome for Testing under `~/lj-engine/0.2.0-rc1/chrome-linux64/chrome`, else system Chrome.

## Toolkit (timing and sync QA)

`toolkit/` holds the stdlib-Python helpers that sit around a render: `lj_transcribe.py`
(Scribe v2 transcript), `lj_pick_windows.py`, `lj_align_window.py` (Forced Alignment of only
the lines Scribe hears), `lj_from_lyric_lock.py` (optional Lyric Lock import),
`lj_sync_gate.py` (Scribe the muxed MP4 and compare to the schedule), `lj_preview.py` and a
custom compositor template. Set `LJ_TOOLS=<engine>/toolkit`. Calls that reach ElevenLabs read
`ELEVENLABS_API_KEY`; transcripts are cached in `$LJ_TOOLS_CACHE` (default
`~/.cache/lj-tools`). See `toolkit/README.md`.

## Imagine assets

`assets.json` schema `arkhe.lyric_journey.assets/v2`: entries with `path`, `kind` (`video` or
`still`), `role` (`bed` or `plate`), `t0`/`t1`, `fade`, `fx`/`fy`, and provenance (`source`,
`prompt`, `tool_aspect`). v1 files still load. Each stage style grades beds its own way
(chromo ignores footage); `plate` uses a `role: plate` still as its hero photo, with optional
`pois`. The journey renderer keeps its v1 backdrop/card modes. `lj imagine-plan` writes a shot
list and an assets skeleton for the current style and format without calling anything.
