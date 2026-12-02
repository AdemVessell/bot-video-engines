\
"""ffmpeg helpers and a librosa-optional onset/beat tracker."""
from __future__ import annotations

import math
import shutil
import subprocess
from pathlib import Path

import numpy as np


def which_ffmpeg() -> str:
    exe = shutil.which("ffmpeg")
    if not exe:
        raise RuntimeError("ffmpeg is required but was not found on PATH")
    return exe


def ffprobe_duration(path: str | Path) -> float:
    out = subprocess.check_output(
        [
            "ffprobe", "-v", "error", "-show_entries", "format=duration",
            "-of", "default=nw=1:nk=1", str(path),
        ],
        text=True,
    ).strip()
    return float(out)


def load_mono(path: str | Path, sr: int = 22050) -> tuple[np.ndarray, int]:
    raw = subprocess.check_output(
        [
            "ffmpeg", "-v", "error", "-i", str(path),
            "-ac", "1", "-ar", str(sr), "-f", "f32le", "-",
        ]
    )
    y = np.frombuffer(raw, dtype=np.float32).copy()
    return y, sr


def extract_wav(
    src: str | Path,
    dest: str | Path,
    ss: float | None = None,
    t: float | None = None,
    sr: int = 48000,
    ac: int = 2,
) -> Path:
    dest = Path(dest)
    dest.parent.mkdir(parents=True, exist_ok=True)
    cmd = ["ffmpeg", "-y"]
    if ss is not None:
        cmd += ["-ss", f"{ss:.6f}"]
    cmd += ["-i", str(src)]
    if t is not None:
        cmd += ["-t", f"{t:.6f}"]
    cmd += ["-ar", str(sr), "-ac", str(ac), "-c:a", "pcm_s16le", str(dest)]
    subprocess.check_call(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return dest


def extract_audio_from_video(src: str | Path, dest: str | Path, sr: int = 48000) -> Path:
    return extract_wav(src, dest, ss=None, t=None, sr=sr, ac=2)


def _stft_mag(y: np.ndarray, n_fft=1024, hop=512) -> np.ndarray:
    # Hann window STFT, magnitude
    window = np.hanning(n_fft).astype(np.float32)
    if len(y) < n_fft:
        y = np.pad(y, (0, n_fft - len(y)))
    n_frames = 1 + (len(y) - n_fft) // hop
    out = np.empty((n_fft // 2 + 1, n_frames), dtype=np.float32)
    for i in range(n_frames):
        frame = y[i * hop : i * hop + n_fft] * window
        spec = np.fft.rfft(frame, n=n_fft)
        out[:, i] = np.abs(spec)
    return out


def onset_envelope(y: np.ndarray, sr: int, hop: int = 512) -> tuple[np.ndarray, np.ndarray]:
    """Spectral flux onset strength and frame times."""
    mag = _stft_mag(y, n_fft=1024, hop=hop)
    flux = np.diff(mag, axis=1)
    flux = np.maximum(flux, 0).mean(axis=0)
    # prepend a zero so length matches frames-? we used diff so +1 pad
    env = np.concatenate([[0.0], flux])
    # high-pass a little, normalize
    env = env - np.median(env)
    env = np.maximum(env, 0)
    times = np.arange(len(env)) * (hop / sr)
    return env.astype(np.float32), times


def _pick_peaks(env: np.ndarray, times: np.ndarray, min_dist_s=0.12, thresh_frac=0.55):
    if env.size == 0:
        return np.array([], dtype=np.float64)
    thr = float(np.median(env) + thresh_frac * (np.percentile(env, 90) - np.median(env) + 1e-9))
    min_dist = max(1, int(round(min_dist_s / max(times[1] - times[0], 1e-6)))) if len(times) > 1 else 1
    peaks = []
    i = 1
    while i < len(env) - 1:
        if env[i] >= thr and env[i] >= env[i - 1] and env[i] >= env[i + 1]:
            peaks.append(i)
            i += min_dist
        else:
            i += 1
    # nms
    kept = []
    for p in peaks:
        if kept and p - kept[-1] < min_dist:
            if env[p] > env[kept[-1]]:
                kept[-1] = p
        else:
            kept.append(p)
    return times[np.array(kept, dtype=int)] if kept else np.array([], dtype=np.float64)


def estimate_tempo(env: np.ndarray, sr: int, hop: int = 512, bpm_min=60.0, bpm_max=180.0) -> float | None:
    if env.size < 16:
        return None
    # Autocorrelation of onset envelope
    e = env - env.mean()
    ac = np.correlate(e, e, mode="full")[len(e) - 1 :]
    fps = sr / hop
    lag0 = int(round((60.0 / bpm_max) * fps))
    lag1 = int(round((60.0 / bpm_min) * fps))
    lag1 = min(lag1, len(ac) - 1)
    if lag1 <= lag0 + 1:
        return None
    sl = ac[lag0 : lag1 + 1]
    lag = lag0 + int(np.argmax(sl))
    if sl.max() <= 0:
        return None
    return float(60.0 * fps / lag)


def beat_track(path: str | Path, sr: int = 22050) -> dict:
    """Return {bpm, beats, onsets, method}. Uses librosa if installed, else flux + lag."""
    try:
        import librosa  # type: ignore

        y, sr = librosa.load(str(path), sr=sr, mono=True)
        tempo, beats = librosa.beat.beat_track(y=y, sr=sr, units="time")
        onset = librosa.onset.onset_detect(y=y, sr=sr, units="time")
        bpm = float(np.atleast_1d(tempo)[0])
        return {
            "bpm": bpm,
            "beats": [round(float(t), 4) for t in np.atleast_1d(beats)],
            "onsets": [round(float(t), 4) for t in np.atleast_1d(onset)],
            "method": "librosa",
        }
    except Exception:
        y, sr = load_mono(path, sr=sr)
        hop = 512
        env, times = onset_envelope(y, sr, hop=hop)
        onsets = _pick_peaks(env, times)
        bpm = estimate_tempo(env, sr, hop=hop)
        beats: list[float] = []
        if bpm and onsets.size:
            period = 60.0 / bpm
            # phase: onset that maximizes how many onsets sit near a grid
            best = (onsets[0], -1)
            for p in onsets[: min(12, len(onsets))]:
                score = 0
                t = p
                dur = times[-1] if len(times) else 0
                while t < dur + 1e-6:
                    if np.min(np.abs(onsets - t)) < 0.07:
                        score += 1
                    t += period
                if score > best[1]:
                    best = (p, score)
            t0 = best[0]
            dur = float(len(y) / sr)
            # extend backwards
            t = t0
            while t - period >= -0.5:
                t -= period
            while t < dur:
                if t >= 0:
                    beats.append(round(float(t), 4))
                t += period
        elif onsets.size:
            beats = [round(float(t), 4) for t in onsets]
        return {
            "bpm": None if not bpm else round(float(bpm), 3),
            "beats": beats,
            "onsets": [round(float(t), 4) for t in onsets],
            "method": "spectral_flux",
        }


def nearest(times: list[float] | np.ndarray, t: float) -> float | None:
    if times is None or len(times) == 0:
        return None
    arr = np.asarray(times, dtype=np.float64)
    i = int(np.argmin(np.abs(arr - t)))
    return float(arr[i])


def snap_time(t: float, grid: list[float] | None, limit: float = 0.22, direction: str = "nearest") -> float:
    if not grid:
        return t
    arr = np.asarray(grid, dtype=np.float64)
    if direction == "left":
        cand = arr[arr <= t + 1e-6]
        if cand.size == 0:
            return t
        x = float(cand[-1])
        return x if (t - x) <= limit else t
    if direction == "right":
        cand = arr[arr >= t - 1e-6]
        if cand.size == 0:
            return t
        x = float(cand[0])
        return x if (x - t) <= limit else t
    x = float(arr[int(np.argmin(np.abs(arr - t)))])
    return x if abs(x - t) <= limit else t
