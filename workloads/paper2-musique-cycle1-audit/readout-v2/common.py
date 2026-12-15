"""Canonical normalization, hashing, table fingerprinting, and text hygiene for readout-v2.

Strictly standard-library only, double-blind clean (zero personal paths or secrets).
"""
from __future__ import annotations

import hashlib
import json
import re
import unicodedata
from collections import Counter
from typing import Iterable, Sequence

# Reuse safety pattern aligned with supply-v1 reading.SAFETY plus prompt-injection guards.
SAFETY_RE = re.compile(
    r"(?:[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]|```|</?system>|</?assistant>|</?user>|<\|im_)",
    re.IGNORECASE,
)

PLACE_SUFFIXES = (
    "census designated place",
    "consolidated government",
    "metropolitan government",
    "unified government",
    "census area",
    "municipality",
    "borough",
    "parish",
    "county",
    "village",
    "township",
    "town",
    "city",
    "cdp",
)

_PLACE_SUFFIX_RE = re.compile(
    r"(?:\s+(?:" + "|".join(re.escape(s) for s in PLACE_SUFFIXES) + r"))+$",
    re.IGNORECASE,
)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def canonical_json_bytes(obj: object) -> bytes:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def canonical_hash(*parts: object) -> str:
    return sha256_bytes(canonical_json_bytes(parts))


def norm_compat(text: str) -> str:
    """Historical supply-v1 casefold + collapsed whitespace normalization."""
    return " ".join(str(text).casefold().split())


def norm_nfkc_alnum(text: str) -> str:
    """Secondary NFKC, casefold, punctuation-insensitive key."""
    s = unicodedata.normalize("NFKC", str(text)).casefold()
    tokens = re.findall(r"[0-9a-z]+", s)
    return " ".join(tokens)


def word_tokens(text: str) -> tuple[str, ...]:
    return tuple(re.findall(r"[a-z]+", unicodedata.normalize("NFKC", str(text)).casefold()))


def strip_place_suffix(name: str) -> str:
    base = norm_compat(name)
    stripped = _PLACE_SUFFIX_RE.sub("", base).strip()
    return stripped or base


def token_subsequence_overlap(a: Sequence[str], b: Sequence[str]) -> bool:
    """True iff one non-empty token sequence occurs contiguously inside the other."""
    if not a or not b:
        return False
    short, long = (a, b) if len(a) <= len(b) else (b, a)
    n, m = len(short), len(long)
    return any(long[i : i + n] == short for i in range(m - n + 1))


def table_ordered_identity(headers: Sequence[str], rows: Sequence[Sequence[str]]) -> str:
    """Ordered normalized table digest compatible with column_pairs.identity()."""
    h = [norm_compat(c) for c in headers]
    r = [[norm_compat(v) for v in row] for row in rows]
    return canonical_hash("table_ordered@v1", h, r)


def table_permutation_invariant_identity(
    headers: Sequence[str], rows: Sequence[Sequence[str]]
) -> str | None:
    """Permutation-invariant {header_set, row_multiset} SHA-256 over normalized header-cell pairs.

    Returns None if headers have ambiguous duplicates (which should be rejected or flagged).
    """
    h = [norm_compat(c) for c in headers]
    if not h or len(set(h)) != len(h):
        return None
    header_set = sorted(h)
    width = len(h)
    row_sigs: list[str] = []
    for row in rows:
        if len(row) != width:
            continue
        pairs = sorted((h[j], norm_compat(row[j])) for j in range(width))
        row_sigs.append(canonical_hash("row_map@v1", pairs))
    row_sigs.sort()
    return canonical_hash("table_perm_inv@v1", header_set, row_sigs)


def table_cell_bag_identity(headers: Sequence[str], rows: Sequence[Sequence[str]]) -> str:
    """Fallback permutation-invariant multiset digest even when duplicate headers exist."""
    h = sorted(norm_compat(c) for c in headers)
    row_bags = sorted(sorted(norm_compat(v) for v in row) for row in rows)
    return canonical_hash("table_bag@v1", h, row_bags)


