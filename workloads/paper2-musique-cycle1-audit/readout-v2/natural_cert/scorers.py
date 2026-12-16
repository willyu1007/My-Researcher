"""Deterministic, strictly gold-free exact-rational (fractions.Fraction) scorers (b_d, c_d).

ZERO LEAKAGE CONTRACT:
  - Every public scoring function accepts ONLY a BlindInput dataclass containing query text
    and candidate texts (no gold labels, registers, positive/rival sets, or answers).
  - For TempReason, b_d strips the directional keyword (before/after) from the query before
    computing unit-normalized BM25, guaranteeing b_d(before) == b_d(after) identically.
  - All returned scores are exact fractions.Fraction values (via scaled integers for BM25
    and exact rational ratios for condition compatibility).
"""
from __future__ import annotations

import math
import re
from collections import Counter
from fractions import Fraction
from typing import Any, Sequence

from .loaders import (
    DIRECTION_RE,
    MONTHS,
    TEMPREASON_CLAUSE_RE,
    MusiqueBlindInput,
    MusiqueSentenceBlindInput,
    TempReasonBlindInput,
    normalize_ws_cf,
)

SCALE = 10000
BM25_K1 = 1.2
BM25_B = 0.75
TEMPORAL_DECAY_MONTHS = 120  # 10 years in months

# Standard English stopword list matching supply-v1/reading.py
STOPWORDS = frozenset(
    "a an the who where when which whose how what of is and on off be to did do "
    "were was for in has that with by from are does as been it at s about there".split()
)

# Fixed domain-general English qualifier/condition lexicon (defined a priori, zero label peeking)
QUALIFIER_LEXICON = frozenset(
    {
        "current",
        "incumbent",
        "former",
        "previous",
        "future",
        "next",
        "last",
        "first",
        "oldest",
        "youngest",
        "largest",
        "smallest",
        "highest",
        "lowest",
        "most",
        "least",
        "maximum",
        "minimum",
        "wider",
        "before",
        "after",
        "since",
        "until",
        "by",
        "during",
        "annual",
        "opening",
        "female",
        "male",
        "outdoor",
        "indoor",
        "global",
        "globally",
        "worldwide",
        "national",
        "official",
        "traditional",
        "democratic",
        "republican",
        "catholic",
        "parent",
        "equivalent",
        "capital",
        "capitol",
        "end",
        "million",
        "billion",
        "thousand",
    }
)

WORD_RE = re.compile(r"[^\W_]+")
YEAR_RE = re.compile(r"\b(?:1[0-9]{3}|20[0-9]{2})\b")
NUM_RE = re.compile(r"\b\d+(?:,\d+)*(?:\.\d+)?\b")

SCORER_SPECIFICATION: dict[str, Any] = {
    "quantization_scale": SCALE,
    "bm25_k1": BM25_K1,
    "bm25_b": BM25_B,
    "bm25_idf_formula": "ln((n + 1) / (df[t] + 0.5))",
    "bm25_unit_normalization": "raw_bm25[d] / max(raw_bm25) quantized to Fraction(round(v * 10000), 10000)",
    "tempreason": {
        "b_d": (
            "Direction-blind unit-normalized Okapi BM25 over candidate fact tokens after stripping "
            "the whole-word directional cue (before/after) from the query. Provably identical across "
            "before/after twins."
        ),
        "c_d": (
            "Gold-free directional temporal alignment relative to the query-referenced anchor clause "
            "(extracted strictly from query suffix after before/after and candidate 'from Mon, YYYY to Mon, YYYY.' "
            "clauses): anchor fact receives +1; compatible-side fact (hi < A_lo for before; lo > A_hi for after) "
            "receives +120 / (120 + gap_months) in (0, 1); incompatible-side fact receives "
            "-120 / (120 + gap_months) in (-1, 0); overlapping or unparsed receives 0."
        ),
        "temporal_decay_months": TEMPORAL_DECAY_MONTHS,
    },
    "musique": {
        "b_d": (
            "Standard Okapi BM25 over (title repeated 2x + body) against query + steps (with #k placeholders "
            "stripped), unit-normalized by max(raw_bm25) and quantized to Fraction(round(v * 10000), 10000)."
        ),
        "c_d": (
            "Exact rational average (1/2)*qual_compat + (1/2)*step_cond_compat: "
            "qual_compat = |Q_qual intersect D| / |Q_qual| minus 1/2 if query specifies 4-digit year(s) "
            "and passage contains 4-digit year(s) with empty intersection; "
            "step_cond_compat = max over steps s of |T_cond(s) intersect D| / |T_cond(s)| where T_cond(s) "
            "retains non-stopword lowercase condition/relation tokens (excluding mid-step capitalized proper nouns)."
        ),
        "qualifier_lexicon_size": len(QUALIFIER_LEXICON),
    },
}


