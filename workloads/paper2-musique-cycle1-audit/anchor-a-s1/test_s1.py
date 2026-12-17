#!/usr/bin/env python3
"""Unit tests for Paper 2 Anchor-A Stage 1 bundle builder, runner, and exact evaluator."""
from __future__ import annotations

import ast
import base64
import importlib.util
import io
import json
import sys
import tempfile
import unittest
from fractions import Fraction
from pathlib import Path

import numpy as np

PKG_DIR = Path(__file__).resolve().parent
if str(PKG_DIR) not in sys.path:
    sys.path.insert(0, str(PKG_DIR))

import build_bundle
import colab_rerank_runner
import evaluate_s1


class TestAnchorAS1(unittest.TestCase):
    def test_no_personal_paths_in_package(self) -> None:
        needle = "/" + "Users" + "/"
        for p in sorted(PKG_DIR.glob("*.py")):
            txt = p.read_text(encoding="utf-8")
            self.assertNotIn(needle, txt, f"Found personal path in {p.name}")

    def test_build_bundle_never_extracts_2022_files(self) -> None:
        tree = ast.parse((PKG_DIR / "build_bundle.py").read_text(encoding="utf-8"))
        # Strip module/function docstrings
        for node in ast.walk(tree):
            if isinstance(node, (ast.Module, ast.FunctionDef, ast.ClassDef)) and node.body:
                first = node.body[0]
                if isinstance(first, ast.Expr) and isinstance(first.value, ast.Constant) and isinstance(first.value.value, str):
                    node.body = node.body[1:]
        allowed_skip_nodes: set[int] = set()
        for node in ast.walk(tree):
            if isinstance(node, ast.If) and len(node.body) == 1 and isinstance(node.body[0], ast.Continue):
                for sub in ast.walk(node.test):
                    if isinstance(sub, ast.Constant) and isinstance(sub.value, str):
                        allowed_skip_nodes.add(id(sub))
        for node in ast.walk(tree):
            if isinstance(node, ast.Constant) and isinstance(node.value, str):
                if "topics2022" in node.value or "qrels2022" in node.value:
                    self.assertIn(id(node), allowed_skip_nodes, f"Unexpected 2022 reference: {node.value!r}")
        for name in ("colab_rerank_runner.py", "evaluate_s1.py"):
            txt = (PKG_DIR / name).read_text(encoding="utf-8")
            self.assertNotIn("topics2022", txt)
            self.assertNotIn("qrels2022", txt)

    def test_exact_tie_aware_auroc(self) -> None:
        # 2 pos, 2 neg, 1 exact tie -> (1*2 + 0*2 + 1) / (2*4) = 3/4? Wait: pos=[2,1], neg=[1,0]
        # pairs: (2,1) win, (2,0) win, (1,1) tie(0.5), (1,0) win -> 3.5 / 4 = 7/8
        au, tr = evaluate_s1.exact_tie_aware_auroc(
            [Fraction(2), Fraction(1), Fraction(1), Fraction(0)],
            [True, True, False, False],
        )
        self.assertEqual(au, Fraction(7, 8))
        self.assertEqual(tr, Fraction(1, 4))

        # All tied -> 1/2
        au2, tr2 = evaluate_s1.exact_tie_aware_auroc(
            [Fraction(5), Fraction(5), Fraction(5)],
            [True, False, False],
        )
        self.assertEqual(au2, Fraction(1, 2))
        self.assertEqual(tr2, Fraction(1))

    def test_length_bucketing_covers_all_indices_and_bounds_tokens(self) -> None:
        lens = [10, 50, 30, 80, 20, 45, 15, 70]
        batches = colab_rerank_runner.build_length_buckets(lens, max_tokens_per_batch=100, max_batch_size=3)
        flat = [i for b in batches for i in b]
        self.assertEqual(sorted(flat), list(range(len(lens))))
        for b in batches:
            self.assertLessEqual(len(b), 3)
            if len(b) > 1:
                self.assertLessEqual(max(lens[i] for i in b) * len(b), 100)

    @unittest.skipUnless(importlib.util.find_spec("torch") is not None, "torch not installed in this interpreter")
    def test_runner_smoke_test_and_backbone_model_branch(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            out = Path(td)
            colab_rerank_runner.run_local_smoke_test(out)
            self.assertTrue((out / "smoke_ok.json").is_file())

    def test_synthetic_evaluator_end_to_end(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            rows = []
            pair_idx = 0
            for qid in (1, 2):
                for r in range(1, 11):
                    g = 2 if r in (2, 4, 6, 8, 10) else (1 if r in (1, 3, 5) else 0)
                    rows.append({
                        "pair_idx": pair_idx,
                        "qid": qid,
                        "nct_id": f"NCT{qid}_{r}",
                        "coarse_rank": r,
                        "pool_index": pair_idx,
                        "grade": g,
                        "c_f32": float(10 - r),
                        "m_f32": float(10 - r),
                        "m_ablation_f32": float(10 - r),
                    })
                    pair_idx += 1
            n = len(rows)
            pm = {
                "source_frozen_input_sha256": "a" * 64,
                "source_scores_2021_sha256": "b" * 64,
                "bundle_sha256": "c" * 64,
                "blind_input_sha256": "d" * 64,
                "top_m": 10,
                "n_pairs": n,
                "n_unique_docs": n,
                "grade_counts": {"0": 4, "1": 6, "2": 10},
                "rows": rows,
            }
            pm_path = root / "pm.json"
            pm_path.write_text(json.dumps(pm), encoding="utf-8")

            # Perfect cross-encoder score: +10 for g2, -10 for g1/g0
            perf = np.array([10.0 if r["grade"] == 2 else -10.0 for r in rows], dtype=np.float32)
            buf = io.BytesIO()
            np.savez_compressed(
                buf,
                pair_idx=np.arange(n, dtype=np.int32),
                qwen3_full_logit_diff=perf,
                qwen3_full_p_yes=1.0 / (1.0 + np.exp(-perf)),
                qwen3_ablation_logit_diff=np.zeros(n, dtype=np.float32),
                qwen3_ablation_p_yes=np.full(n, 0.5, dtype=np.float32),
                bge_full_logit=perf,
            )
            npz_b = buf.getvalue()
            res = {
                "input_bundle_sha256": "c" * 64,
                "blind_input_sha256": "d" * 64,
                "model_revisions": {"m1": "1" * 40, "m2": "2" * 40},
                "hardware_provenance": {"device": "cpu"},
                "runs": {},
                "total_wall_sec": 1.0,
                "scores_npz_sha256": evaluate_s1.sha256_bytes(npz_b),
                "scores_npz_b64": base64.b64encode(npz_b).decode("ascii"),
            }
            res_path = root / "res.json"
            res_path.write_text(json.dumps(res), encoding="utf-8")
            out_path = root / "eval.json"
            rep = evaluate_s1.evaluate_stage1(pm_path, res_path, None, out_path)
            self.assertEqual(rep["per_system"]["qwen3_rerank_4b_full"]["auroc_g2_vs_g1"]["mean"], 1.0)
            self.assertEqual(rep["per_system"]["qwen3_rerank_4b_full"]["leak_g1_at10"]["mean"], 0.3)
            self.assertTrue(rep["coupled_two_budget_certificates"]["qwen3_rerank_4b_full"]["all_obstructions_le_5_verified"])


if __name__ == "__main__":
    unittest.main()
