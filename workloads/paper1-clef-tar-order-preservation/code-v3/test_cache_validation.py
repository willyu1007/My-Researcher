#!/usr/bin/env python3
"""Unit tests for unified embedding cache validation (P1-3) and exact deterministic top-k tie-breaking (S4).

Verifies:
  1. Consistent SHA-256 hex normalization across 'sha256:<hex>' and bare '<hex>' forms.
  2. Hard rejection of a SINGLE stale cache file with mismatched corpus hash.
  3. Exact selection when stale and fresh caches coexist in the same directory.
  4. Hard rejection of shuffled PMID ordering inside cached .npz files.
  5. Hard rejection of mismatched embedded corpus_sha256, model_name, or missing query keys.
  6. Deterministic exact_topk_ids tie-breaking on equal scores and boundary ties.
"""

from __future__ import annotations

import importlib.util
import tempfile
from pathlib import Path

import numpy as np


def load_v4_module() -> object:
    v4_path = Path(__file__).resolve().parent / "run_paper1_v4_supplement.py"
    spec = importlib.util.spec_from_file_location("run_paper1_v4_supplement", v4_path)
    mod = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(mod)
    return mod


def make_dummy_cache(
    path: Path,
    n_docs: int = 4,
    dim: int = 8,
    pmids: list[str] | None = None,
    q_keys: list[str] | None = None,
    corpus_sha256: str | None = None,
    model_name: str | None = None,
) -> None:
    kwargs = {
        "doc_emb": np.eye(n_docs, dim, dtype=np.float32),
        "q_keys": np.array(q_keys if q_keys is not None else ["title:T1", "single:T1"]),
        "q_mat": np.ones((len(q_keys) if q_keys is not None else 2, dim), dtype=np.float32),
    }
    if pmids is not None:
        kwargs["pmids"] = np.array(pmids)
    if corpus_sha256 is not None:
        kwargs["corpus_sha256"] = np.array(corpus_sha256)
    if model_name is not None:
        kwargs["model_name"] = np.array(model_name)
    np.savez(path, **kwargs)


