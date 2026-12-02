# lj-tools — Lyric Video Bot toolkit

Transcript-first helpers for Lyric Video Bot. They ship inside the engine at
`engine/toolkit/` (set `LJ_TOOLS` to that folder) and use `python3` plus `ffmpeg`;
`lj_preview.py` and the compositor template also need Pillow. ElevenLabs Scribe v2 and Forced Alignment read
`ELEVENLABS_API_KEY` from the environment and **never print or write that key**.

Transcripts are cached under `$LJ_TOOLS_CACHE` (default `~/.cache/lj-tools`)
by SHA-256 of the audio file plus model id, so reruns do not re-bill.

These tools do not replace the pinned lyric-journey engine. They sit in front of
alignment and after the mux, so a lyric video cannot be delivered if the words on
screen are not what is being sung.

## Tools

| Script | Role |
|---|---|
| `lj_transcribe.py <song.wav> <outdir>` | Full-song Scribe v2 word transcript → `transcript.json`, `lyrics_heard.txt`, `segments.json` (vocal / instrumental map). |
| `lj_pick_windows.py --transcript FILE --lyrics FILE --target 15 [--audio SONG] [--out FILE]` | Fuzzy-match sheet lines to the transcript, rank windows by hook-ness (repeated / chorus lines, density, hero words), snap to phrase edges and beats. Never returns a window with no vocals. |
| `lj_align_window.py --audio SONG --transcript FILE --lyrics FILE --window START,END --outdir DIR` | Cut the window (+pad). Forced-align **only** sheet lines the transcript confirms are sung there. Rejects words shorter than 40 ms or bunched into 80 ms. Writes `timing.json` with clip / song / output times. `--dry-run` skips the aligner. `--response FILE` reuses a saved reply. |
| `lj_sync_gate.py <final.mp4> <schedule.json> [--outdir DIR] [--sections a,b]` | Extract audio from the **muxed** file, Scribe it, compare to the on-screen schedule. PASS only if every section has word match ≥ 90%, median \|onset error\| ≤ 0.15 s, p95 ≤ 0.30 s, and no displayed line absent from the audio. Writes `sync_report.json` + `sync_report.md`. Exit 1 on fail. |
| `lj_preview.py <final.mp4> <schedule.json> <outdir>` | 6–8 s clip of each section with a burned-in SUNG vs SHOWN overlay, for user approval before a full render. Pass `--transcript` from a prior gate run to avoid a new Scribe call. |
| `lj_custom_compositor_template.py` | Copy-into-the-job compositor sketch: `WordClock`, layered plates, camera push, type-on-the-word. `--smoke` writes a 3 s test clip. |

Schedule times are **output / reel seconds** (the clock of the finished MP4).
Window timing uses `output_time = (song_time - window_start) + offset`.

## Typical flow

```bash
python3 $LJ_TOOLS/lj_transcribe.py song.wav work/transcript
python3 $LJ_TOOLS/lj_pick_windows.py \
  --transcript work/transcript/transcript.json \
  --lyrics lyrics.txt --target 15 --audio song.wav \
  --out work/candidates.json
# pick a candidate, then:
python3 $LJ_TOOLS/lj_align_window.py \
  --audio song.wav --transcript work/transcript/transcript.json \
  --lyrics lyrics.txt --window 46.0,58.0 --pad 0.5 --offset 2.8 \
  --outdir work/align_candle
# render the video using timing.json / WordClock, then:
python3 $LJ_TOOLS/lj_sync_gate.py out/master.mp4 work/schedule.json \
  --outdir work/sync_qa
# must PASS before delivery. A visual-only critic is not enough.
```

## Library (`ljlib/`)

- `scribe.py` — cached Scribe v2 client
- `align_client.py` — Forced Alignment multipart client (stdlib only)
- `textnorm.py` / `windows.py` / `sync.py` — normalize, pick, compare
- `audio.py` — ffmpeg extract; librosa beat track if installed, otherwise spectral-flux onsets
- `wordclock.py` — portable copy of the Post Visualizer `Plan.WT` idea: one `(start, end)` list typography and camera both read

Code was adapted in-process from Post Visualizer’s word clock / receipt shape and from
Talking-Head Director’s source-first / karaoke-check *ideas*. Nothing here imports
another bot’s job folder.

## Tests

See `tests/v3_schedule.json` (the Lustre v3 typography schedule, reel seconds).
A correct run of `lj_sync_gate.py` on `lustre_reel_x_v3.mp4` **must fail** all
three song sections — the windows in that cut do not contain the displayed hooks.
