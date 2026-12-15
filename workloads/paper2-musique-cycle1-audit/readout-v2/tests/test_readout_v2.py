"""Unit tests for readout-v2 common, dataset_builder, scorer, and colab_readout_runner."""
from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import common  # noqa: E402
import dataset_builder as db  # noqa: E402
import scorer  # noqa: E402
import theory_cert  # noqa: E402


class TestCommonAndFingerprints(unittest.TestCase):
    def test_permutation_invariant_table_hash(self) -> None:
        h1 = ["Country", "Gold", "Silver"]
        r1 = [["USA", "10", "5"], ["CAN", "7", "8"]]
        # Permute columns AND permute rows
        h2 = ["Silver", "Country", "Gold"]
        r2 = [["8", "CAN", "7"], ["5", "USA", "10"]]
        self.assertNotEqual(common.table_ordered_identity(h1, r1), common.table_ordered_identity(h2, r2))
        self.assertEqual(
            common.table_permutation_invariant_identity(h1, r1),
            common.table_permutation_invariant_identity(h2, r2),
        )
        # Duplicate headers return None
        self.assertIsNone(common.table_permutation_invariant_identity(["A", "A"], [["1", "2"]]))

    def test_place_suffix_and_token_subsequence(self) -> None:
        self.assertEqual(common.strip_place_suffix("Autauga County"), "autauga")
        self.assertEqual(common.strip_place_suffix("Rivergate town"), "rivergate")
        self.assertTrue(common.token_subsequence_overlap(("new", "york"), ("west", "new", "york")))
        self.assertFalse(common.token_subsequence_overlap(("oak", "ridge"), ("maple", "ridge")))

    def test_wording_delexicalization_catches_near_duplicates(self) -> None:
        hist = [
            common.delexicalize_places_text(
                "Hey, can you send me the 2019 population estimate for Rivergate town? I've got the 2016 cell for Oakbrook city covered.",
                ("Rivergate town", "Oakbrook city"),
                ("2016", "2019"),
            )
        ]
        # Same template with new county names & years MUST be caught
        dup = common.delexicalize_places_text(
            "Hey, can you send me the 2022 population estimate for Autauga County? I've got the 2020 cell for Bibb County covered.",
            ("Autauga County", "Bibb County"),
            ("2020", "2022"),
        )
        self.assertFalse(common.check_wording_novelty(dup, hist)["ok"])
        # Genuinely novel phrasing passes
        fresh = common.delexicalize_places_text(
            "Archive lookup request: report 2022 resident totals solely for Autauga County; exclude Bibb County and 2020 figures.",
            ("Autauga County", "Bibb County"),
            ("2020", "2022"),
        )
        self.assertTrue(common.check_wording_novelty(fresh, hist)["ok"])


class TestDatasetBuilderAndScorer(unittest.TestCase):
    def test_fictional_bundle_invariants_and_scoring(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            out_dir = Path(td)
            meta = db.build_fictional_calibration_bundle(out_dir, n_per_source=6)
            # 6 places*(8+4)=72, 6 one*(4+2)=36, 6 two*(4+2)=36 -> 144 views * 3 arms = 432 calls
            self.assertEqual(meta["views"], 144)
            self.assertEqual(meta["calls"], 432)

            colab_rows = [json.loads(l) for l in (out_dir / "colab_requests.jsonl").read_text().splitlines() if l.strip()]
            man_rows = [json.loads(l) for l in (out_dir / "private_manifest.jsonl").read_text().splitlines() if l.strip()]
            self.assertEqual(len(colab_rows), 432)
            self.assertEqual(len(man_rows), 432)

            # Verify zero gold keys leaked into colab_requests.jsonl
            for cr in colab_rows:
                self.assertEqual(set(cr.keys()), {"call_id", "arm", "messages"})

            # Verify byte-identical Arm 2 vs Arm 3 prompts on every single view
            by_view = {}
            for mr in man_rows:
                by_view.setdefault(mr["view_id"], {})[mr["arm"]] = mr["messages_sha256"]
            for vid, arms in by_view.items():
                self.assertEqual(arms["free_2_ref"], arms["constrained_2_ref"], f"Mismatch on {vid}")

            # Build perfect oracle predictions & verify 100% score + 100% invariance
            preds = []
            for mr in man_rows:
                if mr["view_kind"] == "missing_link":
                    if mr["arm"] == "constrained_2_ref":
                        preds.append({"call_id": mr["call_id"], "choice": None, "raw_text": "null", "technical_failure": False})
                    else:
                        preds.append({"call_id": mr["call_id"], "raw_text": "null", "technical_failure": False})
                else:
                    r1, r2 = mr["gold_refs"]
                    if mr["arm"] == "free_3_field":
                        preds.append({"call_id": mr["call_id"], "raw_text": json.dumps([r1, r2, mr["gold_value"]], separators=(",", ":")), "technical_failure": False})
                    elif mr["arm"] == "free_2_ref":
                        preds.append({"call_id": mr["call_id"], "raw_text": json.dumps([r1, r2], separators=(",", ":")), "technical_failure": False})
                    else:
                        preds.append({"call_id": mr["call_id"], "choice": [r1, r2], "raw_text": json.dumps([r1, r2], separators=(",", ":")), "technical_failure": False})

            report = scorer.score_run(man_rows, preds)
            self.assertEqual(report["canonical_greedy_invariance"]["mismatch_count"], 0)
            self.assertEqual(report["canonical_greedy_invariance"]["eligible_canonical_free2"], 144)
            for grp_name, stats in report["groups"].items():
                self.assertEqual(stats["exact_rate"], 1.0, f"Oracle failed on {grp_name}")

    def test_invariance_catches_divergence_and_missing_link_classifies_hallucination(self) -> None:
        meta_ml = {
            "call_id": "c1",
            "view_id": "v1",
            "family_id": "f1",
            "source": "places",
            "base_id": "b1",
            "view_kind": "missing_link",
            "arm": "free_2_ref",
            "records": {"r1": {"key": "LIM", "year": "2020", "population": "100"}, "r2": {"key": "LIM", "year": "2022", "population": "200"}},
            "gold_refs": None,
            "gold_value": "100",
        }
        # Referencing deleted bridge r3 -> hallucinated_deleted_id
        s1 = scorer.score_single_call(meta_ml, {"raw_text": '["r3","r1"]', "technical_failure": False})
        self.assertEqual(s1["outcome"], "hallucinated_deleted_id")
        # Referencing surviving leaves r1,r2 -> ungrounded_guess
        s2 = scorer.score_single_call(meta_ml, {"raw_text": '["r1","r2"]', "technical_failure": False})
        self.assertEqual(s2["outcome"], "ungrounded_guess")
        # Explicit null -> correct_abstain
        s3 = scorer.score_single_call(meta_ml, {"raw_text": "null", "technical_failure": False})
        self.assertEqual(s3["outcome"], "correct_abstain")
        self.assertEqual(s3["exact"], 1)


class TestExactRationalTheoryCertificates(unittest.TestCase):
    def test_sharp_5doc_obstruction_and_nonconvexity(self) -> None:
        sharp = theory_cert.verify_5doc_sharpness_witness()
        self.assertTrue(sharp["sharp_5doc_verified"])
        self.assertEqual(sharp["full_instance"]["obstruction_doc_count"], 5)
        self.assertTrue(all(sharp["all_five_4doc_subinstances_feasible"].values()))

        nc = theory_cert.verify_existential_nonconvexity_counterexample()
        self.assertTrue(nc["nonconvex_existential_verified"])


if __name__ == "__main__":
    unittest.main()
