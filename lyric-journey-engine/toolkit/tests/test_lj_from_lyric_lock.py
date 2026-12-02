
"""Tests for lj_from_lyric_lock.mapper."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from lj_from_lyric_lock import (  # noqa: E402
    interpolate,
    map_sheet_times,
    parse_sheet_lines,
    sheet_words,
    tidy,
)

SHEET = """[Chorus]
So whatever the work got loud
Doesn't mean the mark is down
And even when it all gets close
It's never been so far around
(On my way)
"""


def _run(reply):
    sheet = sheet_words(parse_sheet_lines(SHEET))
    mapped, review = map_sheet_times(sheet, reply)
    duration = max(w["end"] for w in reply)
    interpolate(mapped, duration)
    tidy(mapped, duration, review)
    return mapped, review


def test_identity_times():
    # 28 sheet tokens with fake times 1..28
    tokens = []
    for L in parse_sheet_lines(SHEET):
        tokens.extend(L["tokens"])
    reply = [{"text": t, "start": float(i), "end": float(i) + 0.5, "loss": 0.1} for i, t in enumerate(tokens)]
    mapped, _ = _run(reply)
    assert [w["text"] for w in mapped] == tokens
    for w, r in zip(mapped, reply):
        assert abs(w["start"] - r["start"]) < 1e-6, (w, r)
        assert abs(w["end"] - r["end"]) < 1e-6, (w, r)


def test_paren_split_on_my_way():
    """CTC emits On/my/way; sheet keeps (On and way)."""
    # only the tag, plus a dummy before so interpolation isn't needed
    prefix = [{"text": "around", "start": 13.0, "end": 15.0, "loss": 0.1}]
    reply = prefix + [
        {"text": "On", "start": 16.62, "end": 17.06, "loss": 0.1},
        {"text": "my", "start": 17.14, "end": 17.44, "loss": 0.1},
        {"text": "way", "start": 17.64, "end": 17.88, "loss": 0.1},
    ]
    mapped, _ = _run(reply)
    tag = [w for w in mapped if w["line_id"] == "L4"]
    assert [w["text"] for w in tag] == ["(On", "my", "way)"]
    assert tag[0]["start"] == 16.62 and tag[0]["end"] == 17.06
    assert tag[1]["start"] == 17.14 and tag[1]["end"] == 17.44
    assert tag[2]["start"] == 17.64 and tag[2]["end"] == 17.88


def test_single_phrase_token():
    prefix = [{"text": "around", "start": 13.0, "end": 15.0, "loss": 0.1}]
    reply = prefix + [{"text": "(On my way)", "start": 16.62, "end": 17.88, "loss": 0.1}]
    mapped, _ = _run(reply)
    tag = [w for w in mapped if w["line_id"] == "L4"]
    assert [w["text"] for w in tag] == ["(On", "my", "way)"]
    assert tag[0]["start"] == 16.62
    assert tag[2]["end"] == 17.88
    assert tag[0]["end"] <= tag[1]["start"] <= tag[1]["end"] <= tag[2]["start"]


def test_omitted_oh_oh_does_not_steal_on():
    """Display sheet omits (Oh-oh-oh-oh); its times must not be given to (On."""
    prefix = [{"text": "around", "start": 13.0, "end": 15.236, "loss": 0.1}]
    reply = prefix + [
        {"text": "(Oh-oh-oh-oh)", "start": 15.276, "end": 16.938, "loss": 0.2},
        {"text": "(On", "start": 17.058, "end": 17.158, "loss": 0.2},
        {"text": "my", "start": 17.098, "end": 17.198, "loss": 0.2},
        {"text": "way)", "start": 17.138, "end": 17.418, "loss": 0.2},
    ]
    mapped, _ = _run(reply)
    tag = [w for w in mapped if w["line_id"] == "L4"]
    assert [w["text"] for w in tag] == ["(On", "my", "way)"]
    assert abs(tag[0]["start"] - 17.058) < 1e-6, tag[0]
    assert tag[0]["start"] >= 17.0  # must not start at the oh-oh (15.276)
    assert tag[2]["end"] == 17.418


if __name__ == "__main__":
    test_identity_times()
    print("ok identity")
    test_paren_split_on_my_way()
    print("ok paren-split")
    test_single_phrase_token()
    print("ok single-phrase")
    test_omitted_oh_oh_does_not_steal_on()
    print("ok omitted oh-oh")
    print("all passed")
