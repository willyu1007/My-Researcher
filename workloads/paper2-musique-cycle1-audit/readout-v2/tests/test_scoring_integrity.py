"""Integrity checks using a fictional missing-link view and no model."""
from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scorer import score_map_eos_diagnostics, score_run, score_single_call


class TestScoringIntegrity(unittest.TestCase):
    def setUp(self) -> None:
        view = {
            "source": "places",
            "view_kind": "missing_link",
            "view_id": "v",
            "base_id": "b",
            "family_id": "f",
            "records": {
                f"r{i}": {"key": key, "year": year, "population": str(i * 100)}
                for i, (key, year) in enumerate(
                    (("K", "2020"), ("K", "2022"), ("L", "2020"), ("L", "2022")), 1
                )
            },
        }
        self.free = dict(view, call_id="free", arm="free_2_ref")
        self.constrained = dict(view, call_id="con", arm="constrained_2_ref")
        self.manifest = [self.free, self.constrained]
        self.null = {"call_id": "free", "raw_text": "null"}
        self.empty = {"call_id": "con", "arm": "constrained_2_ref"}

    def test_only_explicit_null_is_an_abstention(self) -> None:
        for pred, outcome in (
            (None, "absent"),
            (self.empty, "missing"),
            (dict(self.empty, choice=[]), "bad_shape"),
            (dict(self.empty, choice=None, technical_failure=True), "technical_failure"),
            (dict(self.empty, choice=None), "correct_abstain"),
        ):
            with self.subTest(outcome=outcome):
                score = score_single_call(self.constrained, pred)
                self.assertEqual(score["outcome"], outcome)
                self.assertEqual(score["exact"], int(outcome == "correct_abstain"))
                self.assertEqual(score["abstain"], score["exact"])

    def test_missing_map_choice_cannot_claim_a_correct_null(self) -> None:
        greedy = dict(self.empty, choice=None)
        for pred in (greedy, dict(self.empty, map_eos_choice=None)):
            self.assertEqual(score_map_eos_diagnostics(self.manifest, [pred])["total_constrained_scored"], 0)
        both = dict(greedy, map_eos_choice=None)
        result = score_map_eos_diagnostics(self.manifest, [both])
        self.assertEqual(result["by_group"]["places:missing_link"]["map_eos_exact"], 1)

    def test_reject_ambiguous_call_identity(self) -> None:
        for manifest, predictions in (
            (self.manifest + [self.free], []),
            (self.manifest, [self.null, self.null]),
            (self.manifest, [{"call_id": "other"}]),
            (self.manifest, [dict(self.null, arm="constrained_2_ref")]),
            (self.manifest + [dict(self.free, call_id="shadow")], []),
        ):
            with self.subTest(manifest_size=len(manifest), predictions=predictions):
                with self.assertRaises(ValueError):
                    score_run(manifest, predictions)

    def test_absent_calls_remain_in_the_denominator(self) -> None:
        report = score_run(self.manifest, [self.null])
        self.assertEqual(report["total_calls_planned"], 2)
        self.assertEqual(report["total_calls_returned"], 1)
        self.assertEqual(sum(g["cases"] for g in report["groups"].values()), 2)
        self.assertEqual(report["groups"]["places:missing_link:constrained_2_ref"]["outcomes"], {"absent": 1})

    def test_no_eligible_comparisons_have_no_rate(self) -> None:
        correct = dict(self.empty, choice=None)
        for predictions in (
            [], [self.null, self.empty], [dict(self.null, technical_failure=True), correct],
            [self.null, dict(correct, technical_failure=True)],
        ):
            with self.subTest(predictions=predictions):
                audit = score_run(self.manifest, predictions)["canonical_greedy_invariance"]
                self.assertEqual(audit["eligible_canonical_free2"], 0)
                self.assertIsNone(audit["invariance_rate"])

    def test_offline_cli_requires_an_observed_match_for_p1(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            manifest, result, output = (root / name for name in ("manifest.jsonl", "result.json", "out.json"))
            manifest.write_text("".join(json.dumps(row) + "\n" for row in self.manifest), encoding="utf-8")
            for predictions, passed in (
                ([], False),
                ([self.null, self.empty], False),
                ([self.null, dict(self.empty, choice=["r1", "r2"])], False),
                ([self.null, dict(self.empty, choice=None)], True),
            ):
                result.write_text(json.dumps({"predictions": predictions}), encoding="utf-8")
                proc = subprocess.run(
                    [sys.executable, "-B", "-S", str(ROOT / "evaluate_run.py"),
                     "--manifest", str(manifest), "--result", str(result), "--out", str(output)],
                    cwd=root, capture_output=True, text=True, timeout=15,
                )
                self.assertEqual(proc.returncode, 0, proc.stderr)
                report = json.loads(output.read_text(encoding="utf-8"))
                self.assertIs(report["gates"]["gate_P1_invariance_100"], passed)
                self.assertFalse(report["root_mass_diagnostics"]["available"])
