# Notices
- Engine code (`scripts/`, `template/`, `toolkit/`): MIT, Copyright (c) 2026 Adem (@AdemVessell). See `LICENSE`.
- Fonts: SIL Open Font License 1.1, except Special Elite and Permanent Marker (Apache License 2.0). See `FONTS.md`; each family folder carries its licence text.
- Vendored: three.js r185 (MIT) under `template/journey/vendor/three/`; playwright-core 1.59.1 (Apache-2.0) under `vendor/playwright-core/`.
- The stage renderer (kinetic, neon, minimal, zine, dreamy, chromo, phosphor, plate, paper) is original canvas 2D + WebGL code in this repo; it has no Remotion or other source-available dependency.
- Runtime, not bundled: Python, numpy (BSD-3), soundfile (BSD-3), Pillow (MIT-CMU, toolkit only), Node.js, ffmpeg (LGPL/GPL, built with libx264 GPL), Chrome or Chrome for Testing.
- The ElevenLabs Forced Alignment client is stdlib Python only; no ElevenLabs SDK is bundled. Timing, Scribe transcript and sync-gate calls (`toolkit/`) use the user's `ELEVENLABS_API_KEY`.
- Optional timing aligner arkhe-lyric-lock is a separate project and is not bundled. Its default backend uses Meta MMS_FA weights (CC-BY-NC 4.0, non-commercial); the engine does not need it.
- The engine never calls an image or video generator. Grok Imagine footage is made by the bot's own built-in tools and only referenced from `assets.json`.
- "X", "Grok" and "ElevenLabs" are trademarks of their owners. This engine is not affiliated with or endorsed by them.
