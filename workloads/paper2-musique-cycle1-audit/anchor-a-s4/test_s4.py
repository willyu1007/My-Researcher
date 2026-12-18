#!/usr/bin/env python3
"""Unit tests for Paper 2 Anchor-A Stage 4 (TREC-CT 2022 confirmatory) pipeline."""
from __future__ import annotations

import hashlib
import sys
import unittest
from pathlib import Path

PKG_DIR = Path(__file__).resolve().parent
if str(PKG_DIR) not in sys.path:
    sys.path.insert(0, str(PKG_DIR))

import build_s4a_bundle
import colab_embed_2022_runner


class TestAnchorAS4(unittest.TestCase):
    def test_no_personal_paths(self) -> None:
        needle = "/" + "Users" + "/"
        for p in sorted(PKG_DIR.glob("*.py")):
            if p.name == "test_s4.py":
                continue
            self.assertNotIn(needle, p.read_text(encoding="utf-8"), p.name)

    def test_frozen_stage12_hashes_untouched(self) -> None:
        root = PKG_DIR.parent
        expected = {
            "anchor-a-s1/colab_rerank_runner.py": "5e2f881b2fcc388ebb6b7aed719f649ece9714c32fb978495e056a8a1a028634",
            "anchor-a-s2/clause_parser.py": "598f8cfda445507e522705382f15fc7a3d6d96e40d211a637f535045a8813300",
            "anchor-a-s2/colab_verifier_runner.py": "e300ada1680d7f306995e40d9a6e406255e16c542e9ab62db57d4968103587cd",
            "anchor-a-s2/evaluate_s2.py": "6256a2ba301274ee7e132b13bb0e2041d9f99eee96255635f6c0de0100c70da2",
        }
        for rel, h in expected.items():
            actual = hashlib.sha256((root / rel).read_bytes()).hexdigest()
            self.assertEqual(actual, h, rel)

    def test_query_format_no_space_after_colon(self) -> None:
        out = colab_embed_2022_runner.format_query("Inst.", "45M patient")
        self.assertEqual(out, "Instruct: Inst.\nQuery:45M patient")

    def test_interleaved_sharding_partition_and_balance(self) -> None:
        dids = [f"NCT{i:04d}" for i in range(100)]
        lens = {d: (i * 37) % 1000 for i, d in enumerate(dids)}
        shards = [colab_embed_2022_runner.select_interleaved_shard(dids, lens, s, 3) for s in range(3)]
        union = [d for sh in shards for d in sh]
        self.assertEqual(sorted(union), sorted(dids))
        self.assertEqual(len(union), 100)
        totals = [sum(lens[d] for d in sh) for sh in shards]
        self.assertLess(max(totals) - min(totals), 1200)

    def test_last_token_pool_left_and_right_pad(self) -> None:
        try:
            import torch
        except ImportError:
            self.skipTest("torch not installed in this interpreter")
        h = torch.arange(2 * 4 * 3, dtype=torch.float32).reshape(2, 4, 3)
        # Left padding
        am_l = torch.tensor([[0, 0, 1, 1], [1, 1, 1, 1]])
        pl = colab_embed_2022_runner.last_token_pool(h, am_l)
        self.assertTrue(torch.equal(pl[0], h[0, 3]))
        self.assertTrue(torch.equal(pl[1], h[1, 3]))
        # Right padding
        am_r = torch.tensor([[1, 1, 0, 0], [1, 1, 1, 0]])
        pr = colab_embed_2022_runner.last_token_pool(h, am_r)
        self.assertTrue(torch.equal(pr[0], h[0, 1]))
        self.assertTrue(torch.equal(pr[1], h[1, 2]))


if __name__ == "__main__":
    unittest.main()
