\
"""Portable word clock, after Post Visualizer's Plan.WT.

A single list of (start, end) in *output* seconds that typography, camera
kicks and QC all read. Copied in spirit from pv.core.Plan (WT, word_index_at,
cues of the form word:N / word:N:end) without importing that engine.
"""
from __future__ import annotations

from typing import Iterable


class WordClock:
    def __init__(self, words: Iterable[dict], fps: int = 30, lead: float = 0.04):
        self.words = []
        for w in words:
            self.words.append({
                "text": w.get("text") or w.get("w") or "",
                "start": float(w["start"] if "start" in w else w.get("s") or w.get("out_s")),
                "end": float(w["end"] if "end" in w else w.get("e") or w.get("out_e")),
                "hero": bool(w.get("hero") or w.get("kind") in {"hero", "hero_now", "hero_now2"}),
                "line": w.get("line"),
            })
        self.words.sort(key=lambda w: w["start"])
        # WT: typography should land `lead` seconds before the sung onset
        # (Lyric Journey landing rule: 40 ms).
        self.lead = lead
        self.fps = fps
        self.WT = [(w["start"], w["end"]) for w in self.words]
        self.cues = self._cues()

    def _cues(self) -> dict:
        c = {}
        for i, (s, e) in enumerate(self.WT):
            c[f"word:{i}"] = s
            c[f"word:{i}:end"] = e
            c[f"word:{i}:land"] = s - self.lead
        if self.words:
            c["first"] = self.WT[0][0]
            c["last_end"] = self.WT[-1][1]
        return c

    def cue(self, name: str | float) -> float:
        if isinstance(name, (int, float)) and not isinstance(name, bool):
            return float(name)
        return float(self.cues[name])

    def word_index_at(self, t: float) -> int:
        idx = -1
        for i, (s, e) in enumerate(self.WT):
            if t >= s - self.lead:
                idx = i
        return idx

    def active(self, t: float, hold_extra: float = 0.10) -> list[dict]:
        out = []
        for i, w in enumerate(self.words):
            if w["start"] - self.lead <= t <= w["end"] + hold_extra:
                out.append({**w, "index": i})
        return out

    def current(self, t: float) -> dict | None:
        acts = self.active(t)
        return acts[-1] if acts else None

    def summary(self) -> dict:
        return {
            "n_words": len(self.words),
            "first": None if not self.WT else self.WT[0][0],
            "last_end": None if not self.WT else self.WT[-1][1],
            "lead": self.lead,
        }