def run_all_tests() -> None:
    mod = load_v4_module()
    docs = [{"pmid": str(100 + i)} for i in range(4)]
    good_hex = "622a86f4c99384b02da73a67f62175da075a4919ecac438a99f6d561fd519677"
    bad_hex = "deadbeefcafebabe000000000000000000000000000000000000000000000000"

    # Test 1: Hash normalization with and without 'sha256:' prefix
    assert mod.normalize_sha256_hex(f"sha256:{good_hex}") == good_hex
    assert mod.normalize_sha256_hex(good_hex.upper()) == good_hex

    # Test 2: Valid match with 'sha256:' prefix AND coexistence with stale file
    with tempfile.TemporaryDirectory() as tmp:
        cdir = Path(tmp)
        make_dummy_cache(
            cdir / f"BAAI__bge-large-en-v1.5_{bad_hex[:16]}_1111111111111111.npz",
            pmids=[d["pmid"] for d in docs],
            corpus_sha256=bad_hex,
            model_name="BAAI/bge-large-en-v1.5",
        )
        make_dummy_cache(
            cdir / f"BAAI__bge-large-en-v1.5_{good_hex[:16]}_a58910d48967cc97.npz",
            pmids=[d["pmid"] for d in docs],
            corpus_sha256=good_hex,
            model_name="BAAI/bge-large-en-v1.5",
        )
        loaded = mod.load_cached_v3_embeddings(
            docs,
            cache_dir=cdir,
            expected_corpus_sha256=f"sha256:{good_hex}",
            expected_q_keys={"title:T1", "single:T1"},
        )
        assert "primary_bge_large" in loaded
        assert loaded["primary_bge_large"][0].shape == (4, 8)

    # Test 3: Single stale cache file MUST raise RuntimeError (no silent fallback!)
    with tempfile.TemporaryDirectory() as tmp:
        cdir = Path(tmp)
        make_dummy_cache(
            cdir / f"BAAI__bge-large-en-v1.5_{bad_hex[:16]}_1111111111111111.npz",
            pmids=[d["pmid"] for d in docs],
        )
        try:
            mod.load_cached_v3_embeddings(docs, cache_dir=cdir, expected_corpus_sha256=f"sha256:{good_hex}")
            raise AssertionError("Expected RuntimeError on single stale cache file!")
        except RuntimeError as e:
            assert "Stale/mismatched cache" in str(e)

    # Test 4: Shuffled PMID ordering MUST raise RuntimeError
    with tempfile.TemporaryDirectory() as tmp:
        cdir = Path(tmp)
        make_dummy_cache(
            cdir / f"BAAI__bge-large-en-v1.5_{good_hex[:16]}_a58910d48967cc97.npz",
            pmids=["101", "100", "102", "103"],
            corpus_sha256=good_hex,
            model_name="BAAI/bge-large-en-v1.5",
        )
        try:
            mod.load_cached_v3_embeddings(docs, cache_dir=cdir, expected_corpus_sha256=good_hex)
            raise AssertionError("Expected RuntimeError on shuffled PMIDs!")
        except RuntimeError as e:
            assert "PMID ordering mismatch" in str(e)

    # Test 5: Wrong embedded corpus_sha256 or model_name MUST raise RuntimeError
    with tempfile.TemporaryDirectory() as tmp:
        cdir = Path(tmp)
        make_dummy_cache(
            cdir / f"BAAI__bge-large-en-v1.5_{good_hex[:16]}_a58910d48967cc97.npz",
            pmids=[d["pmid"] for d in docs],
            corpus_sha256=bad_hex,
            model_name="BAAI/bge-large-en-v1.5",
        )
        try:
            mod.load_cached_v3_embeddings(docs, cache_dir=cdir, expected_corpus_sha256=good_hex)
            raise AssertionError("Expected RuntimeError on embedded corpus_sha256 mismatch!")
        except RuntimeError as e:
            assert "Embedded corpus_sha256 mismatch" in str(e)

    with tempfile.TemporaryDirectory() as tmp:
        cdir = Path(tmp)
        make_dummy_cache(
            cdir / f"BAAI__bge-large-en-v1.5_{good_hex[:16]}_a58910d48967cc97.npz",
            pmids=[d["pmid"] for d in docs],
            corpus_sha256=good_hex,
            model_name="BAAI/bge-base-en-v1.5",
        )
        try:
            mod.load_cached_v3_embeddings(docs, cache_dir=cdir, expected_corpus_sha256=good_hex)
            raise AssertionError("Expected RuntimeError on embedded model_name mismatch!")
        except RuntimeError as e:
            assert "Embedded model_name mismatch" in str(e)

    # Test 6: Missing expected query keys MUST raise RuntimeError
    with tempfile.TemporaryDirectory() as tmp:
        cdir = Path(tmp)
        make_dummy_cache(
            cdir / f"BAAI__bge-large-en-v1.5_{good_hex[:16]}_a58910d48967cc97.npz",
            pmids=[d["pmid"] for d in docs],
            q_keys=["title:T1"],
            corpus_sha256=good_hex,
            model_name="BAAI/bge-large-en-v1.5",
        )
        try:
            mod.load_cached_v3_embeddings(
                docs,
                cache_dir=cdir,
                expected_corpus_sha256=good_hex,
                expected_q_keys={"title:T1", "single:T1"},
            )
            raise AssertionError("Expected RuntimeError on missing query keys!")
        except RuntimeError as e:
            assert "query keys missing" in str(e)

    # Test 7: Deterministic tie-breaking (full tie & boundary tie)
    got_full = mod.exact_topk_ids(np.ones(12, dtype=np.float32), np.arange(12, dtype=np.int32), 10)
    assert got_full == list(range(10)), f"Full tie failed: {got_full}"
    sc = np.array([0.9, 0.5, 0.8, 0.5, 0.5, 0.7, 0.5, 0.5, 0.5, 0.5, 0.5, 0.1], dtype=np.float32)
    got_bdy = mod.exact_topk_ids(sc, np.arange(12, dtype=np.int32), 5)
    assert got_bdy == [0, 2, 5, 1, 3], f"Boundary tie failed: {got_bdy}"

    print("[PASS] All 7 cache-validation (P1-3) and deterministic tie-breaking (S4) unit tests PASSED!")


if __name__ == "__main__":
    run_all_tests()
