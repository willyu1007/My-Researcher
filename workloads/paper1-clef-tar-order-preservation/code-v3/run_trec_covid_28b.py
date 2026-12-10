#!/usr/bin/env python3
"""
TREC-COVID Round-5 (50 topics, 0-2 human graded utility) Evaluation Runner:
Evaluates three general bi-encoders (BGE-large, BGE-base, GTE-base, FP32 ONNX) on grade-blind,
judgment-membership-scoped BM25 top-100 pools over each topic's TREC-COVID Round-5 judged set
plus a full judged-set (66,334 pairs) BM25Okapi cross-check under two executable predicates:
  - Rule A (PubMed_PeerReviewed): metadata.pubmed_id != "" (doc-disjoint LOO L2-logistic probe)
  - Rule B (ClinEvidence_OR_4Concept): 4-concept clinical study-design OR (single-query & Follow_m-Max)
All input/output paths are parameterized via CLI flags.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
import re
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

import numpy as np
from rank_bm25 import BM25Okapi
from scipy.optimize import minimize
from scipy.stats import spearmanr, wilcoxon

DATA_DIR = Path("./data/trec-covid")
MANIFEST_PATH = Path("./model_manifest.json")
OUT_DIR = Path("./trec_covid_out")
CACHE_DIR = Path("./trec_covid_cache")

# Pre-registered 4-concept clinical study-evidence OR predicate (frozen before viewing scores)
CLIN_CONCEPTS: list[tuple[str, str, re.Pattern[str]]] = [
    (
        "rct",
        "randomized controlled clinical trial placebo double-blind intervention",
        re.compile(r"\b(randomized|randomised|rct|clinical trial|placebo[- ]controlled|double[- ]blind)\b", re.I),
    ),
    (
        "cohort_obs",
        "prospective or retrospective cohort observational longitudinal clinical study",
        re.compile(r"\b(cohort study|retrospective cohort|prospective cohort|observational study|longitudinal study|multicenter cohort|cohort of patients)\b", re.I),
    ),
    (
        "case_series",
        "case-control study case series clinical case report cross-sectional survey",
        re.compile(r"\b(case[- ]control|case series|case report|cross[- ]sectional)\b", re.I),
    ),
    (
        "sys_review",
        "systematic review meta-analysis pooled clinical evidence synthesis",
        re.compile(r"\b(systematic review|meta[- ]analysis|meta[- ]analyses|scoping review|umbrella review)\b", re.I),
    ),
]


def tokenize_bm25(text: str) -> list[str]:
    return re.findall(r"[a-z0-9\-]+", text.lower())


def load_trec_covid() -> tuple[list[dict[str, Any]], dict[str, dict[str, int]], dict[str, dict[str, Any]]]:
    queries: list[dict[str, Any]] = []
    with open(DATA_DIR / "queries.jsonl", encoding="utf-8") as f:
        for line in f:
            queries.append(json.loads(line))
    queries.sort(key=lambda x: int(x["_id"]))

    qrels: dict[str, dict[str, int]] = defaultdict(dict)
    judged_ids: set[str] = set()
    with open(DATA_DIR / "qrels/test.tsv", encoding="utf-8") as f:
        for row in csv.DictReader(f, delimiter="\t"):
            sc = int(row["score"])
            if sc < 0:
                continue  # exclude the 2 invalid -1 entries
            qrels[row["query-id"]][row["corpus-id"]] = sc
            judged_ids.add(row["corpus-id"])

    docs: dict[str, dict[str, Any]] = {}
    with open(DATA_DIR / "corpus.jsonl", encoding="utf-8") as f:
        for line in f:
            d = json.loads(line)
            if d["_id"] in judged_ids:
                docs[d["_id"]] = d
    # Filter qrels to docs actually present in corpus.jsonl
    for qid in list(qrels.keys()):
        qrels[qid] = {did: sc for did, sc in qrels[qid].items() if did in docs}
    return queries, dict(qrels), docs


def doc_text(doc: dict[str, Any], max_chars: int = 1200) -> str:
    title = (doc.get("title") or "").strip()
    body = (doc.get("text") or "").strip()
    full = f"{title}. {body}".strip(". ").strip()
    return full[:max_chars]


def build_qrel_blind_bm25_pools(
    queries: list[dict[str, Any]],
    qrels: dict[str, dict[str, int]],
    docs: dict[str, dict[str, Any]],
    pool_size: int = 100,
) -> tuple[dict[str, list[str]], dict[str, dict[str, float]]]:
    """
    Grade-blind, judgment-membership-scoped deterministic first-stage BM25 pool per topic:
    indexes each topic's Round-5 judged document set without reading 0/1/2 relevance grades.
    Returns:
      - pools_topM: qid -> list of top-M doc_ids ranked by BM25 (ties broken by doc_id)
      - bm25_all_scores: qid -> {doc_id: normalized_bm25_score in [0, 1]} over ALL judged docs for qid
    """
    pools_topM: dict[str, list[str]] = {}
    bm25_all_scores: dict[str, dict[str, float]] = {}

    for q in queries:
        qid = q["_id"]
        q_str = (q.get("text") or "") + " " + ((q.get("metadata") or {}).get("query") or "")
        q_toks = tokenize_bm25(q_str)
        dids = sorted(qrels[qid].keys())
        corpus_toks = [tokenize_bm25(doc_text(docs[did], max_chars=2400)) for did in dids]
        bm25 = BM25Okapi(corpus_toks)
        raw = bm25.get_scores(q_toks)
        mx = float(np.max(raw)) if len(raw) else 0.0
        norm_scores = (raw / mx) if mx > 1e-12 else np.zeros_like(raw, dtype=np.float64)
        score_map = {did: float(sc) for did, sc in zip(dids, norm_scores)}
        bm25_all_scores[qid] = score_map
        ranked = sorted(dids, key=lambda did: (-score_map[did], did))
        pools_topM[qid] = ranked[:pool_size]

    return pools_topM, bm25_all_scores


def encode_with_cache(
    encoder_name: str,
    doc_ids: list[str],
    docs: dict[str, dict[str, Any]],
    query_texts: list[str],
    extra_texts: list[str],
    manifest: dict[str, Any],
    threads: int = 8,
) -> tuple[dict[str, np.ndarray], np.ndarray, np.ndarray]:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    sig = hashlib.sha256(
        json.dumps(
            {
                "encoder": encoder_name,
                "commit": manifest["encoders"][encoder_name]["snapshot_commit_sha"],
                "n_docs": len(doc_ids),
                "first_last": [doc_ids[0], doc_ids[-1]] if doc_ids else [],
                "doc_ids_hash": hashlib.sha256("\n".join(doc_ids).encode()).hexdigest()[:16],
                "q_hash": hashlib.sha256("\n".join(query_texts + extra_texts).encode()).hexdigest()[:16],
            },
            sort_keys=True,
        ).encode()
    ).hexdigest()[:16]
    slug = encoder_name.replace("/", "__")
    cache_file = CACHE_DIR / f"trec_covid_{slug}_{sig}.npz"

    if cache_file.exists():
        z = np.load(cache_file)
        d_mat = z["doc_vecs"]
        q_mat = z["query_vecs"]
        e_mat = z["extra_vecs"]
        print(f"  [cache hit] {encoder_name}: {d_mat.shape}", flush=True)
        return {did: d_mat[i] for i, did in enumerate(doc_ids)}, q_mat, e_mat

    from fastembed import TextEmbedding

    ld = manifest["encoders"][encoder_name]["local_dir"]
    t0 = time.time()
    emb = TextEmbedding(
        model_name=encoder_name,
        specific_model_path=ld,
        local_files_only=True,
        providers=["CPUExecutionProvider"],
        threads=threads,
    )
    q_prefix = "Represent this sentence for searching relevant passages: " if "bge-" in encoder_name else ""
    d_texts = [doc_text(docs[did], max_chars=1200) for did in doc_ids]
    print(f"  [encoding] {encoder_name}: {len(d_texts)} unique docs...", flush=True)
    d_mat = np.array(list(emb.embed(d_texts, batch_size=32)), dtype=np.float32)
    d_mat /= np.maximum(np.linalg.norm(d_mat, axis=1, keepdims=True), 1e-12)

    q_mat = np.array(list(emb.embed([q_prefix + qt for qt in query_texts], batch_size=32)), dtype=np.float32)
    q_mat /= np.maximum(np.linalg.norm(q_mat, axis=1, keepdims=True), 1e-12)

    e_mat = np.array(list(emb.embed([q_prefix + et for et in extra_texts], batch_size=32)), dtype=np.float32)
    e_mat /= np.maximum(np.linalg.norm(e_mat, axis=1, keepdims=True), 1e-12)

    np.savez_compressed(cache_file, doc_vecs=d_mat, query_vecs=q_mat, extra_vecs=e_mat)
    print(f"  [encoded] {encoder_name}: {d_mat.shape} in {time.time()-t0:.1f}s -> cached", flush=True)
    return {did: d_mat[i] for i, did in enumerate(doc_ids)}, q_mat, e_mat


def fit_l2_logistic(X: np.ndarray, y: np.ndarray, reg_c: float = 1.0) -> tuple[np.ndarray, float]:
    """Deterministic L2-regularized logistic regression via L-BFGS-B (no sklearn needed)."""
    n, d = X.shape
    w0 = np.zeros(d + 1, dtype=np.float64)

    def loss_and_grad(params: np.ndarray) -> tuple[float, np.ndarray]:
        w = params[:-1]
        b = params[-1]
        z = np.clip(X @ w + b, -30.0, 30.0)
        p = 1.0 / (1.0 + np.exp(-z))
        # Binary cross-entropy + L2 penalty on w only
        loss = float(np.mean(np.logaddexp(0.0, z) - y * z) + 0.5 * (1.0 / (reg_c * n)) * np.dot(w, w))
        diff = (p - y) / n
        gw = X.T @ diff + (1.0 / (reg_c * n)) * w
        gb = float(np.sum(diff))
        g = np.empty_like(params)
        g[:-1] = gw
        g[-1] = gb
        return loss, g

    res = minimize(loss_and_grad, w0, jac=True, method="L-BFGS-B", options={"maxiter": 120})
    return res.x[:-1], float(res.x[-1])


def fit_1d_platt(scores: np.ndarray, y: np.ndarray) -> tuple[float, float, float, float]:
    """Fit positive-slope 1D Platt mapping strictly on training fold: z=(s-mu)/sd -> sigmoid(a*z + b)."""
    mu = float(np.mean(scores))
    sd = float(np.std(scores))
    if sd < 1e-12:
        sd = 1.0
    z = (scores - mu) / sd
    w, b = fit_l2_logistic(z[:, None], y, reg_c=10.0)
    slope = max(0.05, float(w[0]))  # enforce monotone positive slope per §4.3.2
    return mu, sd, slope, b


def apply_1d_platt(scores: np.ndarray, mu: float, sd: float, slope: float, b: float) -> np.ndarray:
    z = np.clip(slope * ((scores - mu) / sd) + b, -30.0, 30.0)
    return 1.0 / (1.0 + np.exp(-z))


def auroc_exact(y_true: np.ndarray, y_score: np.ndarray) -> float:
    pos = y_score[y_true == 1]
    neg = y_score[y_true == 0]
    if len(pos) == 0 or len(neg) == 0:
        return float("nan")
    # Fast rank-based Mann-Whitney U
    order = np.argsort(y_score)
    ranks = np.empty_like(order, dtype=np.float64)
    # Handle ties with average ranks
    s_sorted = y_score[order]
    n = len(y_score)
    i = 0
    while i < n:
        j = i
        while j + 1 < n and s_sorted[j + 1] == s_sorted[i]:
            j += 1
        avg_rank = 0.5 * (i + j) + 1.0
        ranks[order[i : j + 1]] = avg_rank
        i = j + 1
    n_pos = float(len(pos))
    n_neg = float(len(neg))
    sum_pos = float(np.sum(ranks[y_true == 1]))
    return (sum_pos - n_pos * (n_pos + 1.0) / 2.0) / (n_pos * n_neg)


def dcg_at_k(gains: list[float], k: int = 10) -> float:
    return sum(g / math.log2(idx + 2.0) for idx, g in enumerate(gains[:k]))


def ndcg_at_k(returned_ids: list[str], gain_map: dict[str, float], pool_ids: list[str], k: int = 10) -> float:
    ideal = sorted((gain_map[d] for d in pool_ids), reverse=True)[:k]
    idcg = dcg_at_k(ideal, k)
    if idcg <= 0.0:
        return 1.0  # vacuous zero-gain topic (occurs on 7/50 Rule B top-100 topics (2 with 0 eligible docs, 5 with 0 relevant eligible docs); guarded)
    actual = [gain_map[d] for d in returned_ids[:k]]
    return dcg_at_k(actual, k) / idcg


def eq1_eq2_audit_additive(
    pool_ids: list[str],
    c_map: dict[str, float],
    m_map: dict[str, float],
    p_star: set[str],
    lam: float,
    k_out: int = 10,
) -> dict[str, Any]:
    """
    Exact same-center same-radius Eq.(1) (eta=0 realized ranking check) & Eq.(2) sufficient box check
    for s_d = c_d + lam * m_d with strict (-s_d, did) total order.
    """
    legal = sorted([d for d in pool_ids if d in p_star], key=lambda d: (-c_map[d], d))
    illegal = [d for d in pool_ids if d not in p_star]
    h = min(k_out, len(legal))
    target_prefix = legal[:h]
    target_set = set(target_prefix)

    # Realized top-k under s_d = c_d + lam * m_d
    s_map = {d: c_map[d] + lam * m_map[d] for d in pool_ids}
    realized = sorted(pool_ids, key=lambda d: (-s_map[d], d))[:k_out]
    offline_prefix_match = int(realized[:h] == target_prefix)

    # Eq.(1) exact realized order condition (m_0 = m_hat, eta = 0):
    # (a) Every (a in target_prefix, b in illegal) satisfies (s_a > s_b) or (s_a == s_b and a < b)
    # (b) Every (a_i, a_j) in target_prefix with i < j satisfies (s_{a_i} > s_{a_j}) or (s_{a_i} == s_{a_j} and a_i < a_j)
    # (c) Every (a in target_prefix, b in legal \ target_prefix) satisfies (s_a > s_b) or (s_a == s_b and a < b)
    def strictly_precedes(a: str, b: str) -> bool:
        return (s_map[a] > s_map[b]) or (s_map[a] == s_map[b] and a < b)

    eq1_ok = True
    for a in target_prefix:
        for b in illegal:
            if not strictly_precedes(a, b):
                eq1_ok = False
                break
        if not eq1_ok:
            break
    if eq1_ok:
        for i in range(h):
            for j in range(i + 1, h):
                if not strictly_precedes(target_prefix[i], target_prefix[j]):
                    eq1_ok = False
                    break
            if not eq1_ok:
                break
    if eq1_ok:
        non_target_legal = [d for d in legal[h:]]
        for a in target_prefix:
            for b in non_target_legal:
                if not strictly_precedes(a, b):
                    eq1_ok = False
                    break
            if not eq1_ok:
                break

    # Eq.(2) sufficient summary condition at eta = 0:
    # G = min_{a in P^*} m_a - max_{b not in P^*} m_b
    # W = max_{a in P^*} m_a - min_{a in P^*} m_a
    # ell = max_{b not in P^*} c_b - min_{a in target_prefix} c_a
    # delta = min_{i < j in target_prefix or (i in target, j in legal\target)} (c_i - c_j)
    # Sufficient: lam * G > ell AND lam * W < delta (strictly for h >= 2; if h <= 1 only lam * G > ell)
    if legal and illegal:
        G = min(m_map[d] for d in legal) - max(m_map[d] for d in illegal)
        W = max(m_map[d] for d in legal) - min(m_map[d] for d in legal)
        ell = max(c_map[d] for d in illegal) - min(c_map[d] for d in target_prefix) if target_prefix else -1e9
        c_gaps = []
        for i in range(h):
            for j in range(i + 1, len(legal)):
                c_gaps.append(c_map[legal[i]] - c_map[legal[j]])
        delta_c = min(c_gaps) if c_gaps else float("inf")
        eq2_ok = bool((lam * G > ell) and (lam * W < delta_c))
    else:
        G, W, ell, delta_c, eq2_ok = 0.0, 0.0, 0.0, 0.0, False

    return {
        "offline_prefix_match": offline_prefix_match,
        "eq1_pass": int(eq1_ok),
        "eq2_pass": int(eq2_ok),
        "eq1_matches_prefix": int(eq1_ok) == offline_prefix_match,
        "eq2_false_positive": int(eq2_ok) == 1 and int(eq1_ok) == 0,
        "G": G,
        "W": W,
    }


def evaluate_policy_on_topic(
    pool_ids: list[str],
    c_map: dict[str, float],
    p_star: set[str],
    qrel_map: dict[str, int],
    returned: list[str],
    survived_set: set[str],
    k_out: int = 10,
) -> dict[str, Any]:
    legal_sorted = sorted([d for d in pool_ids if d in p_star], key=lambda d: (-c_map[d], d))
    h = min(k_out, len(legal_sorted))
    target_prefix = legal_sorted[:h]
    target_set = set(target_prefix)
    ret = returned[:k_out]

    # Truth 1: fixed-denominator-h decomposition & L3 legal-pair inversions
    target_surv = sum(1 for d in target_prefix if d in survived_set) / h if h > 0 else 1.0
    target_rec = sum(1 for d in ret if d in target_set) / h if h > 0 else 1.0
    illegal_cnt = sum(1 for d in ret if d not in p_star)
    empty_cnt = max(0, h - len(ret))
    nontarget_legal_cnt = sum(1 for d in ret if (d in p_star and d not in target_set))
    exact_prefix = int(ret[:h] == target_prefix)
    full_clean_prefix = int(exact_prefix == 1 and illegal_cnt == 0)

    # Returned legal-pair inversions against frozen (-c_d, did) order
    ret_legal = [d for d in ret if d in p_star]
    n_pairs = 0
    n_inv = 0
    inv_examples = []
    for i in range(len(ret_legal)):
        for j in range(i + 1, len(ret_legal)):
            a, b = ret_legal[i], ret_legal[j]
            n_pairs += 1
            # True content order: a should precede b iff (-c_a, a) < (-c_b, b)
            if (-c_map[a], a) > (-c_map[b], b):
                n_inv += 1
                if len(inv_examples) < 2:
                    inv_examples.append((a, b, round(c_map[a], 4), round(c_map[b], 4)))
    inv_rate = (n_inv / n_pairs) if n_pairs > 0 else 0.0

    # Truth 2: Native 0-2 human qrels conditionalized graded utility nDCG@k_out
    lin_cond_gain = {d: (float(qrel_map[d]) if d in p_star else 0.0) for d in pool_ids}
    exp_cond_gain = {d: (float((2 ** qrel_map[d]) - 1) if d in p_star else 0.0) for d in pool_ids}
    raw_lin_gain = {d: float(qrel_map[d]) for d in pool_ids}

    ndcg_lin = ndcg_at_k(ret, lin_cond_gain, pool_ids, k=k_out)
    ndcg_exp = ndcg_at_k(ret, exp_cond_gain, pool_ids, k=k_out)
    ndcg_raw = ndcg_at_k(ret, raw_lin_gain, pool_ids, k=k_out)

    return {
        "h": h,
        "returned_slots": len(ret),
        "target_survival": target_surv,
        "target_recall": target_rec,
        "illegal_frac_h": illegal_cnt / h if h > 0 else 0.0,
        "empty_frac_h": empty_cnt / h if h > 0 else 0.0,
        "nontarget_legal_frac_h": nontarget_legal_cnt / h if h > 0 else 0.0,
        "exact_prefix_match": exact_prefix,
        "full_clean_prefix_match": full_clean_prefix,
        "legal_pairs": n_pairs,
        "legal_inversions": n_inv,
        "legal_inversion_rate": inv_rate,
        "ndcg_lin_cond": ndcg_lin,
        "ndcg_exp_cond": ndcg_exp,
        "ndcg_raw_uncond": ndcg_raw,
        "inv_examples": inv_examples,
    }


def aggregate_policy(per_topic: list[dict[str, Any]]) -> dict[str, Any]:
    n = len(per_topic)
    tot_pairs = sum(x["legal_pairs"] for x in per_topic)
    tot_inv = sum(x["legal_inversions"] for x in per_topic)
    macro_inv_topics = [x["legal_inversion_rate"] for x in per_topic if x["legal_pairs"] > 0]
    return {
        "n_topics": n,
        "returned_slots_mean": round(sum(x["returned_slots"] for x in per_topic) / n, 3),
        "target_survival": round(sum(x["target_survival"] for x in per_topic) / n, 4),
        "target_recall": round(sum(x["target_recall"] for x in per_topic) / n, 4),
        "illegal_frac_h": round(sum(x["illegal_frac_h"] for x in per_topic) / n, 4),
        "empty_frac_h": round(sum(x["empty_frac_h"] for x in per_topic) / n, 4),
        "nontarget_legal_frac_h": round(sum(x["nontarget_legal_frac_h"] for x in per_topic) / n, 4),
        "exact_prefix_hits": sum(x["exact_prefix_match"] for x in per_topic),
        "exact_prefix_rate": round(sum(x["exact_prefix_match"] for x in per_topic) / n, 4),
        "full_clean_prefix_hits": sum(x["full_clean_prefix_match"] for x in per_topic),
        "legal_inversions_total": tot_inv,
        "legal_pairs_total": tot_pairs,
        "legal_inversion_micro": round(tot_inv / tot_pairs, 4) if tot_pairs > 0 else 0.0,
        "legal_inversion_macro": round(sum(macro_inv_topics) / len(macro_inv_topics), 4) if macro_inv_topics else 0.0,
        "ndcg10_lin_cond": round(sum(x["ndcg_lin_cond"] for x in per_topic) / n, 4),
        "ndcg10_exp_cond": round(sum(x["ndcg_exp_cond"] for x in per_topic) / n, 4),
        "ndcg10_raw_uncond": round(sum(x["ndcg_raw_uncond"] for x in per_topic) / n, 4),
    }


def paired_ndcg_comparison(a_vals: list[float], b_vals: list[float], seed: int = 20261207) -> dict[str, Any]:
    a = np.array(a_vals, dtype=np.float64)
    b = np.array(b_vals, dtype=np.float64)
    diffs = a - b
    mean_d = float(np.mean(diffs))
    rng = np.random.default_rng(seed)
    n = len(diffs)
    boots = np.mean(diffs[rng.integers(0, n, size=(10000, n))], axis=1)
    lo, hi = float(np.quantile(boots, 0.025)), float(np.quantile(boots, 0.975))
    nonzero = diffs[np.abs(diffs) > 1e-12]
    if len(nonzero) >= 1:
        stat = wilcoxon(nonzero)
        pval = float(stat.pvalue)
    else:
        pval = 1.0
    return {
        "mean_delta": round(mean_d, 4),
        "boot_95_ci": [round(lo, 4), round(hi, 4)],
        "wilcoxon_p": round(pval, 6),
        "a_wins": int(np.sum(diffs > 1e-12)),
        "b_wins": int(np.sum(diffs < -1e-12)),
        "ties": int(np.sum(np.abs(diffs) <= 1e-12)),
    }


def run_rule_suite(
    rule_name: str,
    queries: list[dict[str, Any]],
    pools: dict[str, list[str]],
    qrels: dict[str, dict[str, int]],
    c_scores_by_q: dict[str, dict[str, float]],
    p_star_by_q: dict[str, set[str]],
    soft_score_by_q: dict[str, dict[str, float]],
    alt_soft_by_q: dict[str, dict[str, float]] | None = None,
    alt_label: str = "Follow_m_Max",
    k_out: int = 10,
) -> dict[str, Any]:
    """Run all policies on a given eligibility rule under strict LOO soft predictions."""
    policy_names: list[str] = [
        "ExactFilter_Ref",
        "ContentOnly_lam0",
        "HardThresh_tau0.30",
        "HardThresh_tau0.40",
        "HardThresh_tau0.50",
        "HardThresh_tau0.65",
        "HardThresh_tau0.80",
        "Additive_lam0.10",
        "Additive_lam0.15",
        "Additive_lam0.25",
        "Additive_lam0.40",
        "Additive_lam0.60",
        "Capped_lam0.25_cap0.65",
        "Capped_lam0.40_cap0.65",
    ]
    if alt_soft_by_q is not None:
        policy_names += [
            f"{alt_label}_HardThresh_tau0.40",
            f"{alt_label}_HardThresh_tau0.50",
            f"{alt_label}_Additive_lam0.15",
            f"{alt_label}_Additive_lam0.25",
            f"{alt_label}_Capped_lam0.25_cap0.65",
        ]

    per_policy: dict[str, list[dict[str, Any]]] = {p: [] for p in policy_names}
    eq_audits = {"total_additive_runs": 0, "eq1_exact_parity": 0, "eq2_false_positives": 0, "eq1_pass_eq2_fail": 0}
    aurocs = []

    for q in queries:
        qid = q["_id"]
        pool_ids = pools[qid]
        c_map = c_scores_by_q[qid]
        p_star = p_star_by_q[qid]
        m_map = soft_score_by_q[qid]
        qrel_map = qrels[qid]

        y_bin = np.array([1 if d in p_star else 0 for d in pool_ids], dtype=np.int32)
        s_arr = np.array([m_map[d] for d in pool_ids], dtype=np.float64)
        au = auroc_exact(y_bin, s_arr)
        if not math.isnan(au):
            aurocs.append(au)

        # 1. Exact filter reference
        exact_ret = sorted([d for d in pool_ids if d in p_star], key=lambda d: (-c_map[d], d))[:k_out]
        per_policy["ExactFilter_Ref"].append(
            evaluate_policy_on_topic(pool_ids, c_map, p_star, qrel_map, exact_ret, p_star, k_out)
        )

        # 2. Content-only baseline
        content_ret = sorted(pool_ids, key=lambda d: (-c_map[d], d))[:k_out]
        per_policy["ContentOnly_lam0"].append(
            evaluate_policy_on_topic(pool_ids, c_map, p_star, qrel_map, content_ret, set(pool_ids), k_out)
        )

        # 3. Hard threshold sweep
        for tau in (0.30, 0.40, 0.50, 0.65, 0.80):
            surv = {d for d in pool_ids if m_map[d] >= tau}
            ret = sorted(surv, key=lambda d: (-c_map[d], d))[:k_out]
            per_policy[f"HardThresh_tau{tau:.2f}"].append(
                evaluate_policy_on_topic(pool_ids, c_map, p_star, qrel_map, ret, surv, k_out)
            )

        # 4. Linear additive fusion sweep + Eq.(1)-(2) certificate audit
        for lam in (0.10, 0.15, 0.25, 0.40, 0.60):
            ret = sorted(pool_ids, key=lambda d: (-(c_map[d] + lam * m_map[d]), d))[:k_out]
            per_policy[f"Additive_lam{lam:.2f}"].append(
                evaluate_policy_on_topic(pool_ids, c_map, p_star, qrel_map, ret, set(pool_ids), k_out)
            )
            eq_res = eq1_eq2_audit_additive(pool_ids, c_map, m_map, p_star, lam, k_out)
            eq_audits["total_additive_runs"] += 1
            eq_audits["eq1_exact_parity"] += int(eq_res["eq1_matches_prefix"])
            eq_audits["eq2_false_positives"] += int(eq_res["eq2_false_positive"])
            if eq_res["eq1_pass"] == 1 and eq_res["eq2_pass"] == 0:
                eq_audits["eq1_pass_eq2_fail"] += 1

        # 5. Capped additive fusion (pre-registered §4.2.2(2) interpolation)
        for lam in (0.25, 0.40):
            cap = 0.65
            ret = sorted(pool_ids, key=lambda d: (-(c_map[d] + lam * min(m_map[d], cap)), d))[:k_out]
            per_policy[f"Capped_lam{lam:.2f}_cap0.65"].append(
                evaluate_policy_on_topic(pool_ids, c_map, p_star, qrel_map, ret, set(pool_ids), k_out)
            )

        # 6. Multi-branch Follow_m max-of-concepts policies (Rule B)
        if alt_soft_by_q is not None:
            am = alt_soft_by_q[qid]
            for tau in (0.40, 0.50):
                surv = {d for d in pool_ids if am[d] >= tau}
                ret = sorted(surv, key=lambda d: (-c_map[d], d))[:k_out]
                per_policy[f"{alt_label}_HardThresh_tau{tau:.2f}"].append(
                    evaluate_policy_on_topic(pool_ids, c_map, p_star, qrel_map, ret, surv, k_out)
                )
            for lam in (0.15, 0.25):
                ret = sorted(pool_ids, key=lambda d: (-(c_map[d] + lam * am[d]), d))[:k_out]
                per_policy[f"{alt_label}_Additive_lam{lam:.2f}"].append(
                    evaluate_policy_on_topic(pool_ids, c_map, p_star, qrel_map, ret, set(pool_ids), k_out)
                )
            ret = sorted(pool_ids, key=lambda d: (-(c_map[d] + 0.25 * min(am[d], 0.65)), d))[:k_out]
            per_policy[f"{alt_label}_Capped_lam0.25_cap0.65"].append(
                evaluate_policy_on_topic(pool_ids, c_map, p_star, qrel_map, ret, set(pool_ids), k_out)
            )

    summary_table = {p: aggregate_policy(rows) for p, rows in per_policy.items()}

    # Key paired nDCG@10 comparisons (50 independent topics)
    def get_ndcg_lin(p: str) -> list[float]:
        return [x["ndcg_lin_cond"] for x in per_policy[p]]

    def get_ndcg_exp(p: str) -> list[float]:
        return [x["ndcg_exp_cond"] for x in per_policy[p]]

    comparisons = {
        "ExactFilter_minus_ContentOnly_lin": paired_ndcg_comparison(get_ndcg_lin("ExactFilter_Ref"), get_ndcg_lin("ContentOnly_lam0")),
        "Additive0.15_minus_ContentOnly_lin": paired_ndcg_comparison(get_ndcg_lin("Additive_lam0.15"), get_ndcg_lin("ContentOnly_lam0")),
        "Additive0.25_minus_HardThresh0.50_lin": paired_ndcg_comparison(get_ndcg_lin("Additive_lam0.25"), get_ndcg_lin("HardThresh_tau0.50")),
        "Additive0.25_minus_HardThresh0.50_exp": paired_ndcg_comparison(get_ndcg_exp("Additive_lam0.25"), get_ndcg_exp("HardThresh_tau0.50")),
        "Capped0.25_minus_Additive0.25_lin": paired_ndcg_comparison(get_ndcg_lin("Capped_lam0.25_cap0.65"), get_ndcg_lin("Additive_lam0.25")),
        "ExactFilter_minus_Additive0.25_lin": paired_ndcg_comparison(get_ndcg_lin("ExactFilter_Ref"), get_ndcg_lin("Additive_lam0.25")),
    }
    if alt_soft_by_q is not None:
        comparisons[f"{alt_label}_Add0.25_minus_SingleVec_Add0.25_lin"] = paired_ndcg_comparison(
            get_ndcg_lin(f"{alt_label}_Additive_lam0.25"), get_ndcg_lin("Additive_lam0.25")
        )
        comparisons[f"{alt_label}_Hard0.50_minus_SingleVec_Hard0.50_lin"] = paired_ndcg_comparison(
            get_ndcg_lin(f"{alt_label}_HardThresh_tau0.50"), get_ndcg_lin("HardThresh_tau0.50")
        )

    # Check Spearman correlation between legal inversions and conditional nDCG loss (Exact - Additive0.25)
    inv_counts = [x["legal_inversions"] for x in per_policy["Additive_lam0.25"]]
    ndcg_loss = [
        e["ndcg_lin_cond"] - a["ndcg_lin_cond"]
        for e, a in zip(per_policy["ExactFilter_Ref"], per_policy["Additive_lam0.25"])
    ]
    rho, p_rho = spearmanr(inv_counts, ndcg_loss)

    return {
        "rule_name": rule_name,
        "predictor_auroc_mean": round(float(np.mean(aurocs)), 4) if aurocs else None,
        "predictor_auroc_min_max": [round(float(np.min(aurocs)), 4), round(float(np.max(aurocs)), 4)] if aurocs else None,
        "eq1_eq2_certificate_audit": eq_audits,
        "policies": summary_table,
        "paired_ndcg10_comparisons": comparisons,
        "spearman_inversions_vs_ndcg_loss_at_lam0.25": {
            "rho": round(float(rho), 4) if not math.isnan(rho) else None,
            "p_value": round(float(p_rho), 6) if not math.isnan(p_rho) else None,
        },
    }


def main() -> None:
    global DATA_DIR, MANIFEST_PATH, OUT_DIR, CACHE_DIR
    parser = argparse.ArgumentParser(description="TREC-COVID Round-5 bi-encoder + 66k BM25 evaluation runner.")
    parser.add_argument("--data-dir", type=Path, required=True, help="Extracted BEIR TREC-COVID directory (queries.jsonl, corpus.jsonl, qrels/test.tsv)")
    parser.add_argument("--manifest", type=Path, required=True, help="JSON manifest listing ONNX bi-encoder model paths/IDs")
    parser.add_argument("--out-dir", type=Path, required=True, help="Output directory for JSON report")
    parser.add_argument("--cache-dir", type=Path, default=Path("./trec_covid_cache"), help="Embedding cache directory")
    parser.add_argument("--export-top100-pool", type=Path, default=None, help="Optional path to export TrecCovidFrozenBM25Top100@v1 JSON pool")
    args = parser.parse_args()
    DATA_DIR = args.data_dir
    MANIFEST_PATH = args.manifest
    OUT_DIR = args.out_dir
    CACHE_DIR = args.cache_dir

    t_start = time.time()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))

    print("Loading TREC-COVID official BEIR archive...", flush=True)
    queries, qrels, docs = load_trec_covid()
    pools_top100, bm25_all_scores = build_qrel_blind_bm25_pools(queries, qrels, docs, pool_size=100)

    unique_pool_ids = sorted({did for pids in pools_top100.values() for did in pids})
    # Compute eligibility labels on all judged docs
    pubmed_eligible: set[str] = {
        did for did, d in docs.items() if ((d.get("metadata") or {}).get("pubmed_id") or "").strip() != ""
    }
    clin_hits_count: dict[str, int] = {}
    clin_eligible: set[str] = set()
    for did, d in docs.items():
        txt = doc_text(d, max_chars=2400)
        hits = sum(1 for _, _, pat in CLIN_CONCEPTS if pat.search(txt))
        clin_hits_count[did] = hits
        if hits >= 1:
            clin_eligible.add(did)

    if args.export_top100_pool is not None:
        frozen_pool = {
            "schema_version": "TrecCovidFrozenBM25Top100@v1",
            "source_archive_sha256": "120f42a7864d2214234537733c0d2c6684e42fdfafff2c5eacf98afca6656aa0",
            "queries": [
                {
                    "_id": q["_id"],
                    "query_text": ((q.get("text") or "") + " " + ((q.get("metadata") or {}).get("query") or "")).strip(),
                }
                for q in queries
            ],
            "pools_top100": pools_top100,
            "qrels": {qid: {did: qrels[qid][did] for did in pids} for qid, pids in pools_top100.items()},
            "docs": {
                did: {
                    "title": (docs[did].get("title") or "").strip(),
                    "text": (docs[did].get("text") or "").strip(),
                    "pubmed_eligible": did in pubmed_eligible,
                    "clin_hits": int(clin_hits_count[did]),
                    "clin_eligible": did in clin_eligible,
                }
                for did in unique_pool_ids
            },
        }
        args.export_top100_pool.parent.mkdir(parents=True, exist_ok=True)
        args.export_top100_pool.write_text(json.dumps(frozen_pool, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"Exported frozen BM25 top-100 pool ({len(unique_pool_ids)} docs) -> {args.export_top100_pool}", flush=True)

    # Diagnostic pool coverage stats
    pool_clin_multi = sum(1 for did in unique_pool_ids if clin_hits_count[did] >= 2)
    pool_clin_any = sum(1 for did in unique_pool_ids if clin_hits_count[did] >= 1)
    pool_pubmed = sum(1 for did in unique_pool_ids if did in pubmed_eligible)
    tot_pos2_all = sum(1 for qd in qrels.values() for s in qd.values() if s == 2)
    tot_pos2_pool = sum(1 for qid, pids in pools_top100.items() for did in pids if qrels[qid][did] == 2)
    print(
        f"TREC-COVID: 50 topics, {len(docs)} total judged docs, {len(unique_pool_ids)} unique BM25@100 pool docs "
        f"(PubMed={pool_pubmed}, ClinOR={pool_clin_any}, ClinMulti>=2={pool_clin_multi}, "
        f"score=2 in pool={tot_pos2_pool}/{tot_pos2_all})",
        flush=True,
    )

    # Build Rule A and Rule B P_q^* sets per topic on top-100 pool (and full judged pool for BM25)
    p_star_pubmed_pool = {q["_id"]: {d for d in pools_top100[q["_id"]] if d in pubmed_eligible} for q in queries}
    p_star_clin_pool = {q["_id"]: {d for d in pools_top100[q["_id"]] if d in clin_eligible} for q in queries}

    query_texts = [
        ((q.get("text") or "") + " " + ((q.get("metadata") or {}).get("query") or "")).strip()
        for q in queries
    ]
    extra_texts = [
        # Index 0: SingleVec composite clinical-evidence OR text
        " ".join(desc for _, desc, _ in CLIN_CONCEPTS),
        # Indices 1..4: Individual concept texts for Follow_m max-of-4-branches
        *[desc for _, desc, _ in CLIN_CONCEPTS],
    ]

    # Precompute doc -> topics membership for strict document-disjoint LOO
    doc_to_qids: dict[str, set[str]] = defaultdict(set)
    for q in queries:
        for did in pools_top100[q["_id"]]:
            doc_to_qids[did].add(q["_id"])

    encoder_results: dict[str, Any] = {}
    for enc_name in ["BAAI/bge-large-en-v1.5", "BAAI/bge-base-en-v1.5", "thenlper/gte-base"]:
        print(f"\n=== Running TREC-COVID with frozen {enc_name} ===", flush=True)
        d_vecs, q_vecs, e_vecs = encode_with_cache(
            enc_name, unique_pool_ids, docs, query_texts, extra_texts, manifest, threads=8
        )
        # Content scores c_d(q, d)
        c_scores_by_q: dict[str, dict[str, float]] = {}
        for idx, q in enumerate(queries):
            qid = q["_id"]
            qv = q_vecs[idx]
            c_scores_by_q[qid] = {did: float(np.dot(qv, d_vecs[did])) for did in pools_top100[qid]}

        # Rule A: Strict document-disjoint LOO L2-logistic soft predictor for PubMed metadata
        X_all = np.vstack([d_vecs[did] for did in unique_pool_ids]).astype(np.float64)
        y_pm_all = np.array([1.0 if did in pubmed_eligible else 0.0 for did in unique_pool_ids], dtype=np.float64)
        did_to_idx = {did: i for i, did in enumerate(unique_pool_ids)}

        # Precompute Rule B raw cosine scores (SingleVec composite + 4 individual branches)
        u_or = e_vecs[0].astype(np.float64)
        u_branches = e_vecs[1:5].astype(np.float64)
        raw_sv_all = X_all @ u_or
        raw_br_all = X_all @ u_branches.T  # (N_unique, 4)
        # Query-side calibration for Follow_m: all branches are unit-norm single concepts => uniform alpha_j=0
        raw_fm_all = np.max(raw_br_all, axis=1)
        y_cl_all = np.array([1.0 if did in clin_eligible else 0.0 for did in unique_pool_ids], dtype=np.float64)

        # Correlation between multi-concept hit count |S cap T_d| and raw score among eligible docs
        el_idx = [i for i, did in enumerate(unique_pool_ids) if did in clin_eligible]
        el_hits = np.array([clin_hits_count[unique_pool_ids[i]] for i in el_idx], dtype=np.float64)
        rho_sv_hits = float(spearmanr(raw_sv_all[el_idx], el_hits).statistic)
        rho_fm_hits = float(spearmanr(raw_fm_all[el_idx], el_hits).statistic)

        soft_pubmed_by_q: dict[str, dict[str, float]] = {}
        soft_clin_sv_by_q: dict[str, dict[str, float]] = {}
        soft_clin_fm_by_q: dict[str, dict[str, float]] = {}

        # Strict document-disjoint LOO: exclude ALL docs appearing in held-out topic qid from training fold!
        for q in queries:
            qid = q["_id"]
            held_set = set(pools_top100[qid])
            train_mask = np.array([did not in held_set for did in unique_pool_ids], dtype=bool)
            held_indices = [did_to_idx[did] for did in pools_top100[qid]]

            # Rule A: linear logistic probe on frozen v_d (training fold disjoint from held_set)
            w_pm, b_pm = fit_l2_logistic(X_all[train_mask], y_pm_all[train_mask], reg_c=2.0)
            z_pm = np.clip(X_all[held_indices] @ w_pm + b_pm, -30.0, 30.0)
            p_pm = 1.0 / (1.0 + np.exp(-z_pm))
            soft_pubmed_by_q[qid] = {did: float(p) for did, p in zip(pools_top100[qid], p_pm)}

            # Rule B SingleVec: 1D monotone Platt calibration strictly on train_mask
            mu_s, sd_s, a_s, b_s = fit_1d_platt(raw_sv_all[train_mask], y_cl_all[train_mask])
            p_sv = apply_1d_platt(raw_sv_all[held_indices], mu_s, sd_s, a_s, b_s)
            soft_clin_sv_by_q[qid] = {did: float(p) for did, p in zip(pools_top100[qid], p_sv)}

            # Rule B Follow_m max-of-4-concepts: 1D monotone Platt calibration strictly on train_mask
            mu_f, sd_f, a_f, b_f = fit_1d_platt(raw_fm_all[train_mask], y_cl_all[train_mask])
            p_fm = apply_1d_platt(raw_fm_all[held_indices], mu_f, sd_f, a_f, b_f)
            soft_clin_fm_by_q[qid] = {did: float(p) for did, p in zip(pools_top100[qid], p_fm)}

        rule_a_res = run_rule_suite(
            "RuleA_PubMed_PeerReviewed_Metadata",
            queries,
            pools_top100,
            qrels,
            c_scores_by_q,
            p_star_pubmed_pool,
            soft_pubmed_by_q,
            k_out=10,
        )
        rule_b_res = run_rule_suite(
            "RuleB_ClinEvidence_OR_4Concept",
            queries,
            pools_top100,
            qrels,
            c_scores_by_q,
            p_star_clin_pool,
            soft_clin_sv_by_q,
            alt_soft_by_q=soft_clin_fm_by_q,
            alt_label="Follow_m_Max4",
            k_out=10,
        )
        rule_b_res["multi_hit_bias_spearman_in_eligible"] = {
            "single_vec_rho": round(rho_sv_hits, 4),
            "follow_m_max4_rho": round(rho_fm_hits, 4),
            "bias_reduced_by_follow_m": bool(rho_fm_hits < rho_sv_hits),
        }

        encoder_results[enc_name] = {
            "rule_a_pubmed_metadata": rule_a_res,
            "rule_b_clin_or_4concept": rule_b_res,
        }
        print(
            f"  [{enc_name}] RuleA AUROC={rule_a_res['predictor_auroc_mean']} "
            f"Eq1Parity={rule_a_res['eq1_eq2_certificate_audit']['eq1_exact_parity']}/{rule_a_res['eq1_eq2_certificate_audit']['total_additive_runs']} "
            f"ExactFilter nDCG10={rule_a_res['policies']['ExactFilter_Ref']['ndcg10_lin_cond']} "
            f"ContentOnly={rule_a_res['policies']['ContentOnly_lam0']['ndcg10_lin_cond']} "
            f"Add0.25={rule_a_res['policies']['Additive_lam0.25']['ndcg10_lin_cond']} "
            f"Hard0.50={rule_a_res['policies']['HardThresh_tau0.50']['ndcg10_lin_cond']}",
            flush=True,
        )
        print(
            f"  [{enc_name}] RuleB AUROC={rule_b_res['predictor_auroc_mean']} "
            f"MultiHitRho SV={rho_sv_hits:.4f} vs FM={rho_fm_hits:.4f} "
            f"ExactFilter nDCG10={rule_b_res['policies']['ExactFilter_Ref']['ndcg10_lin_cond']} "
            f"Add0.25={rule_b_res['policies']['Additive_lam0.25']['ndcg10_lin_cond']} "
            f"FM_Add0.25={rule_b_res['policies']['Follow_m_Max4_Additive_lam0.25']['ndcg10_lin_cond']}",
            flush=True,
        )

    # Full-qrels BM25Okapi cross-check across ALL 66,334 judged query-doc pairs (zero pool truncation!)
    print("\n=== Running Full-Qrels BM25Okapi Cross-Check (ALL 66,334 judged pairs) ===", flush=True)
    full_pools = {q["_id"]: sorted(qrels[q["_id"]].keys()) for q in queries}
    p_star_pubmed_full = {q["_id"]: {d for d in full_pools[q["_id"]] if d in pubmed_eligible} for q in queries}
    p_star_clin_full = {q["_id"]: {d for d in full_pools[q["_id"]] if d in clin_eligible} for q in queries}

    bm25_full_summary: dict[str, Any] = {}
    for label, pstar_map in [("RuleA_PubMed_Full66k", p_star_pubmed_full), ("RuleB_ClinOR_Full66k", p_star_clin_full)]:
        exact_rows, content_rows = [], []
        for q in queries:
            qid = q["_id"]
            pids = full_pools[qid]
            cmap = bm25_all_scores[qid]
            ps = pstar_map[qid]
            ex = sorted([d for d in pids if d in ps], key=lambda d: (-cmap[d], d))[:10]
            co = sorted(pids, key=lambda d: (-cmap[d], d))[:10]
            exact_rows.append(evaluate_policy_on_topic(pids, cmap, ps, qrels[qid], ex, ps, 10))
            content_rows.append(evaluate_policy_on_topic(pids, cmap, ps, qrels[qid], co, set(pids), 10))
        bm25_full_summary[label] = {
            "ExactFilter_Ref": aggregate_policy(exact_rows),
            "ContentOnly_lam0": aggregate_policy(content_rows),
            "ExactFilter_minus_ContentOnly_lin": paired_ndcg_comparison(
                [x["ndcg_lin_cond"] for x in exact_rows], [x["ndcg_lin_cond"] for x in content_rows]
            ),
        }

    report = {
        "schema_version": "Paper1TrecCovidBiEncoder@v1",
        "runtime_seconds": round(time.time() - t_start, 2),
        "dataset_provenance": {
            "archive_sha256": "120f42a7864d2214234537733c0d2c6684e42fdfafff2c5eacf98afca6656aa0",
            "n_topics": len(queries),
            "total_judged_pairs_valid": sum(len(v) for v in qrels.values()),
            "total_unique_judged_docs": len(docs),
            "qrel_blind_bm25_top100_unique_docs": len(unique_pool_ids),
            "pool_pubmed_eligible_docs": pool_pubmed,
            "pool_clin_or_eligible_docs": pool_clin_any,
            "pool_clin_or_multi_hit_ge2_docs": pool_clin_multi,
            "score2_pairs_in_bm25_top100": f"{tot_pos2_pool}/{tot_pos2_all}",
        },
        "encoders": encoder_results,
        "bm25_full_66k_qrels_crosscheck": bm25_full_summary,
    }
    out_file = OUT_DIR / "trec_covid_phase28b_report.json"
    out_file.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"\nDONE! Saved TREC-COVID bi-encoder + 66k BM25 report -> {out_file} ({report['runtime_seconds']}s)", flush=True)


if __name__ == "__main__":
    main()
