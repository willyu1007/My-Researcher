#!/usr/bin/env python3
"""Unit tests for Paper 2 Anchor-A Stage 2 clause parser, bundle builder, and verifier runner."""
from __future__ import annotations

import importlib.util
import sys
import tempfile
import unittest
from pathlib import Path

PKG_DIR = Path(__file__).resolve().parent
if str(PKG_DIR) not in sys.path:
    sys.path.insert(0, str(PKG_DIR))

import clause_parser
import colab_verifier_runner
import evaluate_s2
import numpy as np


class TestAnchorAS2(unittest.TestCase):
    def test_no_personal_paths_or_2022_file_refs(self) -> None:
        needle = "/" + "Users" + "/"
        for p in sorted(PKG_DIR.glob("*.py")):
            if p.name == "test_s2.py":
                continue
            txt = p.read_text(encoding="utf-8")
            self.assertNotIn(needle, txt, f"Found personal path in {p.name}")
            self.assertNotIn("topics2022", txt, f"Found topics2022 ref in {p.name}")
            self.assertNotIn("qrels2022", txt, f"Found qrels2022 ref in {p.name}")

    def test_clause_parser_sections_and_spans(self) -> None:
        elig = (
            "Sex: Female | Minimum Age: 18 Years | Maximum Age: 49 Years | Healthy Volunteers: No\n"
            "Eligibility Criteria:\n"
            "Inclusion Criteria:\n\n"
            "Patients must meet the following criteria:\n\n"
            "- Diagnosed with stage II\n  breast cancer.\n\n"
            "- No prior chemotherapy.\n\n"
            "Exclusion Criteria:\n\n"
            "- History of diabetes.\n\n"
            "- Pregnant or nursing.\n"
        )
        clauses = clause_parser.parse_eligibility_clauses(elig)
        secs = [c.section for c in clauses]
        self.assertEqual(secs[:3], ["META", "META", "META"])
        inc = [c for c in clauses if c.section == "INC"]
        exc = [c for c in clauses if c.section == "EXC"]
        self.assertEqual(len(inc), 2)
        self.assertEqual(len(exc), 2)
        self.assertIn("stage II breast cancer", inc[0].text)
        self.assertIn("diabetes", exc[0].text)
        for c in inc + exc:
            self.assertIsNotNone(c.char_start)
            self.assertIsNotNone(c.char_end)
            assert c.char_start is not None and c.char_end is not None
            raw_span = elig[c.char_start : c.char_end]
            self.assertIn(c.text.split()[0], raw_span)

    def test_v2_parser_qualified_headers_and_noise_filter(self) -> None:
        elig = (
            "Sex: All | Minimum Age: N/A | Maximum Age: N/A | Healthy Volunteers: No\n"
            "Eligibility Criteria:\n"
            "- INCLUSION CRITERIA: PATIENT\n"
            "- Clinical Criteria\n"
            "- Confirmed diagnosis of BPH.\n"
            "Exclusion Criteria:\n"
            "- Prior prostate surgery.\n"
            "[Inclusion Criteria for Randomization]\n"
            "- IPSS >= 13 at baseline.\n"
            "- Note: * randomization means enrollment.\n"
            "- Other protocol-defined inclusion/exclusion criteria may apply.\n"
        )
        cls = clause_parser.parse_eligibility_clauses(elig, v2_clean=True, topic_conditions="Benign Prostatic Hyperplasia")
        by_txt = {c.text: c.section for c in cls}
        self.assertEqual(cls[0].section, "TOPIC")
        self.assertEqual(by_txt.get("Confirmed diagnosis of BPH."), "INC")
        self.assertEqual(by_txt.get("Prior prostate surgery."), "EXC")
        self.assertEqual(by_txt.get("IPSS >= 13 at baseline."), "INC")
        self.assertFalse(any("Clinical Criteria" in t for t in by_txt))
        self.assertFalse(any("Note:" in t for t in by_txt))
        self.assertFalse(any("protocol-defined" in t for t in by_txt))

    def test_demographic_extraction_and_violation(self) -> None:
        demo = clause_parser.extract_patient_demographics("45-year-old man presenting with chest pain")
        self.assertEqual(demo["age_yr"], 45.0)
        self.assertEqual(demo["sex"], "Male")
        meta = clause_parser.parse_trial_meta(
            "Sex: Female | Minimum Age: 18 Years | Maximum Age: 40 Years | Healthy Volunteers: No"
        )
        v = clause_parser.check_demographic_violation(demo, meta)
        self.assertTrue(v["violated"])
        self.assertEqual(len(v["reasons"]), 2)

        meta_ok = clause_parser.parse_trial_meta(
            "Sex: All | Minimum Age: 18 Years | Maximum Age: 65 Years | Healthy Volunteers: No"
        )
        self.assertFalse(clause_parser.check_demographic_violation(demo, meta_ok)["violated"])

    def test_bucket_packing_with_prefix_len(self) -> None:
        lens = [20, 40, 30, 50, 25, 35]
        batches = colab_verifier_runner.build_length_buckets(lens, max_tokens=500, max_bs=4, prefix_len=100)
        self.assertEqual(sorted(i for b in batches for i in b), list(range(6)))
        for b in batches:
            self.assertLessEqual(len(b), 4)
            if len(b) > 1:
                self.assertLessEqual((100 + max(lens[i] for i in b)) * len(b), 500)

    @unittest.skipUnless(importlib.util.find_spec("torch") is not None, "torch not installed")
    def test_runner_shared_kv_smoke_parity(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            colab_verifier_runner.run_local_smoke_test(Path(td))
            self.assertTrue((Path(td) / "smoke_s2_ok.json").is_file())

    def test_deterministic_exc_flip_and_asymmetric_conjunction(self) -> None:
        # Clause 0 (INC): p_A=0.9 (True -> pass), p_B=0.05 (fail), p_C=0.05 (unk)
        # Clause 1 (EXC): p_A=0.8 (True -> FAIL after flip!), p_B=0.1 (pass), p_C=0.1 (unk)
        # Clause 2 (EXC): p_A=0.05, p_B=0.05, p_C=0.9 (unk -> unpenalized when beta_exc=0)
        probs = np.array([[0.9, 0.05, 0.05], [0.8, 0.1, 0.1], [0.05, 0.05, 0.9]], dtype=np.float64)
        secs = ["INC", "EXC", "EXC"]
        pp, pf, pu = evaluate_s2.orient_clause_probs(probs, secs, flip_exc=True)
        self.assertAlmostEqual(pf[0], 0.05)
        self.assertAlmostEqual(pf[1], 0.80)
        self.assertAlmostEqual(pp[1], 0.10)
        self.assertAlmostEqual(pu[2], 0.90)

        # Without flip, EXC violation disappears (0.1 instead of 0.8)
        _, pf_nf, _ = evaluate_s2.orient_clause_probs(probs, secs, flip_exc=False)
        self.assertAlmostEqual(pf_nf[1], 0.10)
        self.assertLess(evaluate_s2.log_conjunction(pf), evaluate_s2.log_conjunction(pf_nf))

        # Asymmetric penalty penalizes INC unk (0.05) but NOT EXC unk (0.90)
        s_base = evaluate_s2.log_conjunction(pf)
        s_asym = evaluate_s2.log_conjunction(pf, pu, secs, beta_inc=0.5, beta_exc=0.0)
        s_sym = evaluate_s2.log_conjunction(pf, pu, secs, beta_inc=0.5, beta_exc=0.5)
        self.assertLess(s_asym, s_base)
        self.assertLess(s_sym, s_asym)


if __name__ == "__main__":
    unittest.main()
