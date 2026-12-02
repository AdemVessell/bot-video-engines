
"""Token normalization and sequence alignment for lyric matching."""
from __future__ import annotations

import re
import unicodedata
from typing import Iterable, Sequence

# Common sung/sheet variants. Applied after punctuation strip + case fold.
_ALIASES = {
    "goin": "going",
    "gon": "going",
    "gonna": "gonna",
    "wanna": "wanna",
    "gotta": "gotta",
    "youre": "youre",
    "youve": "you",
    "loves": "love",
    "whispering": "wisping",
    "youll": "youll",
    "its": "its",
    "im": "im",
    "dont": "dont",
    "aint": "aint",
    "thats": "thats",
    "n": "and",
    "ya": "you",
    "yeah": "yeah",
}

_APOS = {"'", "’", "`"}


def fold(s: str) -> str:
    s = unicodedata.normalize("NFKC", s or "")
    for a in _APOS:
        s = s.replace(a, "")
    return s


def token(s: str) -> str:
    s = fold(s).lower()
    s = re.sub(r"[^a-z0-9]+", "", s)
    return _ALIASES.get(s, s)


def is_content(tok: str) -> bool:
    return bool(tok) and tok not in {"", "a", "an", "the", "and", "or", "to", "of", "in"}


def tokenize(text: str) -> list[str]:
    parts = re.findall(r"[A-Za-z0-9']+|[’`]", fold(text))
    # re.findall above is messy with curly quotes already stripped
    parts = re.findall(r"[A-Za-z0-9]+", fold(text))
    out = []
    for p in parts:
        t = token(p)
        if t:
            out.append(t)
    return out


def tokenize_keep(text: str) -> list[tuple[str, str]]:
    """Return (original_surface, normalized) for letter/digit runs."""
    out = []
    for m in re.finditer(r"[A-Za-z0-9']+", fold(text)):
        surf = m.group(0)
        t = token(surf)
        if t:
            out.append((surf, t))
    return out


def skip_sheet_line(line: str) -> bool:
    s = line.strip()
    if not s:
        return True
    if s.startswith("#"):
        return True
    # Production notes like [Verse] or [vocal swell]
    if re.fullmatch(r"\[.*\]", s):
        return True
    return False


def sheet_lines(text: str) -> list[str]:
    return [ln.rstrip() for ln in text.splitlines() if not skip_sheet_line(ln)]


def tokens_of_line(line: str) -> list[str]:
    return tokenize(line)



def levenshtein(a: str, b: str) -> int:
    if a == b:
        return 0
    if not a:
        return len(b)
    if not b:
        return len(a)
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            ins, delete, sub = cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + (ca != cb)
            cur.append(min(ins, delete, sub))
        prev = cur
    return prev[-1]


def tokens_equal(a: str, b: str) -> bool:
    """Exact, clitic/prefix, or close STT variant (long tokens only)."""
    if a == b:
        return True
    if not a or not b:
        return False
    if len(a) >= 4 and len(b) >= 4:
        if a.startswith(b) or b.startswith(a):
            if abs(len(a) - len(b)) <= 2:
                return True
    la, lb = len(a), len(b)
    ed = levenshtein(a, b)
    if min(la, lb) >= 5 and ed <= 2:
        return True
    if min(la, lb) >= 6 and ed <= 3 and ed / max(la, lb) <= 0.4:
        return True
    return False


def nw_align(a: Sequence[str], b: Sequence[str], match=2, mismatch=-1, gap=-1):
    """Needleman–Wunsch. Returns list of (i,j)| (i,None)| (None,j) and score."""
    n, m = len(a), len(b)
    F = [[0] * (m + 1) for _ in range(n + 1)]
    P = [[0] * (m + 1) for _ in range(n + 1)]  # 0 diag, 1 up, 2 left
    for i in range(1, n + 1):
        F[i][0] = i * gap
        P[i][0] = 1
    for j in range(1, m + 1):
        F[0][j] = j * gap
        P[0][j] = 2
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            d = F[i - 1][j - 1] + (match if tokens_equal(a[i - 1], b[j - 1]) else mismatch)
            u = F[i - 1][j] + gap
            l = F[i][j - 1] + gap
            best = d
            ptr = 0
            if u > best:
                best, ptr = u, 1
            if l > best:
                best, ptr = l, 2
            F[i][j] = best
            P[i][j] = ptr
    i, j = n, m
    path = []
    while i > 0 or j > 0:
        p = P[i][j] if i or j else 0
        if i and j and p == 0:
            path.append((i - 1, j - 1))
            i -= 1
            j -= 1
        elif i and (j == 0 or p == 1):
            path.append((i - 1, None))
            i -= 1
        else:
            path.append((None, j - 1))
            j -= 1
    path.reverse()
    return path, F[n][m]


def find_subsequence(hay: Sequence[str], needle: Sequence[str], max_gaps: int | None = None):
    """All (start_idx, end_idx_inclusive, n_matched, n_gaps) for needle in hay, in order.
    Allows skipped hay tokens between needle tokens. Requires all needle tokens to match
    unless we allow a small miss: here all needle content tokens must appear in order.
    """
    if not needle:
        return []
    hits = []
    n = len(hay)
    m = len(needle)
    # DP: for each hay position, try to start
    for i in range(n):
        if not tokens_equal(hay[i], needle[0]):
            continue
        k = 1
        gaps = 0
        last = i
        j = i + 1
        while k < m and j < n:
            if tokens_equal(hay[j], needle[k]):
                k += 1
                last = j
            else:
                gaps += 1
            j += 1
        if k == m:
            if max_gaps is None or gaps <= max_gaps:
                hits.append({"start": i, "end": last, "matched": m, "gaps": gaps})
    return hits


def line_in_tokens(sung: Sequence[str], line_toks: Sequence[str], min_frac=0.8) -> dict:
    """Is this lyric line present as an in-order subsequence of sung tokens?"""
    need = [t for t in line_toks if is_content(t)] or list(line_toks)
    if not need:
        return {"present": False, "frac": 0.0, "hit": None}
    # allow dropping up to (1-min_frac) of need tokens
    min_m = max(1, int(round(min_frac * len(need))))
    best = None
    # try full, then drop trailing/leading small words already filtered
    # sliding: find longest prefix of `need` that appears
    # also try skipping up to 1 token in need
    def search(needl):
        hits = find_subsequence(sung, needl, max_gaps=max(3, len(needl)))
        return hits[0] if hits else None

    hit = search(need)
    if hit:
        return {"present": True, "frac": 1.0, "hit": hit}
    # drop one need token at a time if len>=4
    if len(need) >= 4:
        for skip in range(len(need)):
            need2 = need[:skip] + need[skip + 1 :]
            hit = search(need2)
            if hit:
                frac = len(need2) / len(need)
                if frac >= min_frac:
                    return {"present": True, "frac": frac, "hit": hit}
                if best is None or frac > best["frac"]:
                    best = {"present": False, "frac": frac, "hit": hit}
    # prefix coverage
    for L in range(len(need), 0, -1):
        hit = search(need[:L])
        if hit:
            frac = L / len(need)
            present = frac >= min_frac
            return {"present": present, "frac": frac, "hit": hit}
    return best or {"present": False, "frac": 0.0, "hit": None}
