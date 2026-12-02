\
"""ElevenLabs Scribe v2 client with on-disk cache. Never prints or writes the API key."""
from __future__ import annotations

import hashlib
import json
import os
import uuid
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

from . import CACHE_DIR_DEFAULT

SCRIBE_URL = "https://api.elevenlabs.io/v1/speech-to-text"
MODEL = "scribe_v2"


def _key() -> str:
    k = os.environ.get("ELEVENLABS_API_KEY") or ""
    if not k:
        raise RuntimeError("ELEVENLABS_API_KEY is not set")
    return k


def redact(s: str, key: str | None = None) -> str:
    key = key or os.environ.get("ELEVENLABS_API_KEY") or ""
    if key and key in s:
        return s.replace(key, "[REDACTED]")
    return s


def file_sha256(path: str | Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def cache_dir() -> Path:
    p = Path(os.environ.get("LJ_TOOLS_CACHE") or CACHE_DIR_DEFAULT) / "scribe"
    p.mkdir(parents=True, exist_ok=True)
    return p


def cache_key(path: str | Path, model: str = MODEL, language: str = "eng") -> str:
    digest = file_sha256(path)
    raw = f"{model}|{language}|sha256:{digest}".encode()
    return hashlib.sha256(raw).hexdigest()


def cache_path(path: str | Path, model: str = MODEL, language: str = "eng") -> Path:
    return cache_dir() / f"{cache_key(path, model, language)}.json"


def _parse_words(payload: dict) -> list[dict]:
    words = []
    for w in payload.get("words") or []:
        typ = w.get("type") or "word"
        if typ == "spacing":
            continue
        item = {
            "text": w.get("text") or "",
            "start": w.get("start"),
            "end": w.get("end"),
            "type": typ,
        }
        if typ == "word":
            words.append(item)
        elif typ == "audio_event":
            words.append(item)
    return words


def vocal_segments(words: list[dict], gap: float = 0.8) -> list[dict]:
    """Merge spoken words into vocal spans; gaps become instrumental."""
    spoken = [w for w in words if w.get("type") == "word" and w.get("start") is not None]
    segs = []
    if not spoken:
        return segs
    a = float(spoken[0]["start"])
    b = float(spoken[0]["end"] or spoken[0]["start"])
    toks = [spoken[0]["text"]]
    for w in spoken[1:]:
        s = float(w["start"])
        e = float(w["end"] or s)
        if s - b > gap:
            segs.append({"kind": "vocal", "start": round(a, 3), "end": round(b, 3), "text": " ".join(toks)})
            a, b, toks = s, e, [w["text"]]
        else:
            b = max(b, e)
            toks.append(w["text"])
    segs.append({"kind": "vocal", "start": round(a, 3), "end": round(b, 3), "text": " ".join(toks)})
    return segs


def segment_map(words: list[dict], duration: float, gap: float = 0.8) -> list[dict]:
    vocals = vocal_segments(words, gap=gap)
    out = []
    t = 0.0
    for v in vocals:
        if v["start"] - t > 0.25:
            out.append({"kind": "instrumental", "start": round(t, 3), "end": round(v["start"], 3)})
        out.append(v)
        t = v["end"]
    if duration - t > 0.25:
        out.append({"kind": "instrumental", "start": round(t, 3), "end": round(duration, 3)})
    return out


def group_lines(words: list[dict], gap: float = 0.45) -> list[dict]:
    spoken = [w for w in words if w.get("type") == "word" and w.get("start") is not None]
    lines = []
    buf = []
    for w in spoken:
        if buf and float(w["start"]) - float(buf[-1]["end"] or buf[-1]["start"]) > gap:
            lines.append(_line(buf))
            buf = [w]
        else:
            buf.append(w)
    if buf:
        lines.append(_line(buf))
    return lines


def _line(buf: list[dict]) -> dict:
    return {
        "start": float(buf[0]["start"]),
        "end": float(buf[-1]["end"] or buf[-1]["start"]),
        "text": " ".join(w["text"] for w in buf),
        "words": buf,
    }


def lyrics_heard_text(lines: list[dict]) -> str:
    rows = []
    for ln in lines:
        rows.append(f"{ln['start']:8.3f}  {ln['end']:8.3f}  {ln['text']}")
    return "\n".join(rows) + ("\n" if rows else "")


def _post_scribe(path: Path, model: str, language: str) -> dict:
    key = _key()
    boundary = "----ScribeBoundary" + uuid.uuid4().hex
    fields = {
        "model_id": model,
        "timestamps_granularity": "word",
        "language_code": language,
    }
    data = bytearray()
    for k, v in fields.items():
        data.extend(f"--{boundary}\r\n".encode())
        data.extend(f'Content-Disposition: form-data; name="{k}"\r\n\r\n'.encode())
        data.extend(f"{v}\r\n".encode())
    raw = path.read_bytes()
    name = path.name.replace('"', "")
    data.extend(f"--{boundary}\r\n".encode())
    data.extend(f'Content-Disposition: form-data; name="file"; filename="{name}"\r\n'.encode())
    data.extend(b"Content-Type: application/octet-stream\r\n\r\n")
    data.extend(raw)
    data.extend(f"\r\n--{boundary}--\r\n".encode())
    req = urllib.request.Request(
        SCRIBE_URL,
        data=bytes(data),
        method="POST",
        headers={
            "xi-api-key": key,
            "Content-Type": f"multipart/form-data; boundary={boundary}",
            "Accept": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=300) as resp:
            body = resp.read()
            return json.loads(body.decode("utf-8"))
    except urllib.error.HTTPError as e:
        err = e.read().decode("utf-8", "replace")
        raise RuntimeError(redact(f"Scribe HTTP {e.code}: {err[:500]}", key)) from None
    except urllib.error.URLError as e:
        raise RuntimeError(redact(f"Scribe request failed: {e.reason}", key)) from None


def transcribe(
    path: str | Path,
    *,
    model: str = MODEL,
    language: str = "eng",
    duration: float | None = None,
    use_cache: bool = True,
) -> dict:
    """Return a packed transcript dict. Cached by sha256 of the source file + model."""
    path = Path(path)
    cpath = cache_path(path, model, language)
    if use_cache and cpath.is_file():
        packed = json.loads(cpath.read_text())
        packed["cache"] = "hit"
        packed["cache_path"] = str(cpath)
        return packed
    payload = _post_scribe(path, model, language)
    words = _parse_words(payload)
    packed = {
        "schema": "arkhe.lyric_journey.transcript/v1",
        "source": str(path.resolve()),
        "source_sha256": file_sha256(path),
        "model": model,
        "language_code": payload.get("language_code") or language,
        "language_probability": payload.get("language_probability"),
        "text": payload.get("text") or "",
        "duration": duration,
        "words": words,
        "raw_word_count": len(words),
    }
    # do not store a nested copy of a key; raw payload has no key
    packed["scribe_raw"] = payload
    cpath.write_text(json.dumps(packed, indent=2))
    packed["cache"] = "miss"
    packed["cache_path"] = str(cpath)
    return packed


def enrich(packed: dict, duration: float | None = None) -> dict:
    dur = duration if duration is not None else packed.get("duration")
    words = packed.get("words") or []
    spoken_end = max((float(w["end"]) for w in words if w.get("type") == "word" and w.get("end") is not None), default=0.0)
    dur = float(dur or spoken_end or 0.0)
    packed["duration"] = dur
    packed["lines"] = group_lines(words)
    packed["segments"] = segment_map(words, dur)
    packed["has_vocals"] = any(s["kind"] == "vocal" for s in packed["segments"])
    return packed