def tokenize_content(text: str) -> list[str]:
    return [t for t in WORD_RE.findall(text.casefold()) if t not in STOPWORDS]


def bm25_unit_rational(
    query_terms: Sequence[str],
    doc_term_lists: Sequence[Sequence[str]],
) -> list[Fraction]:
    """Compute unit-normalized Okapi BM25 as exact Fractions in [0, 1].

    Order-invariant across permutations of doc_term_lists because IDF and avgdl
    depend only on the multiset of documents.
    """
    n = len(doc_term_lists)
    if n == 0:
        return []
    counts = [Counter(ts) for ts in doc_term_lists]
    df: Counter[str] = Counter(t for c in counts for t in c)
    avgdl = max(1.0, sum(sum(c.values()) for c in counts) / n)
    qset = sorted(set(query_terms))
    raw: list[float] = []
    for c in counts:
        dl = sum(c.values())
        norm = BM25_K1 * ((1.0 - BM25_B) + BM25_B * dl / avgdl)
        val = math.fsum(
            math.log((n + 1.0) / (df[t] + 0.5)) * (BM25_K1 + 1.0) * c[t] / (norm + c[t])
            for t in qset
            if c[t]
        )
        raw.append(val)
    max_val = max(raw)
    if max_val <= 0.0:
        return [Fraction(0) for _ in raw]
    return [Fraction(round((v / max_val) * SCALE), SCALE) for v in raw]


def score_tempreason_blind(
    inp: TempReasonBlindInput,
) -> tuple[list[Fraction], list[Fraction]]:
    """Compute exact-rational gold-free (b_d, c_d) for one TempReason directional query."""
    qn = normalize_ws_cf(inp.question)
    matches = list(DIRECTION_RE.finditer(qn))
    side = matches[0].group(0) if len(matches) == 1 else ""
    sign = -1 if side == "before" else (1 if side == "after" else 0)

    # Strictly direction-blind base score b_d: strip before/after from query
    q_blind = DIRECTION_RE.sub(" ", qn)
    b = bm25_unit_rational(tokenize_content(q_blind), [tokenize_content(f) for f in inp.facts])

    # Extract anchor phrase strictly from query suffix after before/after
    anchor_phrase = ""
    if len(matches) == 1:
        tail = qn[matches[0].end() :].strip()
        anchor_phrase = tail[:-1].strip() if tail.endswith("?") else tail

    # Parse candidate date intervals and identify anchor candidate strictly from text
    parsed: list[tuple[str, tuple[int, int] | None]] = []
    anchor_matches: list[int] = []
    for idx, fact in enumerate(inp.facts):
        fn = normalize_ws_cf(fact)
        cm = TEMPREASON_CLAUSE_RE.fullmatch(fn)
        if cm:
            stem, m0, y0, m1, y1 = cm.groups()
            iv = (int(y0) * 12 + MONTHS.index(m0), int(y1) * 12 + MONTHS.index(m1))
            parsed.append((stem, iv))
            if anchor_phrase and stem.endswith(" " + anchor_phrase):
                anchor_matches.append(idx)
        else:
            parsed.append((fn, None))

    anchor_idx = anchor_matches[0] if len(anchor_matches) == 1 else None
    if anchor_idx is None or parsed[anchor_idx][1] is None or sign == 0:
        return b, [Fraction(0) for _ in inp.facts]

    a_lo, a_hi = parsed[anchor_idx][1]
    assert a_lo is not None and a_hi is not None
    c: list[Fraction] = []
    for idx, (_, iv) in enumerate(parsed):
        if idx == anchor_idx:
            c.append(Fraction(1))
        elif iv is None:
            c.append(Fraction(0))
        else:
            lo, hi = iv
            if sign == -1:  # before
                if hi < a_lo:
                    c.append(Fraction(TEMPORAL_DECAY_MONTHS, TEMPORAL_DECAY_MONTHS + (a_lo - hi)))
                elif lo > a_hi:
                    c.append(Fraction(-TEMPORAL_DECAY_MONTHS, TEMPORAL_DECAY_MONTHS + (lo - a_hi)))
                else:
                    c.append(Fraction(0))
            else:  # after
                if lo > a_hi:
                    c.append(Fraction(TEMPORAL_DECAY_MONTHS, TEMPORAL_DECAY_MONTHS + (lo - a_hi)))
                elif hi < a_lo:
                    c.append(Fraction(-TEMPORAL_DECAY_MONTHS, TEMPORAL_DECAY_MONTHS + (a_lo - hi)))
                else:
                    c.append(Fraction(0))
    return b, c


