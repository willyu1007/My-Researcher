"""Zero-leakage, exact-rational natural-list certificate audit for Paper 2 (P516 / T-160).

Strictly local-CPU, Python standard library + fractions.Fraction only.
Reuses readout-v2/theory_cert.py (solve_coupled_prefix_feasibility) without modifying it.
"""
from __future__ import annotations

from .clean_cover import (
    verify_exact_two_budget_clean_cover,
    verify_musique_clean_cover_suite,
    verify_span_clean_cover,
    verify_tempreason_clean_cover_suite,
)
from .loaders import (
    MusiqueBlindInput,
    MusiqueCase,
    MusiqueEvalSpec,
    TempReasonBlindInput,
    TempReasonEvalSpec,
    TempReasonQuery,
    load_musique_28,
    load_tempreason_118,
    split_sentences_deterministic,
)
from .scorers import (
    SCORER_SPECIFICATION,
    score_musique_blind,
    score_musique_sentences_blind,
    score_tempreason_blind,
)

__all__ = [
    "MusiqueBlindInput",
    "MusiqueCase",
    "MusiqueEvalSpec",
    "SCORER_SPECIFICATION",
    "TempReasonBlindInput",
    "TempReasonEvalSpec",
    "TempReasonQuery",
    "load_musique_28",
    "load_tempreason_118",
    "score_musique_blind",
    "score_musique_sentences_blind",
    "score_tempreason_blind",
    "split_sentences_deterministic",
    "verify_exact_two_budget_clean_cover",
    "verify_musique_clean_cover_suite",
    "verify_span_clean_cover",
    "verify_tempreason_clean_cover_suite",
]