def projected_rectangle_identity(
    *,
    filter_header: str,
    prop_headers: tuple[str, str],
    selectors: tuple[str, str],
    values_2x2: tuple[tuple[str, str], tuple[str, str]],
    fixed_predicate: tuple[str, str] | None = None,
) -> str:
    """Axis-permutation-invariant digest of a 2x2 projected rectangle."""
    p0, p1 = norm_compat(prop_headers[0]), norm_compat(prop_headers[1])
    s0, s1 = norm_compat(selectors[0]), norm_compat(selectors[1])
    cells = sorted(
        (
            (p0, s0, norm_compat(values_2x2[0][0])),
            (p0, s1, norm_compat(values_2x2[0][1])),
            (p1, s0, norm_compat(values_2x2[1][0])),
            (p1, s1, norm_compat(values_2x2[1][1])),
        )
    )
    fixed = (
        (norm_compat(fixed_predicate[0]), norm_compat(fixed_predicate[1]))
        if fixed_predicate is not None
        else None
    )
    return canonical_hash("rect_2x2@v1", norm_compat(filter_header), fixed, cells)


def delexicalize_places_text(
    text: str,
    places: Sequence[str],
    years: Sequence[str],
) -> str:
    """Replace place names (case-insensitively, longest first) and years with role-neutral slots."""
    out = unicodedata.normalize("NFKC", str(text))
    # Replace places longest-first to avoid partial replacement.
    place_pairs = sorted(
        {(p, f"<P{idx}>") for idx, p in enumerate(places) if p},
        key=lambda x: -len(x[0]),
    )
    for literal, token in place_pairs:
        out = re.sub(re.escape(literal), token, out, flags=re.IGNORECASE)
        stripped = strip_place_suffix(literal)
        if stripped and stripped != norm_compat(literal):
            out = re.sub(r"\b" + re.escape(stripped) + r"\b", token, out, flags=re.IGNORECASE)
    for idx, yr in enumerate(years):
        out = re.sub(r"\b" + re.escape(str(yr)) + r"\b", f"<Y{idx}>", out)
    # Normalize slot labels to symmetric placeholders so P0/P1 permutation doesn't evade overlap check.
    out = re.sub(r"<P[0-9]+>", "<P>", out)
    out = re.sub(r"<Y[0-9]+>", "<Y>", out)
    return norm_compat(out)


def token_ngrams(text: str, n: int) -> set[tuple[str, ...]]:
    toks = re.findall(r"<[py]>|[0-9a-z]+", norm_compat(text))
    if len(toks) < n:
        return {tuple(toks)} if toks else set()
    return {tuple(toks[i : i + n]) for i in range(len(toks) - n + 1)}


def jaccard(a: set, b: set) -> float:
    if not a and not b:
        return 1.0
    if not a or not b:
        return 0.0
    return len(a & b) / len(a | b)


def containment(a: set, b: set) -> float:
    if not a or not b:
        return 0.0
    return len(a & b) / min(len(a), len(b))


def check_wording_novelty(
    candidate_delex: str,
    historical_delex_list: Iterable[str],
    *,
    max_4gram_jaccard: float = 0.50,
    max_5gram_jaccard: float = 0.80,
    max_5gram_containment: float = 0.90,
) -> dict[str, object]:
    """Verify candidate delexicalized wording has zero exact or near-duplicate overlap."""
    cand_norm = norm_compat(candidate_delex)
    cand_4 = token_ngrams(cand_norm, 4)
    cand_5 = token_ngrams(cand_norm, 5)
    best_j4 = 0.0
    best_j5 = 0.0
    best_c5 = 0.0
    exact_hit = False
    for hist in historical_delex_list:
        h_norm = norm_compat(hist)
        if cand_norm == h_norm:
            exact_hit = True
        j4 = jaccard(cand_4, token_ngrams(h_norm, 4))
        j5 = jaccard(cand_5, token_ngrams(h_norm, 5))
        c5 = containment(cand_5, token_ngrams(h_norm, 5))
        if j4 > best_j4:
            best_j4 = j4
        if j5 > best_j5:
            best_j5 = j5
        if c5 > best_c5:
            best_c5 = c5
    ok = (
        not exact_hit
        and best_j4 <= max_4gram_jaccard
        and best_j5 < max_5gram_jaccard
        and best_c5 < max_5gram_containment
    )
    return {
        "ok": ok,
        "exact_hit": exact_hit,
        "max_4gram_jaccard": round(best_j4, 6),
        "max_5gram_jaccard": round(best_j5, 6),
        "max_5gram_containment": round(best_c5, 6),
    }
