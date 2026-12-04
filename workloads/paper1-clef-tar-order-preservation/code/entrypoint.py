#!/usr/bin/env python3
"""Paper 1 Scientific Workload: CLEF 2017 TAR Full Eligible 24-Review Order-Preserving Fusion Benchmark.

Executed inside My-Researcher Experiment Foundation v2 (local_process_runner@v1).
- Zero commercial API calls, zero target generative LLM calls.
- Frozen local ONNX encoders: BAAI/bge-large-en-v1.5 (primary, 1024d) & BAAI/bge-base-en-v1.5 (control, 768d).
- Strict leave-one-review-out (LOO) training-folds-only standardization & Platt threshold mapping.
- Exact Eq. (1)-(2) error-box certificate validation (0 reverse violations).
- Co-resident Configuration B Oracle headroom H_B & Johnson J(3k,k) LP verification.
"""
from __future__ import annotations

import argparse
import fcntl
import hashlib
import json
import math
import os
import re
import resource
import sys
import tempfile
import time
from fractions import Fraction
from pathlib import Path

import numpy as np
from fastembed import TextEmbedding
from scipy.optimize import linprog
from scipy.stats import kendalltau, spearmanr
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score

BGE_QUERY_PREFIX = "Represent this sentence for searching relevant passages: "
PRIMARY_MODEL = "BAAI/bge-large-en-v1.5"
CONTROL_MODEL = "BAAI/bge-base-en-v1.5"
TOP_H = 10
DEFAULT_LAMBDA = 0.20

CELL_KEYS = (
    "single-vec-additive",
    "single-vec-hard-threshold",
    "follow-m-max-calibrated",
    "exact-filter-reference",
)