def _score_musique_texts(
    question: str,
    steps: Sequence[str],
    title_body_pairs: Sequence[tuple[str, str]],
) -> tuple[list[Fraction], list[Fraction]]:
    """Shared gold-free MuSiQue exact-rational scorer for whole passages or title-attached sentences."""
    q_full = re.sub(r"#\d+", " ", " ".join([question, *steps]))
    q_terms = tokenize_content(q_full)
    doc_terms = [tokenize_content((title + " ") * 2 + body) for title, body in title_body_pairs]
    b = bm25_unit_rational(q_terms, doc_terms)

    q_years = set(YEAR_RE.findall(q_full))
    q_nums = set(NUM_RE.findall(q_full))
    q_words_cf = set(WORD_RE.findall(q_full.casefold()))
    q_quals = (q_words_cf & QUALIFIER_LEXICON) | q_nums

    step_cond_sets: list[set[str]] = []
    for st in steps:
        st_clean = re.sub(r"#\d+", " ", st)
        raw_toks = WORD_RE.findall(st_clean)
        cond_toks: set[str] = set()
        for idx, tok in enumerate(raw_toks):
            low = tok.casefold()
            if low in STOPWORDS or len(low) <= 1:
                continue
            if idx > 0 and tok[0].isupper() and low not in QUALIFIER_LEXICON:
                continue
            cond_toks.add(low)
        if not cond_toks:
            cond_toks = set(tokenize_content(st_clean))
        step_cond_sets.append(cond_toks)

    c: list[Fraction] = []
    for title, body in title_body_pairs:
        dtext = title + " " + body
        dset = set(WORD_RE.findall(dtext.casefold()))
        d_years = set(YEAR_RE.findall(dtext))
        d_nums = set(NUM_RE.findall(dtext))
        d_all = dset | d_nums

        qual_score = Fraction(len(q_quals & d_all), len(q_quals)) if q_quals else Fraction(0)
        if q_years and d_years and not (q_years & d_years):
            qual_score -= Fraction(1, 2)

        step_scores = [
            Fraction(len(sc & dset), len(sc)) if sc else Fraction(0) for sc in step_cond_sets
        ]
        step_cond = max(step_scores) if step_scores else Fraction(0)
        c.append(Fraction(1, 2) * qual_score + Fraction(1, 2) * step_cond)

    return b, c


def score_musique_blind(
    inp: MusiqueBlindInput,
) -> tuple[list[Fraction], list[Fraction]]:
    """Compute exact-rational gold-free (b_d, c_d) for one MuSiQue whole-passage context."""
    return _score_musique_texts(inp.question, inp.steps, [(t, body) for _, t, body in inp.docs])


def score_musique_sentences_blind(
    inp: MusiqueSentenceBlindInput,
) -> tuple[list[Fraction], list[Fraction]]:
    """Compute exact-rational gold-free (b_d, c_d) for one MuSiQue title-attached sentence context."""
    return _score_musique_texts(inp.question, inp.steps, [(t, s) for _, _, t, s in inp.units])
