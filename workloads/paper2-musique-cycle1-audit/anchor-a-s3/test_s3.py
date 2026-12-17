#!/usr/bin/env python3
"""Unit tests for Paper 2 Anchor-A Stage 3 (FollowIR) builder, runner parser, and p-MRR evaluator."""
from __future__ import annotations

import sys
import unittest
from fractions import Fraction
from pathlib import Path

PKG_DIR = Path(__file__).resolve().parent
if str(PKG_DIR) not in sys.path:
    sys.path.insert(0, str(PKG_DIR))

import build_s3_bundle
import colab_followir_runner
import evaluate_s3


class TestAnchorAS3(unittest.TestCase):
    def test_no_personal_paths(self) -> None:
        needle = "/" + "Users" + "/"
        for p in sorted(PKG_DIR.glob("*.py")):
            if p.name == "test_s3.py":
                continue
            self.assertNotIn(needle, p.read_text(encoding="utf-8"), p.name)

    def test_pmrr_sign_and_bounds(self) -> None:
        # Demoted from 1 -> 10: good (+0.9)
        self.assertEqual(evaluate_s3.pmrr_single_doc(1, 10), Fraction(9, 10))
        # Promoted from 10 -> 1: bad (-0.9)
        self.assertEqual(evaluate_s3.pmrr_single_doc(10, 1), Fraction(-9, 10))
        # Unchanged: 0
        self.assertEqual(evaluate_s3.pmrr_single_doc(5, 5), Fraction(0))

    def test_instruction_delta(self) -> None:
        d = build_s3_bundle.extract_instruction_delta(
            "Find articles about tooth implants.",
            "Find articles about tooth implants. Exclude hip implants.",
        )
        self.assertIn("Exclude hip implants.", d["added_text"])

    def test_parse_clause_json_and_fallback(self) -> None:
        raw = 'Here is the JSON:\n[{"section": "EXC", "statement": "The document mentions hip implants"}, {"section": "INC", "statement": "The document discusses tooth implants"}]'
        cls, fb = colab_followir_runner.parse_clause_json(raw, "fallback")
        self.assertFalse(fb)
        self.assertEqual(len(cls), 2)
        self.assertEqual(cls[0]["section"], "EXC")

        cls2, fb2 = colab_followir_runner.parse_clause_json("not json", "Exclude recall articles", default_exc_hint=True)
        self.assertTrue(fb2)
        self.assertEqual(cls2[0]["section"], "EXC")


if __name__ == "__main__":
    unittest.main()