def _normalize_jcs(obj: object) -> object:
    """Normalize integral floats (e.g. 1.0 -> 1) to match JS JSON.stringify / RFC 8785 canonical JSON."""
    if isinstance(obj, bool) or obj is None or isinstance(obj, (int, str)):
        return obj
    if isinstance(obj, float):
        if math.isfinite(obj) and obj.is_integer():
            return int(obj)
        return obj
    if isinstance(obj, dict):
        return {k: _normalize_jcs(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_normalize_jcs(v) for v in obj]
    return obj


def canonical_json(obj: object) -> str:
    return json.dumps(_normalize_jcs(obj), sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def sha256_bytes(data: bytes) -> str:
    return "sha256:" + hashlib.sha256(data).hexdigest()


def get_fastembed_cache_dir() -> str:
    env_dir = os.environ.get("FASTEMBED_CACHE_PATH")
    if env_dir:
        return env_dir
    tmp = os.environ.get("TMPDIR", tempfile.gettempdir())
    return str(Path(tmp) / "fastembed_cache")


def load_or_compute_embeddings(
    model_name: str,
    corpus_hash: str,
    doc_texts: list[str],
    query_items: list[tuple[str, str]],
) -> tuple[np.ndarray, dict[str, np.ndarray], float]:
    """Deterministically encode documents & queries once and cache by (corpus_hash, model_name).

    Uses a cross-process flock lock so concurrent EF v2 cells never thrash CPU encoding the same
    corpus simultaneously, and length-sorted micro-batches (batch_size=16) to avoid 512-token
    padding waste while preserving exact original document ordering.
    """
    cache_root = Path(tempfile.gettempdir()) / "my_researcher_paper1_emb_cache"
    cache_root.mkdir(parents=True, exist_ok=True)
    safe_model = model_name.replace("/", "__")
    q_hash = hashlib.sha256(canonical_json(query_items).encode("utf-8")).hexdigest()[:16]
    cache_file = cache_root / f"{safe_model}_{corpus_hash[7:23]}_{q_hash}.npz"
    lock_file = cache_root / f"{safe_model}_{corpus_hash[7:23]}_{q_hash}.lock"

    def read_cached() -> tuple[np.ndarray, dict[str, np.ndarray], float]:
        t0 = time.perf_counter()
        loaded = np.load(cache_file, allow_pickle=False)
        doc_emb = loaded["doc_emb"].astype(np.float32)
        q_keys = loaded["q_keys"].tolist()
        q_mat = loaded["q_mat"].astype(np.float32)
        q_map = {str(k): q_mat[i] for i, k in enumerate(q_keys)}
        return doc_emb, q_map, time.perf_counter() - t0

    if cache_file.exists():
        return read_cached()

    with open(lock_file, "w", encoding="utf-8") as lock_fh:
        fcntl.flock(lock_fh.fileno(), fcntl.LOCK_EX)
        if cache_file.exists():
            return read_cached()

        t0 = time.perf_counter()
        threads = max(1, min(8, (os.cpu_count() or 8)))
        embedder = TextEmbedding(
            model_name=model_name,
            cache_dir=get_fastembed_cache_dir(),
            providers=["CPUExecutionProvider"],
            threads=threads,
        )

        # Length-sorted batching avoids padding short abstracts to 512 tokens; scatter restores exact order.
        order = sorted(range(len(doc_texts)), key=lambda i: (len(doc_texts[i]), i))
        ordered_docs = [doc_texts[i] for i in order]
        ordered_vecs: list[np.ndarray] = []
        chunk = 256
        for start in range(0, len(ordered_docs), chunk):
            part = ordered_docs[start : start + chunk]
            ordered_vecs.extend(embedder.embed(part, batch_size=16))
            print(
                f"[paper1] {model_name}: encoded {min(start + chunk, len(ordered_docs))}/{len(ordered_docs)} docs ({time.perf_counter() - t0:.1f}s)",
                flush=True,
            )
        ordered_mat = np.vstack(ordered_vecs).astype(np.float32)
        doc_emb = np.empty_like(ordered_mat)
        for pos, orig_idx in enumerate(order):
            doc_emb[orig_idx] = ordered_mat[pos]
        doc_norms = np.linalg.norm(doc_emb, axis=1, keepdims=True)
        doc_emb = doc_emb / np.maximum(doc_norms, 1e-12)

        q_keys = [k for k, _ in query_items]
        q_texts = [t for _, t in query_items]
        q_vecs = list(embedder.embed(q_texts, batch_size=16))
        q_mat = np.vstack(q_vecs).astype(np.float32)
        q_norms = np.linalg.norm(q_mat, axis=1, keepdims=True)
        q_mat = q_mat / np.maximum(q_norms, 1e-12)
        elapsed = time.perf_counter() - t0
        print(f"[paper1] {model_name}: finished docs+queries in {elapsed:.1f}s", flush=True)

        tmp_npz = cache_file.with_suffix(f".{os.getpid()}.tmp.npz")
        np.savez(tmp_npz, doc_emb=doc_emb, q_keys=np.array(q_keys), q_mat=q_mat)
        os.replace(tmp_npz, cache_file)

        q_map = {k: q_mat[i] for i, k in enumerate(q_keys)}
        return doc_emb, q_map, elapsed


def rank_indices(scores: np.ndarray, pmids_int: list[int], mask: np.ndarray | None = None) -> list[int]:
    """Deterministic total order: (-float(score), int(pmid))."""
    if mask is None:
        idx = list(range(len(pmids_int)))
    else:
        idx = [i for i in range(len(pmids_int)) if bool(mask[i])]
    idx.sort(key=lambda i: (-float(scores[i]), pmids_int[i]))
    return idx


def eq1_and_eq2_check(
    c: np.ndarray,
    m0: np.ndarray,
    legal_mask: np.ndarray,
    pmids_int: list[int],
    lam: float,
    h: int,
    eta: float = 0.0,
) -> dict[str, object]:
    """Verify exact Eq. (1) necessary-and-sufficient and strict Eq. (2) sufficient certificates."""
    legal_sorted = rank_indices(c, pmids_int, legal_mask)
    target_h = legal_sorted[:h]
    target_set = set(target_h)
    illegal_idx = [i for i in range(len(pmids_int)) if not bool(legal_mask[i])]

    # Eq. (1): check every target p_i against every non-preceding document d
    eq1_pass = True
    preceding: set[int] = set()
    for p_i in target_h:
        preceding.add(p_i)
        for d in range(len(pmids_int)):
            if d in preceding:
                continue
            lhs = float(c[p_i] - c[d]) + lam * (float(m0[p_i] - m0[d]) - 2.0 * eta)
            if pmids_int[p_i] < pmids_int[d]:
                if lhs < 0.0:
                    eq1_pass = False
                    break
            else:
                if lhs <= 0.0:
                    eq1_pass = False
                    break
        if not eq1_pass:
            break

    # Eq. (2): strict margin-width sufficient certificate
    g0 = float(np.min(m0[legal_mask]) - np.max(m0[~legal_mask])) if illegal_idx else float("inf")
    w0 = float(np.max(m0[legal_mask]) - np.min(m0[legal_mask]))
    ell = float(np.max(c[~legal_mask]) - c[target_h[-1]]) if illegal_idx else float("-inf")
    delta_min = float("inf")
    for rank_i in range(len(target_h)):
        p_i = target_h[rank_i]
        for p_j in legal_sorted[rank_i + 1 :]:
            diff = float(c[p_i] - c[p_j])
            if diff < delta_min:
                delta_min = diff
    eq2_pass = bool(lam * (g0 - 2.0 * eta) > ell and lam * (w0 + 2.0 * eta) < delta_min)

    # Compare Eq. (1) against actual deterministic fused top-h prefix (at eta=0)
    fused = c + lam * m0
    actual_top = rank_indices(fused, pmids_int)[:h]
    actual_exact = actual_top == target_h

    return {
        "eq1_pass": eq1_pass,
        "eq2_pass": eq2_pass,
        "actual_exact": actual_exact,
        "eq1_agrees_with_actual": bool(eq1_pass == actual_exact),
        "eq2_reverse_violation": bool(eq2_pass and not actual_exact),
        "G0": round(g0, 6),
        "W0": round(w0, 6),
        "ell": round(ell, 6),
        "delta_min": round(delta_min, 6) if math.isfinite(delta_min) else None,
    }


def evaluate_ranking(
    c: np.ndarray,
    rank_scores: np.ndarray,
    legal_mask: np.ndarray,
    pmids: list[str],
    pmids_int: list[int],
    hit_counts: np.ndarray,
    p_hat: np.ndarray,
    h: int,
    survived_mask: np.ndarray | None = None,
) -> dict[str, object]:
    """Fixed-denominator top-h evaluation of L1 survival/recall, L2 leakage, L3 inversions, and L2+L3 exact match."""
    legal_sorted = rank_indices(c, pmids_int, legal_mask)
    target_h = legal_sorted[:h]
    target_set = set(target_h)
    legal_rank_of = {doc_i: r for r, doc_i in enumerate(legal_sorted)}

    if survived_mask is None:
        surv_set = set(range(len(pmids_int)))
        returned = rank_indices(rank_scores, pmids_int)[:h]
    else:
        surv_set = {i for i in range(len(pmids_int)) if bool(survived_mask[i])}
        returned = rank_indices(rank_scores, pmids_int, survived_mask)[:h]

    l1_surv = sum(1 for i in target_h if i in surv_set) / h
    l1_ret = sum(1 for i in returned if i in target_set) / h
    l2_illegal = sum(1 for i in returned if not bool(legal_mask[i])) / h
    unfilled = (h - len(returned)) / h
    non_target_legal = sum(1 for i in returned if bool(legal_mask[i]) and i not in target_set) / h
    l23_exact = int(returned == target_h)

    returned_legal = [i for i in returned if bool(legal_mask[i])]
    inv_pairs = 0
    tot_pairs = 0
    inverted_examples = []
    for a_pos in range(len(returned_legal)):
        for b_pos in range(a_pos + 1, len(returned_legal)):
            d_hi = returned_legal[a_pos]  # ranked higher in output
            d_lo = returned_legal[b_pos]  # ranked lower in output
            tot_pairs += 1
            if legal_rank_of[d_hi] > legal_rank_of[d_lo]:
                inv_pairs += 1
                if len(inverted_examples) < 3:
                    inverted_examples.append({
                        "winner_pmid": pmids[d_hi],
                        "loser_pmid": pmids[d_lo],
                        "winner_c": round(float(c[d_hi]), 6),
                        "loser_c": round(float(c[d_lo]), 6),
                        "winner_hits": int(hit_counts[d_hi]),
                        "loser_hits": int(hit_counts[d_lo]),
                        "winner_p_hat": round(float(p_hat[d_hi]), 6),
                        "loser_p_hat": round(float(p_hat[d_lo]), 6),
                        "winner_score": round(float(rank_scores[d_hi]), 6),
                        "loser_score": round(float(rank_scores[d_lo]), 6),
                    })
    inv_rate = (inv_pairs / tot_pairs) if tot_pairs > 0 else 0.0

    # Within-legal Kendall tau across all surviving legal docs (top 50 legal for speed/relevance)
    if len(returned_legal) >= 2:
        tau_val, _ = kendalltau(
            [legal_rank_of[i] for i in returned_legal],
            list(range(len(returned_legal))),
        )
        kendall_ret = float(tau_val) if np.isfinite(tau_val) else 1.0
    else:
        kendall_ret = 1.0

    return {
        "returned_slots": len(returned),
        "l1_surv": l1_surv,
        "l1_ret": l1_ret,
        "l2_illegal": l2_illegal,
        "unfilled": unfilled,
        "non_target_legal": non_target_legal,
        "l23_exact": l23_exact,
        "inv_pairs": inv_pairs,
        "tot_pairs": tot_pairs,
        "inv_rate": inv_rate,
        "kendall_ret": kendall_ret,
        "inverted_examples": inverted_examples,
    }


def compute_strict_loo_platt(
    raw_scores_by_topic: list[np.ndarray],
    legal_masks_by_topic: list[np.ndarray],
) -> list[np.ndarray]:
    """Strict leave-one-review-out standardization & Platt calibration (ZERO held-out review peeking)."""
    n_topics = len(raw_scores_by_topic)
    p_hats: list[np.ndarray] = []
    for held in range(n_topics):
        train_x = np.concatenate([raw_scores_by_topic[j] for j in range(n_topics) if j != held])
        train_y = np.concatenate([legal_masks_by_topic[j].astype(np.int32) for j in range(n_topics) if j != held])
        mu = float(np.mean(train_x))
        sd = float(np.std(train_x))
        if sd < 1e-12:
            sd = 1.0
        z_train = ((train_x - mu) / sd).reshape(-1, 1)
        clf = LogisticRegression(C=1.0, max_iter=1000, solver="lbfgs")
        clf.fit(z_train, train_y)
        z_test = ((raw_scores_by_topic[held] - mu) / sd).reshape(-1, 1)
        p_hats.append(clf.predict_proba(z_test)[:, 1].astype(np.float64))
    return p_hats


def verify_johnson_lp_checkpoint(ks: tuple[int, ...] = (2, 3, 4, 5, 20, 50, 100, 200)) -> list[dict[str, object]]:
    """Independent finite-scale Johnson J(3k,k) LP verification matching Theorem 3-1 Appendix A."""
    rows = []
    for k in ks:
        # Exact rational spherical function table phi_j(t) normalized by phi_j(k) = 1
        phi = np.zeros((k + 1, k + 1), dtype=np.float64)
        for j in range(k + 1):
            theta = 2 * k * k - j * (3 * k + 1 - j)
            psi = [Fraction(0)] * (k + 1)
            psi[0] = Fraction(1)
            for i in range(k):
                b_i = (k - i) * (2 * k - i)
                c_i = i * i
                a_i = 2 * k * k - b_i - c_i
                prev = psi[i - 1] if i > 0 else Fraction(0)
                psi[i + 1] = ((theta - a_i) * psi[i] - c_i * prev) / b_i
            for t in range(k + 1):
                phi[j, t] = float(psi[k - t])
        # Variables: z_1..z_k (u_j, v_j >= 0 with z_j = u_j - v_j), a (free), w >= 0
        # Minimize w / g with g = 3 / (4k)
        g = 3.0 / (4.0 * k)
        # var order: u_1..u_k (k), v_1..v_k (k), a_pos (1), a_neg (1), w (1) => 2k+3
        n_vars = 2 * k + 3
        c_obj = np.zeros(n_vars)
        c_obj[2 * k + 2] = 1.0 / g
        A_ub = []
        b_ub = []
        # sum (u_j + v_j) <= 1
        row = np.zeros(n_vars)
        row[: 2 * k] = 1.0
        A_ub.append(row)
        b_ub.append(1.0)
        # x_0 - a <= -g
        row = np.zeros(n_vars)
        for j in range(1, k + 1):
            row[j - 1] = phi[j, 0]
            row[k + j - 1] = -phi[j, 0]
        row[2 * k] = -1.0
        row[2 * k + 1] = 1.0
        A_ub.append(row)
        b_ub.append(-g)
        # For t = 1..k: a - x_t <= 0 and x_t - a - w <= 0
        for t in range(1, k + 1):
            r1 = np.zeros(n_vars)
            r2 = np.zeros(n_vars)
            for j in range(1, k + 1):
                r1[j - 1] = -phi[j, t]
                r1[k + j - 1] = phi[j, t]
                r2[j - 1] = phi[j, t]
                r2[k + j - 1] = -phi[j, t]
            r1[2 * k] = 1.0
            r1[2 * k + 1] = -1.0
            r2[2 * k] = -1.0
            r2[2 * k + 1] = 1.0
            r2[2 * k + 2] = -1.0
            A_ub.append(r1)
            b_ub.append(0.0)
            A_ub.append(r2)
            b_ub.append(0.0)
        res = linprog(
            c_obj,
            A_ub=np.array(A_ub),
            b_ub=np.array(b_ub),
            bounds=(0, None),
            method="highs-ds",
            options={"primal_feasibility_tolerance": 1e-9, "dual_feasibility_tolerance": 1e-9},
        )
        assert res.success, f"Johnson LP failed at k={k}: {res.message}"
        rho_half = float(res.fun)
        lb = max(0.0, k / 18.0 - 1.0)
        assert rho_half + 1e-7 >= lb, f"LP bound violated theorem at k={k}"
        rows.append({
            "k": k,
            "rho_half": round(rho_half, 6),
            "rho_half_over_k": round(rho_half / k, 6),
            "theorem31_lower_bound": round(lb, 6),
        })
    return rows


def run_benchmark_for_model(
    model_name: str,
    corpus: dict,
    vocab: dict,
    corpus_hash: str,
) -> dict[str, object]:
    docs = corpus["documents"]
    topics = vocab["topics"]
    pmids = [str(d["pmid"]) for d in docs]
    pmids_int = [int(p) for p in pmids]
    doc_texts = [f"{d['title']}\n{d['abstract']}" for d in docs]
    doc_texts_lower = [t.lower() for t in doc_texts]

    # Build deterministic query texts for title, concatenated single-vec concepts, and individual concepts
    query_items: list[tuple[str, str]] = []
    for t in topics:
        tid = t["topic_id"]
        query_items.append((f"title:{tid}", BGE_QUERY_PREFIX + t["title"]))
        concept_names = [c["name"] for c in t["concepts"]]
        query_items.append((f"single:{tid}", BGE_QUERY_PREFIX + "; ".join(concept_names)))
        for idx, cname in enumerate(concept_names):
            query_items.append((f"concept:{tid}:{idx}", BGE_QUERY_PREFIX + cname))

    doc_emb, q_map, emb_seconds = load_or_compute_embeddings(model_name, corpus_hash, doc_texts, query_items)

    # Precompute exact ground-truth legality masks, hit counts, base scores, single-vec, and Follow_m-Max scores
    c_list: list[np.ndarray] = []
    legal_list: list[np.ndarray] = []
    hits_list: list[np.ndarray] = []
    single_raw_list: list[np.ndarray] = []
    max_raw_list: list[np.ndarray] = []
    max_zscore_neg_list: list[np.ndarray] = []
    per_topic_diag: list[dict[str, object]] = []
    regex_match_times_ms: list[float] = []

    for t in topics:
        tid = t["topic_id"]
        compiled = [re.compile(c["regex"], re.IGNORECASE) for c in t["concepts"]]
        t_re0 = time.perf_counter()
        hits = np.zeros(len(docs), dtype=np.int32)
        for di, txt in enumerate(doc_texts_lower):
            cnt = 0
            for rx in compiled:
                if rx.search(txt):
                    cnt += 1
            hits[di] = cnt
        regex_match_times_ms.append((time.perf_counter() - t_re0) * 1000.0)
        legal = hits >= 1

        c_vec = (doc_emb @ q_map[f"title:{tid}"]).astype(np.float64)
        s_vec = (doc_emb @ q_map[f"single:{tid}"]).astype(np.float64)

        k_c = len(t["concepts"])
        branch_mat = np.vstack([doc_emb @ q_map[f"concept:{tid}:{idx}"] for idx in range(k_c)]).astype(np.float64)
        m_max = np.max(branch_mat, axis=0)
        # Negative control: unsupervised mixed-pool per-branch z-score before max
        b_mu = branch_mat.mean(axis=1, keepdims=True)
        b_sd = np.maximum(branch_mat.std(axis=1, keepdims=True), 1e-12)
        m_max_z = np.max((branch_mat - b_mu) / b_sd, axis=0)

        # Pairwise cosine among concept embeddings (semantic heterogeneity measure)
        c_embs = np.vstack([q_map[f"concept:{tid}:{idx}"] for idx in range(k_c)])
        gram = c_embs @ c_embs.T
        tri_u = gram[np.triu_indices(k_c, k=1)]
        mean_concept_cos = float(np.mean(tri_u)) if len(tri_u) > 0 else 1.0

        auc_single = float(roc_auc_score(legal.astype(np.int32), s_vec))
        auc_max = float(roc_auc_score(legal.astype(np.int32), m_max))
        auc_max_z = float(roc_auc_score(legal.astype(np.int32), m_max_z))

        # Within-legal Spearman correlation between concept hit multiplicity and eligibility score
        leg_hits = hits[legal]
        if len(np.unique(leg_hits)) > 1:
            sp_s = float(spearmanr(leg_hits, s_vec[legal]).statistic)
            sp_m = float(spearmanr(leg_hits, m_max[legal]).statistic)
        else:
            sp_s = 0.0
            sp_m = 0.0

        c_list.append(c_vec)
        legal_list.append(legal)
        hits_list.append(hits)
        single_raw_list.append(s_vec)
        max_raw_list.append(m_max)
        max_zscore_neg_list.append(m_max_z)
        per_topic_diag.append({
            "topic_id": tid,
            "split": t["split"],
            "domain": t["domain"],
            "k_concepts": k_c,
            "k_active_in_pool": t["k_active_in_pool"],
            "mean_concept_cosine": round(mean_concept_cos, 4),
            "legal_count": int(np.sum(legal)),
            "multi_hit_count": int(np.sum(hits >= 2)),
            "multi_hit_frac": round(float(np.sum(hits >= 2) / max(1, np.sum(legal))), 4),
            "single_vec_auroc": round(auc_single, 4),
            "follow_m_max_auroc": round(auc_max, 4),
            "auroc_gain_follow_m_max": round(auc_max - auc_single, 4),
            "unsupervised_zscore_auroc_delta": round(auc_max_z - auc_max, 4),
            "spearman_hits_single": round(sp_s, 4),
            "spearman_hits_follow_m_max": round(sp_m, 4),
        })

    # Strict LOO Platt threshold mapping for both SingleVec and Follow_m-Max
    p_single_list = compute_strict_loo_platt(single_raw_list, legal_list)
    p_max_list = compute_strict_loo_platt(max_raw_list, legal_list)

    n_topics = len(topics)

    def agg_eval(evals: list[dict[str, object]]) -> dict[str, object]:
        tot_inv = sum(int(e["inv_pairs"]) for e in evals)
        tot_pairs = sum(int(e["tot_pairs"]) for e in evals)
        exact_cnt = sum(int(e["l23_exact"]) for e in evals)
        return {
            "n_topics": len(evals),
            "total_slots": sum(int(e["returned_slots"]) for e in evals),
            "max_slots": len(evals) * TOP_H,
            "l1_surv_mean": round(float(np.mean([e["l1_surv"] for e in evals])), 6),
            "l1_ret_mean": round(float(np.mean([e["l1_ret"] for e in evals])), 6),
            "l2_illegal_mean": round(float(np.mean([e["l2_illegal"] for e in evals])), 6),
            "unfilled_mean": round(float(np.mean([e["unfilled"] for e in evals])), 6),
            "non_target_legal_mean": round(float(np.mean([e["non_target_legal"] for e in evals])), 6),
            "l23_exact_count": exact_cnt,
            "l23_exact_rate": round(exact_cnt / len(evals), 6),
            "l23_exact_ppm": int(round(1_000_000 * exact_cnt / len(evals))),
            "l3_inv_macro": round(float(np.mean([e["inv_rate"] for e in evals])), 6),
            "l3_inv_micro": round(tot_inv / tot_pairs, 6) if tot_pairs > 0 else 0.0,
            "inv_pairs_total": tot_inv,
            "legal_pairs_total": tot_pairs,
            "kendall_ret_mean": round(float(np.mean([e["kendall_ret"] for e in evals])), 6),
        }

    # 1. Cell 1: single-vec-additive at preregistered lambda=0.20 + sweep + Eq.(1)-(2) certificates
    add_evals = []
    add_certs = []
    add_inversions = []
    add_latencies_ms = []
    for i in range(n_topics):
        t0 = time.perf_counter()
        fused = c_list[i] + DEFAULT_LAMBDA * p_single_list[i]
        ev = evaluate_ranking(c_list[i], fused, legal_list[i], pmids, pmids_int, hits_list[i], p_single_list[i], TOP_H)
        add_latencies_ms.append((time.perf_counter() - t0) * 1000.0)
        cert = eq1_and_eq2_check(c_list[i], p_single_list[i], legal_list[i], pmids_int, DEFAULT_LAMBDA, TOP_H, eta=0.0)
        add_evals.append(ev)
        add_certs.append(cert)
        if ev["inverted_examples"]:
            add_inversions.append({
                "topic_id": topics[i]["topic_id"],
                "k_concepts": topics[i]["k_concepts"],
                "examples": ev["inverted_examples"],
            })
    single_vec_additive_summary = agg_eval(add_evals)

    # Full lambda sweep (and Eq. 1-2 verification across ALL 24 * 9 = 216 runs!)
    lambda_sweep = []
    cert_total = 0
    cert_eq1_agree = 0
    cert_eq2_rev_viol = 0
    cert_eq2_pass = 0
    for lam in (0.0, 0.05, 0.10, 0.15, 0.20, 0.30, 0.50, 1.00, 1.50):
        evs = []
        for i in range(n_topics):
            fused = c_list[i] + lam * p_single_list[i]
            evs.append(evaluate_ranking(c_list[i], fused, legal_list[i], pmids, pmids_int, hits_list[i], p_single_list[i], TOP_H))
            cert = eq1_and_eq2_check(c_list[i], p_single_list[i], legal_list[i], pmids_int, lam, TOP_H, eta=0.0)
            cert_total += 1
            if cert["eq1_agrees_with_actual"]:
                cert_eq1_agree += 1
            if cert["eq2_reverse_violation"]:
                cert_eq2_rev_viol += 1
            if cert["eq2_pass"]:
                cert_eq2_pass += 1
        lambda_sweep.append({"lambda": lam, **agg_eval(evs)})

    # 2. Cell 2: single-vec-hard-threshold with strict LOO training-fold matched L2 threshold tau_q
    tau_grid = [round(0.05 * step, 2) for step in range(1, 19)]
    # Precompute per-topic L2 leakage at each tau so training-fold calibration is fast and exact
    l2_matrix_tau = np.zeros((n_topics, len(tau_grid)), dtype=np.float64)
    for i in range(n_topics):
        for ti, tau in enumerate(tau_grid):
            ev = evaluate_ranking(c_list[i], c_list[i], legal_list[i], pmids, pmids_int, hits_list[i], p_single_list[i], TOP_H, p_single_list[i] >= tau)
            l2_matrix_tau[i, ti] = float(ev["l2_illegal"])
    l2_add_per_topic = np.array([float(e["l2_illegal"]) for e in add_evals], dtype=np.float64)

    hard_evals = []
    chosen_taus = []
    hard_latencies_ms = []
    for held in range(n_topics):
        train_idx = [j for j in range(n_topics) if j != held]
        target_l2 = float(np.mean(l2_add_per_topic[train_idx]))
        train_l2_by_tau = np.mean(l2_matrix_tau[train_idx, :], axis=0)
        best_ti = int(np.argmin(np.abs(train_l2_by_tau - target_l2)))
        tau_q = tau_grid[best_ti]
        chosen_taus.append(tau_q)
        t0 = time.perf_counter()
        ev = evaluate_ranking(c_list[held], c_list[held], legal_list[held], pmids, pmids_int, hits_list[held], p_single_list[held], TOP_H, p_single_list[held] >= tau_q)
        hard_latencies_ms.append((time.perf_counter() - t0) * 1000.0)
        hard_evals.append(ev)
    single_vec_hard_summary = agg_eval(hard_evals)

    tau_sweep = []
    for tau in (0.10, 0.20, 0.30, 0.40, 0.50, 0.60, 0.70, 0.80):
        evs = [
            evaluate_ranking(c_list[i], c_list[i], legal_list[i], pmids, pmids_int, hits_list[i], p_single_list[i], TOP_H, p_single_list[i] >= tau)
            for i in range(n_topics)
        ]
        tau_sweep.append({"tau": tau, **agg_eval(evs)})

    # 3. Cell 3: follow-m-max-calibrated (strict LOO Platt on per-concept Follow_m-Max at lambda=0.20 + hard + capped ablation)
    fmax_evals = []
    fmax_hard_evals = []
    fmax_capped_evals = []
    fmax_latencies_ms = []
    for i in range(n_topics):
        t0 = time.perf_counter()
        fused_m = c_list[i] + DEFAULT_LAMBDA * p_max_list[i]
        ev = evaluate_ranking(c_list[i], fused_m, legal_list[i], pmids, pmids_int, hits_list[i], p_max_list[i], TOP_H)
        fmax_latencies_ms.append((time.perf_counter() - t0) * 1000.0)
        fmax_evals.append(ev)
        # Hard threshold on Follow_m-Max at matched tau_q
        fmax_hard_evals.append(
            evaluate_ranking(c_list[i], c_list[i], legal_list[i], pmids, pmids_int, hits_list[i], p_max_list[i], TOP_H, p_max_list[i] >= chosen_taus[i])
        )
        # Legal-side capped secondary ablation (tau_cap=0.55, lam=0.50)
        fused_cap = c_list[i] + 0.50 * np.minimum(p_max_list[i], 0.55)
        fmax_capped_evals.append(
            evaluate_ranking(c_list[i], fused_cap, legal_list[i], pmids, pmids_int, hits_list[i], p_max_list[i], TOP_H)
        )
    follow_m_max_summary = agg_eval(fmax_evals)

    # 4. Cell 4: exact-filter-reference (executable discrete predicate pushdown)
    exact_evals = []
    exact_latencies_ms = []
    for i in range(n_topics):
        t0 = time.perf_counter()
        ev = evaluate_ranking(c_list[i], c_list[i], legal_list[i], pmids, pmids_int, hits_list[i], legal_list[i].astype(np.float64), TOP_H, legal_list[i])
        exact_latencies_ms.append((time.perf_counter() - t0) * 1000.0)
        exact_evals.append(ev)
    exact_filter_summary = agg_eval(exact_evals)

    # High fan-out (k >= 7) vs Low fan-out (k <= 5) mechanism stratification
    low_fan = [d for d in per_topic_diag if int(d["k_concepts"]) <= 5]
    high_fan = [d for d in per_topic_diag if int(d["k_concepts"]) >= 7]
    zscore_degraded_count = sum(1 for d in per_topic_diag if float(d["unsupervised_zscore_auroc_delta"]) < 0.0)

    # Co-resident Configuration B Oracle Headroom H_B Stop-Gate
    # Measures exact discrete pushdown gain over continuous baseline net of feature extraction overhead
    rss_kb = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    peak_rss_mb = round(rss_kb / (1024.0 * 1024.0) if sys.platform == "darwin" else rss_kb / 1024.0, 2)
    h_b_exact_gain = exact_filter_summary["l23_exact_rate"] - single_vec_additive_summary["l23_exact_rate"]
    t_feat_p95_ms = round(float(np.percentile(regex_match_times_ms, 95)), 3)
    t_exact_rank_p95_ms = round(float(np.percentile(exact_latencies_ms, 95)), 3)
    t_add_rank_p95_ms = round(float(np.percentile(add_latencies_ms, 95)), 3)

    return {
        "model_name": model_name,
        "embedding_dim": int(doc_emb.shape[1]),
        "embedding_load_or_encode_seconds": round(emb_seconds, 3),
        "document_count": len(docs),
        "topic_count": n_topics,
        "top_h": TOP_H,
        "cells": {
            "single-vec-additive": single_vec_additive_summary,
            "single-vec-hard-threshold": {
                **single_vec_hard_summary,
                "loo_matched_tau_mean": round(float(np.mean(chosen_taus)), 4),
                "loo_matched_tau_min": float(min(chosen_taus)),
                "loo_matched_tau_max": float(max(chosen_taus)),
            },
            "follow-m-max-calibrated": {
                **follow_m_max_summary,
                "follow_m_max_hard_matched_tau": agg_eval(fmax_hard_evals),
                "follow_m_max_capped_ablation": agg_eval(fmax_capped_evals),
            },
            "exact-filter-reference": exact_filter_summary,
        },
        "fanout_stratification": {
            "low_fanout_k_le_5": {
                "count": len(low_fan),
                "single_vec_auroc_mean": round(float(np.mean([d["single_vec_auroc"] for d in low_fan])), 4),
                "follow_m_max_auroc_mean": round(float(np.mean([d["follow_m_max_auroc"] for d in low_fan])), 4),
                "spearman_single_mean": round(float(np.mean([d["spearman_hits_single"] for d in low_fan])), 4),
                "spearman_max_mean": round(float(np.mean([d["spearman_hits_follow_m_max"] for d in low_fan])), 4),
            },
            "high_fanout_k_ge_7": {
                "count": len(high_fan),
                "single_vec_auroc_mean": round(float(np.mean([d["single_vec_auroc"] for d in high_fan])), 4),
                "follow_m_max_auroc_mean": round(float(np.mean([d["follow_m_max_auroc"] for d in high_fan])), 4),
                "spearman_single_mean": round(float(np.mean([d["spearman_hits_single"] for d in high_fan])), 4),
                "spearman_max_mean": round(float(np.mean([d["spearman_hits_follow_m_max"] for d in high_fan])), 4),
            },
            "all_24_single_vec_auroc_mean": round(float(np.mean([d["single_vec_auroc"] for d in per_topic_diag])), 4),
            "all_24_follow_m_max_auroc_mean": round(float(np.mean([d["follow_m_max_auroc"] for d in per_topic_diag])), 4),
            "unsupervised_zscore_degraded_topics": zscore_degraded_count,
            "unsupervised_zscore_mean_delta": round(float(np.mean([d["unsupervised_zscore_auroc_delta"] for d in per_topic_diag])), 4),
        },
        "certificates": {
            "total_evaluated_runs": cert_total,
            "eq1_exact_agreements": cert_eq1_agree,
            "eq1_agreement_ppm": int(round(1_000_000 * cert_eq1_agree / max(1, cert_total))),
            "eq2_certified_count": cert_eq2_pass,
            "eq2_reverse_violations": cert_eq2_rev_viol,
        },
        "configuration_b_stop_gate": {
            "oracle_headroom_H_B_l23_exact": round(float(h_b_exact_gain), 6),
            "oracle_headroom_H_B_ppm": int(exact_filter_summary["l23_exact_ppm"]) - int(single_vec_additive_summary["l23_exact_ppm"]),
            "feature_extraction_p95_ms_per_query_3134_docs": t_feat_p95_ms,
            "exact_filter_rank_p95_ms": t_exact_rank_p95_ms,
            "additive_rank_p95_ms": t_add_rank_p95_ms,
            "total_exact_pushdown_p95_ms": round(t_feat_p95_ms + t_exact_rank_p95_ms, 3),
            "peak_rss_mb": peak_rss_mb,
            "stop_gate_decision": "proceed_discrete_pushdown_justified" if h_b_exact_gain >= 0.20 else "stop_headroom_insufficient",
        },
        "lambda_sweep": lambda_sweep,
        "tau_sweep": tau_sweep,
        "per_topic_diagnostics": per_topic_diag,
        "inverted_pmid_examples": add_inversions[:10],
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--cell-key", required=True, choices=CELL_KEYS)
    args = parser.parse_args()

    binding = json.loads(os.environ["EXPERIMENT_FOUNDATION_SOURCE_BINDING_JSON"])
    input_1 = Path(os.environ["EXPERIMENT_FOUNDATION_INPUT_1_DIR"])
    input_2 = Path(os.environ["EXPERIMENT_FOUNDATION_INPUT_2_DIR"])
    output_dir = Path(os.environ["EXPERIMENT_FOUNDATION_OUTPUT_DIR"])
    output_dir.mkdir(parents=True, exist_ok=True)

    corpus_path = input_1 / "clef2017_shared_abstracts.json"
    vocab_path = input_2 / "clef2017_audited_vocab.json"
    corpus_bytes = corpus_path.read_bytes()
    corpus_hash = sha256_bytes(corpus_bytes)
    corpus = json.loads(corpus_bytes.decode("utf-8"))
    vocab = json.loads(vocab_path.read_text(encoding="utf-8"))

    primary_run = run_benchmark_for_model(PRIMARY_MODEL, corpus, vocab, corpus_hash)
    control_run = run_benchmark_for_model(CONTROL_MODEL, corpus, vocab, corpus_hash)

    cell_metrics = primary_run["cells"][args.cell_key]
    control_cell_metrics = control_run["cells"][args.cell_key]
    primary_ppm = int(cell_metrics["l23_exact_ppm"])

    # Attach Johnson LP checkpoint on exact-filter-reference cell so theory & empirical checks seal together
    johnson_lp = verify_johnson_lp_checkpoint() if args.cell_key == "exact-filter-reference" else None

    full_evidence = {
        "schema_version": "Paper1ClefTarEvidence@v1",
        "cell_key": args.cell_key,
        "corpus_sha256": corpus_hash,
        "primary_encoder": primary_run,
        "control_encoder": {
            "model_name": control_run["model_name"],
            "embedding_dim": control_run["embedding_dim"],
            "cells": control_run["cells"],
            "fanout_stratification": control_run["fanout_stratification"],
            "certificates": control_run["certificates"],
        },
        "johnson_lp_checkpoint": johnson_lp,
    }
    evidence_path = output_dir / f"paper1_evidence_{args.cell_key}.json"
    evidence_bytes = (json.dumps(full_evidence, indent=2, sort_keys=True, ensure_ascii=False) + "\n").encode("utf-8")
    evidence_path.write_bytes(evidence_bytes)

    scientific_result = {
        "schema_version": "ExperimentFoundationScientificResultPayload@v1",
        "observations": [
            {
                "observation_key": "clef_tar_loo_l23_exact_prefix_match_ppm",
                "metric_key": "l23_exact_prefix_match_ppm",
                "split_key": "loo_eval",
                "value": primary_ppm,
                "value_type": "number",
                "unit": "ppm",
                "statistic": {
                    "kind": "proportion",
                    "sample_size": int(primary_run["topic_count"]),
                },
                "uncertainty": {
                    "kind": "none",
                    "reason": "not_required_by_protocol",
                },
            }
        ],
        "artifacts": [],
    }

    envelope = {
        "result_envelope_schema": binding["result_envelope_schema"],
        "execution_bundle_revision_id": binding["execution_bundle_revision_id"],
        "execution_bundle_revision_hash": binding["execution_bundle_revision_hash"],
        "run_id": binding["run_id"],
        "run_manifest_hash": binding["run_manifest_hash"],
        "run_cell_id": binding["run_cell_id"],
        "cell_key": binding["cell_key"],
        "training_task_spec_id": binding["training_task_spec_id"],
        "training_task_spec_hash": binding["training_task_spec_hash"],
        "parser_profile_version": binding["parser_profile_version"],
        "parser_profile_hash": binding["parser_profile_hash"],
        "outputs": {
            "scientific_result": scientific_result,
            "cell_summary": {
                "primary_model": PRIMARY_MODEL,
                "control_model": CONTROL_MODEL,
                "primary_l23_exact_ppm": primary_ppm,
                "control_l23_exact_ppm": int(control_cell_metrics["l23_exact_ppm"]),
                "l1_ret_mean": cell_metrics["l1_ret_mean"],
                "l1_surv_mean": cell_metrics["l1_surv_mean"],
                "l2_illegal_mean": cell_metrics["l2_illegal_mean"],
                "l3_inv_macro": cell_metrics["l3_inv_macro"],
                "l3_inv_micro": cell_metrics["l3_inv_micro"],
                "eq1_agreement_ppm": primary_run["certificates"]["eq1_agreement_ppm"],
                "eq2_reverse_violations": primary_run["certificates"]["eq2_reverse_violations"],
                "evidence_file": evidence_path.name,
                "evidence_sha256": sha256_bytes(evidence_bytes),
            },
        },
    }

    result_path = output_dir / "result.json"
    result_path.write_text(canonical_json(envelope), encoding="utf-8")


if __name__ == "__main__":
    main()
