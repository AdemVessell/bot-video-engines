\
"""ElevenLabs Forced Alignment client (stdlib only). Never prints or writes the API key."""
from __future__ import annotations

import json
import os
import uuid
import urllib.error
import urllib.request
from pathlib import Path

from .scribe import redact

ENDPOINT = "https://api.elevenlabs.io/v1/forced-alignment"
MIN_WORD_S = 0.040
BUNCH_WINDOW_S = 0.080
BUNCH_COUNT = 3


def _key() -> str:
    k = os.environ.get("ELEVENLABS_API_KEY") or ""
    if not k:
        raise RuntimeError("ELEVENLABS_API_KEY is not set")
    return k


def build_multipart(audio_path: str | Path, text: str, boundary: str | None = None):
    if boundary is None:
        boundary = "----lj-tools-align-" + uuid.uuid4().hex
    filename = Path(audio_path).name.replace('"', "").replace("\r", "").replace("\n", "")
    audio = Path(audio_path).read_bytes()
    crlf = b"\r\n"
    sep = b"--" + boundary.encode("ascii")
    file_head = (
        sep + crlf
        + f'Content-Disposition: form-data; name="file"; filename="{filename}"'.encode("ascii")
        + crlf
        + b"Content-Type: audio/wav" + crlf + crlf
    )
    text_head = (
        sep + crlf
        + b'Content-Disposition: form-data; name="text"' + crlf
        + b"Content-Type: text/plain; charset=utf-8" + crlf + crlf
    )
    closer = sep + b"--" + crlf
    body = file_head + audio + crlf + text_head + text.encode("utf-8") + crlf + closer
    content_type = f"multipart/form-data; boundary={boundary}"
    return body, content_type


def request_alignment(audio_path: str | Path, text: str, dest_json: str | Path) -> dict:
    """POST and write the raw reply to dest_json. Key is only used in the request header."""
    key = _key()
    dest_json = Path(dest_json)
    dest_json.parent.mkdir(parents=True, exist_ok=True)
    body, content_type = build_multipart(audio_path, text)
    req = urllib.request.Request(
        ENDPOINT,
        data=body,
        headers={"xi-api-key": key, "Content-Type": content_type},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=240) as resp:
            status = resp.getcode()
            raw = resp.read()
    except urllib.error.HTTPError as e:
        raw = e.read() or b""
        _save_error(dest_json, e.code, raw, key)
        raise RuntimeError(redact(f"Forced Alignment HTTP {e.code}", key)) from None
    except urllib.error.URLError as e:
        raise RuntimeError(redact(f"Forced Alignment request failed: {e.reason}", key)) from None
    if status != 200:
        _save_error(dest_json, status, raw, key)
        raise RuntimeError(f"Forced Alignment HTTP {status}")
    # scan just in case
    if key.encode() in raw:
        raw = raw.replace(key.encode(), b"[REDACTED]")
    dest_json.write_bytes(raw)
    return json.loads(raw.decode("utf-8"))


def _save_error(dest_json: Path, status: int, raw: bytes, key: str) -> None:
    err_path = dest_json.parent / "elevenlabs_error.json"
    if key.encode() in (raw or b""):
        raw = (raw or b"").replace(key.encode(), b"[REDACTED]")
    err_path.write_bytes(raw or b"")


def reply_words(reply: dict) -> list[dict]:
    ws = reply.get("words")
    if not isinstance(ws, list):
        raise ValueError("alignment reply has no words list")
    out = []
    for w in ws:
        text = (w.get("text") or "").strip()
        if not text:
            continue
        out.append({
            "text": text,
            "start": w.get("start"),
            "end": w.get("end"),
            "loss": w.get("loss"),
        })
    return out


def flag_suspicious(words: list[dict], min_dur: float = MIN_WORD_S) -> list[dict]:
    """Mark words with duration < min_dur or bunched starts."""
    flagged = []
    starts = []
    for i, w in enumerate(words):
        reasons = []
        s, e = w.get("start"), w.get("end")
        if s is None or e is None:
            reasons.append("missing_time")
            dur = None
        else:
            dur = float(e) - float(s)
            if dur < min_dur:
                reasons.append(f"short_duration:{dur:.4f}s")
        if s is not None:
            starts.append((i, float(s)))
        if reasons:
            flagged.append({"index": i, "text": w.get("text"), "reasons": reasons, "start": s, "end": e})
            w["rejected"] = True
            w["reject_reasons"] = reasons
        else:
            w["rejected"] = False
    # bunched: any window of BUNCH_WINDOW_S containing BUNCH_COUNT starts
    for i, (idx, st) in enumerate(starts):
        cluster = [j for j, (k, t) in enumerate(starts) if st <= t <= st + BUNCH_WINDOW_S]
        if len(cluster) >= BUNCH_COUNT:
            for j in cluster:
                k = starts[j][0]
                w = words[k]
                w["rejected"] = True
                reasons = list(w.get("reject_reasons") or [])
                tag = f"bunched:{len(cluster)}_in_{BUNCH_WINDOW_S:.3f}s"
                if tag not in reasons:
                    reasons.append(tag)
                w["reject_reasons"] = reasons
                if not any(f["index"] == k and "bunched" in " ".join(f["reasons"]) for f in flagged):
                    flagged.append({"index": k, "text": w.get("text"), "reasons": reasons, "start": w.get("start"), "end": w.get("end")})
    return flagged
