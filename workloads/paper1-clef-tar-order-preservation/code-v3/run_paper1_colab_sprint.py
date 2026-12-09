#!/usr/bin/env python3
"""
Paper 1 Final Sprint (Google Colab GPU): Biomedical Dual-Encoder (MedCPT) & Nonlinear Cross-Encoder (bge-reranker-large)
on CLEF 2017 TAR v3 (24 audited reviews, N=3,134) + External TREC-COVID (50 topics, 0-2 human qrels).

Protocol-identical to run_paper1_v3.py and run_trec_covid_28b.py:
  - Strict 24-fold LOO Platt calibration + TRUE nested 23-fold inner LOO for hard thresholds (C2, C3-Hard).
  - Strict document-disjoint LOO on TREC-COVID Rule A (PubMed metadata) & Rule B (ClinOR 4-concept disjunction).
  - Exact Eq.(1)-(2) realized & robust LOO certificate audits (with true capped radius eta_cap_pre).
  - Length-sorted dynamic GPU batching (bf16/fp16) + OOM batch auto-halving + resumable checkpoints (--checkpoint-dir).
  - Local --smoke-test mode exercises 100% of data loading, nested LOO, certificates, and schema without GPU/downloads.
"""

from __future__ import annotations

import argparse
import gc
import hashlib
import json
import math
import os
import platform
import re
import time
from pathlib import Path
from typing import Any

import numpy as np
from scipy.optimize import minimize
from scipy.stats import beta as beta_dist
from scipy.stats import binomtest, kendalltau, spearmanr, wilcoxon
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.metrics import roc_auc_score

TOP_H = 10
DEFAULT_LAMBDA = 0.20
CAPPED_LAMBDA = 0.50
CAPPED_TAU = 0.55
SEED = 20261208

MEDCPT_QUERY_MODEL = "ncbi/MedCPT-Query-Encoder"
MEDCPT_ARTICLE_MODEL = "ncbi/MedCPT-Article-Encoder"
CROSS_ENCODER_MODEL = "BAAI/bge-reranker-large"

CLIN_CONCEPTS: list[tuple[str, str]] = [
    ("rct", "randomized controlled clinical trial placebo double-blind intervention"),
    ("cohort_obs", "prospective or retrospective cohort observational longitudinal clinical study"),
    ("case_series", "case-control study case series clinical case report cross-sectional survey"),
    ("sys_review", "systematic review meta-analysis pooled clinical evidence synthesis"),
]


# ---------------------------------------------------------------------------
# Shared exact statistics & ranking helpers (aligned with run_paper1_v3.py)
# ---------------------------------------------------------------------------

def wilson_ci_95(k: int, n: int) -> list[float]:
    if n <= 0:
        return [0.0, 0.0]
    z = 1.959963984540054
    p = k / n
    denom = 1.0 + z * z / n
    center = (p + z * z / (2.0 * n)) / denom
    half = (z / denom) * math.sqrt(p * (1.0 - p) / n + z * z / (4.0 * n * n))
    return [round(max(0.0, center - half), 6), round(min(1.0, center + half), 6)]


def paired_mcnemar_and_nw(left: list[int], right: list[int]) -> dict[str, Any]:
    n = len(left)
    n11 = sum(1 for a, b in zip(left, right) if a == 1 and b == 1)
    n10 = sum(1 for a, b in zip(left, right) if a == 1 and b == 0)
    n01 = sum(1 for a, b in zip(left, right) if a == 0 and b == 1)
    n00 = sum(1 for a, b in zip(left, right) if a == 0 and b == 0)
    disc = n10 + n01
    pval = float(binomtest(min(n10, n01), disc, 0.5, alternative="two-sided").pvalue) if disc > 0 else 1.0
    p1 = (n11 + n10) / n
    p2 = (n11 + n01) / n
    l1, u1 = wilson_ci_95(n11 + n10, n)
    l2, u2 = wilson_ci_95(n11 + n01, n)
    denom = math.sqrt((n11 + n10) * (n01 + n00) * (n11 + n01) * (n10 + n00))
    if denom > 0.0:
        phi = max(0.0, (n11 * n00 - n10 * n01 - n / 2.0)) / denom if (n11 * n00 - n10 * n01) > 0 else (n11 * n00 - n10 * n01) / denom
    else:
        phi = 0.0
    delta = p1 - p2
    dl = math.sqrt(max(0.0, (p1 - l1) ** 2 - 2.0 * phi * (p1 - l1) * (u2 - p2) + (u2 - p2) ** 2))
    du = math.sqrt(max(0.0, (p2 - l2) ** 2 - 2.0 * phi * (p2 - l2) * (u1 - p1) + (u1 - p1) ** 2))
    return {
        "n_pairs": n,
        "left_successes": n11 + n10,
        "right_successes": n11 + n01,
        "diff_rate": round(delta, 6),
        "mcnemar_exact_two_sided_p": round(pval, 8),
        "newcombe_wilson_paired_ci_95": [round(max(-1.0, delta - dl), 6), round(min(1.0, delta + du), 6)],
    }


def rank_indices(scores: np.ndarray, pmids_int: list[int], mask: np.ndarray | None = None) -> list[int]:
    idxs = range(len(pmids_int)) if mask is None else np.flatnonzero(mask).tolist()
    return sorted(idxs, key=lambda i: (-float(scores[i]), pmids_int[i]))


def rbo_at_k(list_a: list[int], list_b: list[int], p: float = 0.85, k: int = 10) -> float:
    sa, sb = set(), set()
    acc = 0.0
    for d in range(1, k + 1):
        if d <= len(list_a):
            sa.add(list_a[d - 1])
        if d <= len(list_b):
            sb.add(list_b[d - 1])
        acc += (p ** (d - 1)) * (len(sa & sb) / d)
    norm = (1.0 - p) * sum(p ** (d - 1) for d in range(1, k + 1))
    return float(((1.0 - p) * acc) / norm) if norm > 0 else 1.0


def ndcg_binary(returned: list[int], pos_set: set[int], k: int = 10) -> float:
    if not pos_set:
        return 1.0
    idcg = sum(1.0 / math.log2(r + 2.0) for r in range(min(k, len(pos_set))))
    dcg = sum((1.0 / math.log2(r + 2.0)) for r, di in enumerate(returned[:k]) if di in pos_set)
    return (dcg / idcg) if idcg > 0 else 1.0


def evaluate_clef_ranking(
    c: np.ndarray,
    rank_scores: np.ndarray,
    legal_mask: np.ndarray,
    qrel_pos_set: set[int],
    pmids_int: list[int],
    h: int = TOP_H,
    survived_mask: np.ndarray | None = None,
) -> dict[str, Any]:
    legal_sorted = rank_indices(c, pmids_int, legal_mask)
    legal_rank_of = {idx: r for r, idx in enumerate(legal_sorted)}
    n_legal = len(legal_sorted)
    h_eff = min(h, n_legal)
    target_h = legal_sorted[:h_eff]
    target_set = set(target_h)

    if survived_mask is None:
        surv_set = set(range(len(pmids_int)))
        ranked_all = rank_indices(rank_scores, pmids_int)
        returned = ranked_all[:h_eff]
        full_list_exact = int(ranked_all[:n_legal] == legal_sorted)
    else:
        surv_set = set(np.flatnonzero(survived_mask).tolist())
        ranked_all = rank_indices(rank_scores, pmids_int, survived_mask)
        returned = ranked_all[:h_eff]
        full_list_exact = int(ranked_all == legal_sorted)

    l1_surv = sum(1 for i in target_h if i in surv_set) / h_eff
    l1_ret = sum(1 for i in returned if i in target_set) / h_eff
    l2_illegal = sum(1 for i in returned if not bool(legal_mask[i])) / h_eff
    unfilled = (h_eff - len(returned)) / h_eff
    l23_exact = int(returned == target_h)
    rbo10 = rbo_at_k(returned, target_h, p=0.85, k=h_eff)

    human_cond_pos_set = {i for i in qrel_pos_set if bool(legal_mask[i])}
    human_ndcg10 = ndcg_binary(returned, qrel_pos_set, k=h_eff)
    human_cond_ndcg10 = ndcg_binary(returned, human_cond_pos_set, k=h_eff)

    returned_legal = [i for i in returned if bool(legal_mask[i])]
    inv_pairs = 0
    tot_pairs = 0
    for a_pos in range(len(returned_legal)):
        for b_pos in range(a_pos + 1, len(returned_legal)):
            tot_pairs += 1
            if legal_rank_of[returned_legal[a_pos]] > legal_rank_of[returned_legal[b_pos]]:
                inv_pairs += 1
    inv_rate = (inv_pairs / tot_pairs) if tot_pairs > 0 else 0.0
    if len(returned_legal) >= 2:
        tau_val, _ = kendalltau([legal_rank_of[i] for i in returned_legal], list(range(len(returned_legal))))
        kendall_ret = float(tau_val) if np.isfinite(tau_val) else 1.0
    else:
        kendall_ret = 1.0

    return {
        "l1_surv": l1_surv,
        "l1_ret": l1_ret,
        "l2_illegal": l2_illegal,
        "unfilled": unfilled,
        "l23_exact": l23_exact,
        "full_list_exact": full_list_exact,
        "rbo10": rbo10,
        "inv_pairs": inv_pairs,
        "tot_pairs": tot_pairs,
        "inv_rate": inv_rate,
        "kendall_ret": kendall_ret,
        "human_ndcg10": human_ndcg10,
        "human_cond_ndcg10": human_cond_ndcg10,
    }


def agg_clef_evals(evals: list[dict[str, Any]], include_ci: bool = True) -> dict[str, Any]:
    n = len(evals)
    tot_inv = sum(e["inv_pairs"] for e in evals)
    tot_pairs = sum(e["tot_pairs"] for e in evals)
    ex = sum(e["l23_exact"] for e in evals)
    fl = sum(e["full_list_exact"] for e in evals)
    out: dict[str, Any] = {
        "l1_surv_mean": round(float(np.mean([e["l1_surv"] for e in evals])), 6),
        "l1_ret_mean": round(float(np.mean([e["l1_ret"] for e in evals])), 6),
        "l2_illegal_mean": round(float(np.mean([e["l2_illegal"] for e in evals])), 6),
        "unfilled_mean": round(float(np.mean([e["unfilled"] for e in evals])), 6),
        "l23_exact_count": ex,
        "l23_exact_rate": round(ex / n, 6),
        "full_list_exact_count": fl,
        "full_list_exact_rate": round(fl / n, 6),
        "rbo10_mean": round(float(np.mean([e["rbo10"] for e in evals])), 6),
        "l3_inv_macro": round(float(np.mean([e["inv_rate"] for e in evals])), 6),
        "l3_inv_micro": round((tot_inv / tot_pairs) if tot_pairs > 0 else 0.0, 6),
        "inv_pairs_total": tot_inv,
        "legal_pairs_total": tot_pairs,
        "kendall_ret_mean": round(float(np.mean([e["kendall_ret"] for e in evals])), 6),
        "human_ndcg10_mean": round(float(np.mean([e["human_ndcg10"] for e in evals])), 6),
        "human_cond_ndcg10_mean": round(float(np.mean([e["human_cond_ndcg10"] for e in evals])), 6),
    }
    if include_ci:
        out["l23_exact_wilson_ci_95"] = wilson_ci_95(ex, n)
    return out


def fit_platt_and_ridge(
    raw_list: list[np.ndarray],
    legal_list: list[np.ndarray],
    train_idx: list[int],
    cap_tau: float | None = None,
) -> tuple[float, float, LogisticRegression, Ridge, float, float]:
    train_x = np.concatenate([raw_list[j] for j in train_idx])
    train_y = np.concatenate([legal_list[j].astype(np.int32) for j in train_idx])
    mu = float(np.mean(train_x))
    sd = float(np.std(train_x))
    if sd < 1e-12:
        sd = 1.0
    z_train = ((train_x - mu) / sd).reshape(-1, 1)
    clf = LogisticRegression(C=1.0, max_iter=1000, solver="lbfgs")
    clf.fit(z_train, train_y)
    p_train = clf.predict_proba(z_train)[:, 1].astype(np.float64)
    ridge = Ridge(alpha=1.0)
    ridge.fit(z_train, p_train)

    uncap_devs, cap_devs = [], []
    for j in train_idx:
        zj = ((raw_list[j] - mu) / sd).reshape(-1, 1)
        pj = clf.predict_proba(zj)[:, 1].astype(np.float64)
        rj = np.clip(ridge.predict(zj).astype(np.float64), 0.0, 1.0)
        uncap_devs.append(float(np.max(np.abs(pj - rj))))
        if cap_tau is not None:
            cap_devs.append(float(np.max(np.abs(np.minimum(pj, cap_tau) - np.minimum(rj, cap_tau)))))
    eta_uncap = float(np.quantile(uncap_devs, 0.90))
    eta_cap = float(np.quantile(cap_devs, 0.90)) if cap_devs else eta_uncap
    return mu, sd, clf, ridge, eta_uncap, eta_cap


def compute_strict_loo_and_nested_tau(
    raw_list: list[np.ndarray],
    legal_list: list[np.ndarray],
    c_list: list[np.ndarray],
    pmids_int: list[int],
    target_lam: float,
    cap_tau: float | None = None,
) -> tuple[list[np.ndarray], list[np.ndarray], list[float], list[float], list[float]]:
    n_topics = len(raw_list)
    tau_grid = [round(0.05 * s, 2) for s in range(1, 19)]
    p_hats, m_refs, eta_uncaps, eta_caps, chosen_taus = [], [], [], [], []

    def fast_l2(scores: np.ndarray, legal: np.ndarray, mask: np.ndarray | None = None) -> float:
        ret = rank_indices(scores, pmids_int, mask)[:TOP_H]
        return sum(1 for idx in ret if not bool(legal[idx])) / TOP_H

    for held in range(n_topics):
        train_idx = [j for j in range(n_topics) if j != held]
        mu, sd, clf, ridge, eta_u, eta_c = fit_platt_and_ridge(raw_list, legal_list, train_idx, cap_tau=cap_tau)
        z_test = ((raw_list[held] - mu) / sd).reshape(-1, 1)
        p_hats.append(clf.predict_proba(z_test)[:, 1].astype(np.float64))
        m_refs.append(np.clip(ridge.predict(z_test).astype(np.float64), 0.0, 1.0))
        eta_uncaps.append(eta_u)
        eta_caps.append(eta_c)

        inner_l2_add = []
        inner_l2_tau = np.zeros((len(train_idx), len(tau_grid)), dtype=np.float64)
        for pos, inner_held in enumerate(train_idx):
            inner_tr = [j for j in train_idx if j != inner_held]
            imu, isd, iclf, _, _, _ = fit_platt_and_ridge(raw_list, legal_list, inner_tr, cap_tau=None)
            zi = ((raw_list[inner_held] - imu) / isd).reshape(-1, 1)
            pi = iclf.predict_proba(zi)[:, 1].astype(np.float64)
            inner_l2_add.append(fast_l2(c_list[inner_held] + target_lam * pi, legal_list[inner_held]))
            for ti, tau in enumerate(tau_grid):
                inner_l2_tau[pos, ti] = fast_l2(c_list[inner_held], legal_list[inner_held], pi >= tau)

        target_l2 = float(np.mean(inner_l2_add))
        mean_l2_by_tau = np.mean(inner_l2_tau, axis=0)
        best_ti = min(range(len(tau_grid)), key=lambda ti: (round(abs(float(mean_l2_by_tau[ti]) - target_l2), 9), ti))
        chosen_taus.append(tau_grid[best_ti])

    return p_hats, m_refs, eta_uncaps, eta_caps, chosen_taus


def eq1_and_eq2_check(
    c: np.ndarray,
    m0: np.ndarray,
    m_actual: np.ndarray,
    legal_mask: np.ndarray,
    pmids_int: list[int],
    lam: float,
    h: int,
    eta: float = 0.0,
) -> dict[str, Any]:
    legal_sorted = rank_indices(c, pmids_int, legal_mask)
    h_eff = min(h, len(legal_sorted))
    target_h = legal_sorted[:h_eff]
    illegal_idx = np.flatnonzero(~legal_mask)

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

    g0 = float(np.min(m0[legal_mask]) - np.max(m0[~legal_mask])) if len(illegal_idx) else float("inf")
    w0 = float(np.max(m0[legal_mask]) - np.min(m0[legal_mask])) if np.any(legal_mask) else 0.0
    ell = float(np.max(c[~legal_mask]) - c[target_h[-1]]) if (len(illegal_idx) and target_h) else float("-inf")
    delta_min = float("inf")
    for r_i, p_i in enumerate(target_h):
        for p_j in legal_sorted[r_i + 1 :]:
            diff = float(c[p_i] - c[p_j])
            if diff < delta_min:
                delta_min = diff
    eq2_pass = bool(lam * (g0 - 2.0 * eta) > ell and lam * (w0 + 2.0 * eta) < delta_min)

    actual_top = rank_indices(c + lam * m_actual, pmids_int)[:h_eff]
    actual_exact = actual_top == target_h
    max_dev = float(np.max(np.abs(m_actual - m0)))
    in_box = bool(max_dev <= eta + 1e-12)
    return {
        "eq1_pass": eq1_pass,
        "eq2_pass": eq2_pass,
        "actual_exact": actual_exact,
        "in_box": in_box,
        "eq1_agrees_with_actual": bool(eq1_pass == actual_exact),
        "in_box_eq1_cert": bool(in_box and eq1_pass),
        "in_box_rev": bool(in_box and (eq1_pass or eq2_pass) and not actual_exact),
    }


def evaluate_clef_suite(
    label: str,
    c_list: list[np.ndarray],
    single_raw_list: list[np.ndarray],
    max_raw_list: list[np.ndarray] | None,
    legal_list: list[np.ndarray],
    hits_list: list[np.ndarray],
    qrel_pos_sets: list[set[int]],
    pmids_int: list[int],
    topics: list[dict[str, Any]],
) -> dict[str, Any]:
    n_topics = len(topics)
    n_docs = len(pmids_int)
    p_single, ref_single, eta_single, eta_single_cap, taus_single = compute_strict_loo_and_nested_tau(
        single_raw_list, legal_list, c_list, pmids_int, DEFAULT_LAMBDA, cap_tau=CAPPED_TAU
    )

    p_max = ref_max = eta_max_cap = taus_max = None
    if max_raw_list is not None:
        p_max, ref_max, _, eta_max_cap, taus_max = compute_strict_loo_and_nested_tau(
            max_raw_list, legal_list, c_list, pmids_int, DEFAULT_LAMBDA, cap_tau=CAPPED_TAU
        )

    def eval_i(i: int, rscores: np.ndarray, mask: np.ndarray | None = None) -> dict[str, Any]:
        return evaluate_clef_ranking(c_list[i], rscores, legal_list[i], qrel_pos_sets[i], pmids_int, TOP_H, mask)

    c0_evals = [eval_i(i, c_list[i]) for i in range(n_topics)]
    c1_evals = [eval_i(i, c_list[i] + DEFAULT_LAMBDA * p_single[i]) for i in range(n_topics)]
    c2_evals = [eval_i(i, c_list[i], p_single[i] >= taus_single[i]) for i in range(n_topics)]
    c1_cap_lam050_evals = [eval_i(i, c_list[i] + CAPPED_LAMBDA * np.minimum(p_single[i], CAPPED_TAU)) for i in range(n_topics)]
    c1_cap_lam020_evals = [eval_i(i, c_list[i] + DEFAULT_LAMBDA * np.minimum(p_single[i], CAPPED_TAU)) for i in range(n_topics)]
    c5_evals = [eval_i(i, c_list[i], legal_list[i]) for i in range(n_topics)]

    # RRF using p_max if available, else p_single
    rrf_p = p_max if p_max is not None else p_single
    rrf_evals = []
    for i in range(n_topics):
        rc = np.empty(n_docs, dtype=np.float64)
        rp = np.empty(n_docs, dtype=np.float64)
        for r, idx in enumerate(rank_indices(c_list[i], pmids_int), 1):
            rc[idx] = 1.0 / (60.0 + r)
        for r, idx in enumerate(rank_indices(rrf_p[i], pmids_int), 1):
            rp[idx] = 1.0 / (60.0 + r)
        rrf_evals.append(eval_i(i, rc + rp))

    cells: dict[str, Any] = {
        "C0_unfiltered_lam0": agg_clef_evals(c0_evals),
        "C1_single_add_lam020": agg_clef_evals(c1_evals),
        "C2_single_hard_nested_loo": {
            **agg_clef_evals(c2_evals),
            "nested_loo_tau_mean": round(float(np.mean(taus_single)), 4),
            "nested_loo_tau_min": min(taus_single),
            "nested_loo_tau_max": max(taus_single),
        },
        "C1_capped_lam050": agg_clef_evals(c1_cap_lam050_evals),
        "C1_capped_lam020": agg_clef_evals(c1_cap_lam020_evals),
        "RRF_content_plus_qual": agg_clef_evals(rrf_evals),
        "C5_exact_filter_oracle_ref": agg_clef_evals(c5_evals, include_ci=False),
    }

    contrasts: dict[str, Any] = {
        "C0_minus_C1": paired_mcnemar_and_nw([e["l23_exact"] for e in c0_evals], [e["l23_exact"] for e in c1_evals]),
        "C2_minus_C1": paired_mcnemar_and_nw([e["l23_exact"] for e in c2_evals], [e["l23_exact"] for e in c1_evals]),
        "C1cap050_minus_C1": paired_mcnemar_and_nw([e["l23_exact"] for e in c1_cap_lam050_evals], [e["l23_exact"] for e in c1_evals]),
    }

    if p_max is not None and taus_max is not None:
        c3_evals = [eval_i(i, c_list[i] + DEFAULT_LAMBDA * p_max[i]) for i in range(n_topics)]
        c3_hard_evals = [eval_i(i, c_list[i], p_max[i] >= taus_max[i]) for i in range(n_topics)]
        c4_evals = [eval_i(i, c_list[i] + CAPPED_LAMBDA * np.minimum(p_max[i], CAPPED_TAU)) for i in range(n_topics)]
        c3_lam050_evals = [eval_i(i, c_list[i] + CAPPED_LAMBDA * p_max[i]) for i in range(n_topics)]
        c4_lam020_evals = [eval_i(i, c_list[i] + DEFAULT_LAMBDA * np.minimum(p_max[i], CAPPED_TAU)) for i in range(n_topics)]
        cells["C3_follow_max_uncapped_lam020"] = agg_clef_evals(c3_evals)
        cells["C3_hard_nested_loo"] = {
            **agg_clef_evals(c3_hard_evals),
            "nested_loo_tau_mean": round(float(np.mean(taus_max)), 4),
        }
        cells["C4_follow_max_capped_lam050"] = agg_clef_evals(c4_evals)
        cells["C3_matched_lam050_uncapped"] = agg_clef_evals(c3_lam050_evals)
        cells["C4_matched_lam020_capped"] = agg_clef_evals(c4_lam020_evals)
        contrasts["C4_minus_C1"] = paired_mcnemar_and_nw([e["l23_exact"] for e in c4_evals], [e["l23_exact"] for e in c1_evals])
        contrasts["C4_minus_C3"] = paired_mcnemar_and_nw([e["l23_exact"] for e in c4_evals], [e["l23_exact"] for e in c3_evals])

    # Fan-out stratification & multi-hit Spearman
    per_topic_diag = []
    for i, t in enumerate(topics):
        leg = legal_list[i]
        auc_s = float(roc_auc_score(leg.astype(np.int32), single_raw_list[i]))
        lh = hits_list[i][leg]
        sp_s = float(spearmanr(lh, single_raw_list[i][leg]).statistic) if len(np.unique(lh)) > 1 else 0.0
        sp_s = sp_s if np.isfinite(sp_s) else 0.0
        row = {
            "topic_id": t["topic_id"],
            "k_concepts": int(t["k_concepts"]),
            "single_auroc": round(auc_s, 4),
            "spearman_hits_single": round(sp_s, 4),
        }
        if max_raw_list is not None:
            auc_m = float(roc_auc_score(leg.astype(np.int32), max_raw_list[i]))
            sp_m = float(spearmanr(lh, max_raw_list[i][leg]).statistic) if len(np.unique(lh)) > 1 else 0.0
            sp_m = sp_m if np.isfinite(sp_m) else 0.0
            row["follow_max_auroc"] = round(auc_m, 4)
            row["spearman_hits_max"] = round(sp_m, 4)
        per_topic_diag.append(row)

    def strat_summary(rows: list[dict[str, Any]]) -> dict[str, Any]:
        out = {
            "count": len(rows),
            "single_auroc": round(float(np.mean([r["single_auroc"] for r in rows])), 4),
            "sp_single": round(float(np.mean([r["spearman_hits_single"] for r in rows])), 4),
        }
        if rows and "follow_max_auroc" in rows[0]:
            out["max_auroc"] = round(float(np.mean([r["follow_max_auroc"] for r in rows])), 4)
            out["sp_max"] = round(float(np.mean([r["spearman_hits_max"] for r in rows])), 4)
        return out

    fanout = {
        "all_24": strat_summary(per_topic_diag),
        "low_k_le_5": strat_summary([r for r in per_topic_diag if r["k_concepts"] <= 5]),
        "high_k_ge_7": strat_summary([r for r in per_topic_diag if r["k_concepts"] >= 7]),
    }

    # Lambda sweep & Eq.(1)-(2) certificates
    lambda_grid = (0.0, 0.05, 0.10, 0.15, 0.20, 0.30, 0.50, 1.00, 1.50)
    lambda_sweep = []
    real_agree = real_eq1 = real_eq1_gt0 = real_eq2 = real_rev = 0
    rob_eq1_in = rob_eq1_gt0 = rob_rev = 0
    rob_oob = sum(1 for i in range(n_topics) if float(np.max(np.abs(p_single[i] - ref_single[i]))) > eta_single[i] + 1e-12)
    for lam in lambda_grid:
        evs = []
        for i in range(n_topics):
            evs.append(eval_i(i, c_list[i] + lam * p_single[i]))
            cr = eq1_and_eq2_check(c_list[i], p_single[i], p_single[i], legal_list[i], pmids_int, lam, TOP_H, eta=0.0)
            real_agree += int(cr["eq1_agrees_with_actual"])
            real_eq1 += int(cr["eq1_pass"])
            real_eq2 += int(cr["eq2_pass"])
            real_rev += int(cr["in_box_rev"])
            if lam > 0:
                real_eq1_gt0 += int(cr["eq1_pass"])
            cb = eq1_and_eq2_check(c_list[i], ref_single[i], p_single[i], legal_list[i], pmids_int, lam, TOP_H, eta=eta_single[i])
            rob_eq1_in += int(cb["in_box_eq1_cert"])
            rob_rev += int(cb["in_box_rev"])
            if lam > 0:
                rob_eq1_gt0 += int(cb["in_box_eq1_cert"])
        lambda_sweep.append({"lambda": lam, **agg_clef_evals(evs, include_ci=False)})

    # Capped certificate check (C4 if Follow_m available, else C1-capped)
    cap_p = p_max if p_max is not None else p_single
    cap_ref = ref_max if ref_max is not None else ref_single
    cap_eta = eta_max_cap if eta_max_cap is not None else eta_single_cap
    cap_real_agree = cap_real_eq1 = cap_real_eq2 = cap_real_rev = 0
    cap_rob_oob = cap_rob_eq1_in = cap_rob_rev = 0
    for i in range(n_topics):
        pc = np.minimum(cap_p[i], CAPPED_TAU)
        rc = np.minimum(cap_ref[i], CAPPED_TAU)
        cr = eq1_and_eq2_check(c_list[i], pc, pc, legal_list[i], pmids_int, CAPPED_LAMBDA, TOP_H, eta=0.0)
        cap_real_agree += int(cr["eq1_agrees_with_actual"])
        cap_real_eq1 += int(cr["eq1_pass"])
        cap_real_eq2 += int(cr["eq2_pass"])
        cap_real_rev += int(cr["in_box_rev"])
        cb = eq1_and_eq2_check(c_list[i], rc, pc, legal_list[i], pmids_int, CAPPED_LAMBDA, TOP_H, eta=cap_eta[i])
        if not cb["in_box"]:
            cap_rob_oob += 1
        cap_rob_eq1_in += int(cb["in_box_eq1_cert"])
        cap_rob_rev += int(cb["in_box_rev"])

    return {
        "label": label,
        "cells": cells,
        "paired_contrasts": contrasts,
        "fanout_stratification": fanout,
        "lambda_sweep": lambda_sweep,
        "certificates": {
            "realized_single": {
                "total": n_topics * len(lambda_grid),
                "eq1_agree": real_agree,
                "eq1_cert": real_eq1,
                "eq1_cert_lam_gt_0": real_eq1_gt0,
                "eq2_cert": real_eq2,
                "rev_violations": real_rev,
            },
            "robust_loo_single": {
                "total": n_topics * len(lambda_grid),
                "eta_pre_mean": round(float(np.mean(eta_single)), 4),
                "oob_reviews": rob_oob,
                "in_box_eq1_cert": rob_eq1_in,
                "in_box_eq1_cert_lam_gt_0": rob_eq1_gt0,
                "rev_violations": rob_rev,
            },
            "realized_capped": {
                "total": n_topics,
                "eq1_agree": cap_real_agree,
                "eq1_cert": cap_real_eq1,
                "eq2_cert": cap_real_eq2,
                "rev_violations": cap_real_rev,
            },
            "robust_loo_capped_true_radius": {
                "total": n_topics,
                "eta_cap_pre_mean": round(float(np.mean(cap_eta)), 4),
                "oob_reviews": cap_rob_oob,
                "in_box_eq1_cert": cap_rob_eq1_in,
                "rev_violations": cap_rob_rev,
            },
        },
        "per_topic_diagnostics": per_topic_diag,
    }


# ---------------------------------------------------------------------------
# TREC-COVID evaluation helpers (aligned with run_trec_covid_28b.py)
# ---------------------------------------------------------------------------

def fit_l2_logistic_trec(X: np.ndarray, y: np.ndarray, reg_c: float = 1.0) -> tuple[np.ndarray, float]:
    n, d = X.shape
    w0 = np.zeros(d + 1, dtype=np.float64)

    def loss_and_grad(params: np.ndarray) -> tuple[float, np.ndarray]:
        w, b = params[:-1], params[-1]
        z = np.clip(X @ w + b, -30.0, 30.0)
        p = 1.0 / (1.0 + np.exp(-z))
        loss = float(np.mean(np.logaddexp(0.0, z) - y * z) + 0.5 * (1.0 / (reg_c * n)) * np.dot(w, w))
        diff = (p - y) / n
        g = np.empty_like(params)
        g[:-1] = X.T @ diff + (1.0 / (reg_c * n)) * w
        g[-1] = float(np.sum(diff))
        return loss, g

    res = minimize(loss_and_grad, w0, jac=True, method="L-BFGS-B", options={"maxiter": 120})
    return res.x[:-1], float(res.x[-1])


def fit_1d_platt_trec(scores: np.ndarray, y: np.ndarray) -> tuple[float, float, float, float]:
    mu = float(np.mean(scores))
    sd = float(np.std(scores))
    if sd < 1e-12:
        sd = 1.0
    z = (scores - mu) / sd
    w, b = fit_l2_logistic_trec(z[:, None], y, reg_c=10.0)
    slope = max(0.05, float(w[0]))
    return mu, sd, slope, b


def apply_1d_platt_trec(scores: np.ndarray, mu: float, sd: float, slope: float, b: float) -> np.ndarray:
    z = np.clip(slope * ((scores - mu) / sd) + b, -30.0, 30.0)
    return 1.0 / (1.0 + np.exp(-z))


def ndcg_trec(returned_ids: list[str], gain_map: dict[str, float], pool_ids: list[str], k: int = 10) -> float:
    ideal = sorted((gain_map[d] for d in pool_ids), reverse=True)[:k]
    idcg = sum(g / math.log2(i + 2.0) for i, g in enumerate(ideal))
    if idcg <= 0.0:
        return 1.0
    dcg = sum(gain_map[d] / math.log2(i + 2.0) for i, d in enumerate(returned_ids[:k]))
    return dcg / idcg


def eval_trec_topic(
    pool_ids: list[str],
    c_map: dict[str, float],
    p_star: set[str],
    qrel_map: dict[str, int],
    returned: list[str],
    k_out: int = 10,
) -> dict[str, Any]:
    legal_sorted = sorted([d for d in pool_ids if d in p_star], key=lambda d: (-c_map[d], d))
    h = min(k_out, len(legal_sorted))
    target_prefix = legal_sorted[:h]
    ret = returned[:k_out]
    empty_cnt = max(0, h - len(ret))
    exact_prefix = int(ret[:h] == target_prefix)

    ret_legal = [d for d in ret if d in p_star]
    n_pairs = n_inv = 0
    for i in range(len(ret_legal)):
        for j in range(i + 1, len(ret_legal)):
            a, b = ret_legal[i], ret_legal[j]
            n_pairs += 1
            if (-c_map[a], a) > (-c_map[b], b):
                n_inv += 1

    lin_cond = {d: (float(qrel_map[d]) if d in p_star else 0.0) for d in pool_ids}
    exp_cond = {d: (float((2 ** qrel_map[d]) - 1) if d in p_star else 0.0) for d in pool_ids}
    raw_lin = {d: float(qrel_map[d]) for d in pool_ids}
    return {
        "empty_frac_h": (empty_cnt / h) if h > 0 else 0.0,
        "exact_prefix_match": exact_prefix,
        "legal_pairs": n_pairs,
        "legal_inversions": n_inv,
        "ndcg_lin_cond": ndcg_trec(ret, lin_cond, pool_ids, k_out),
        "ndcg_exp_cond": ndcg_trec(ret, exp_cond, pool_ids, k_out),
        "ndcg_raw_uncond": ndcg_trec(ret, raw_lin, pool_ids, k_out),
    }


def eq1_eq2_trec_audit(
    pool_ids: list[str], c_map: dict[str, float], m_map: dict[str, float], p_star: set[str], lam: float, k_out: int = 10
) -> tuple[bool, bool]:
    legal = sorted([d for d in pool_ids if d in p_star], key=lambda d: (-c_map[d], d))
    illegal = [d for d in pool_ids if d not in p_star]
    h = min(k_out, len(legal))
    target = legal[:h]
    s_map = {d: c_map[d] + lam * m_map[d] for d in pool_ids}
    realized = sorted(pool_ids, key=lambda d: (-s_map[d], d))[:k_out]
    actual = realized[:h] == target

    def beats(a: str, b: str) -> bool:
        return (s_map[a] > s_map[b]) or (s_map[a] == s_map[b] and a < b)

    eq1 = True
    for i, a in enumerate(target):
        for b in illegal:
            if not beats(a, b):
                eq1 = False
                break
        if not eq1:
            break
        for b in legal[i + 1 :]:
            if not beats(a, b):
                eq1 = False
                break
        if not eq1:
            break

    if legal and illegal and target:
        G = min(m_map[d] for d in legal) - max(m_map[d] for d in illegal)
        W = max(m_map[d] for d in legal) - min(m_map[d] for d in legal)
        ell = max(c_map[d] for d in illegal) - min(c_map[d] for d in target)
        gaps = [c_map[legal[i]] - c_map[legal[j]] for i in range(h) for j in range(i + 1, len(legal))]
        delta_c = min(gaps) if gaps else float("inf")
        eq2 = bool((lam * G > ell) and (lam * W < delta_c))
    else:
        eq2 = False
    return (eq1 == actual), (eq2 and not eq1)


def paired_wilcoxon_trec(a_vals: list[float], b_vals: list[float]) -> dict[str, Any]:
    a = np.array(a_vals, dtype=np.float64)
    b = np.array(b_vals, dtype=np.float64)
    diffs = a - b
    rng = np.random.default_rng(SEED)
    n = len(diffs)
    boots = np.mean(diffs[rng.integers(0, n, size=(10000, n))], axis=1)
    nz = diffs[np.abs(diffs) > 1e-12]
    pval = float(wilcoxon(nz).pvalue) if len(nz) >= 1 else 1.0
    return {
        "mean_delta": round(float(np.mean(diffs)), 4),
        "boot_95_ci": [round(float(np.quantile(boots, 0.025)), 4), round(float(np.quantile(boots, 0.975)), 4)],
        "wilcoxon_p_exact": pval,
        "a_wins": int(np.sum(diffs > 1e-12)),
        "b_wins": int(np.sum(diffs < -1e-12)),
        "ties": int(np.sum(np.abs(diffs) <= 1e-12)),
    }


def run_trec_rule_suite(
    rule_name: str,
    queries: list[dict[str, Any]],
    pools: dict[str, list[str]],
    qrels: dict[str, dict[str, int]],
    c_scores_by_q: dict[str, dict[str, float]],
    p_star_by_q: dict[str, set[str]],
    soft_by_q: dict[str, dict[str, float]],
    alt_soft_by_q: dict[str, dict[str, float]] | None = None,
    alt_label: str = "Follow_m_Max4",
) -> dict[str, Any]:
    policies: list[str] = [
        "ExactFilter_Ref",
        "ContentOnly_lam0",
        "HardThresh_tau0.50",
        "Additive_lam0.15",
        "Additive_lam0.25",
        "Capped_lam0.25_cap0.65",
    ]
    if alt_soft_by_q is not None:
        policies += [f"{alt_label}_Additive_lam0.25", f"{alt_label}_Capped_lam0.25_cap0.65", f"{alt_label}_HardThresh_tau0.50"]

    per_pol: dict[str, list[dict[str, Any]]] = {p: [] for p in policies}
    aurocs: list[float] = []
    eq_tot = eq1_ok = eq2_fp = 0

    for q in queries:
        qid = q["_id"]
        pids = pools[qid]
        cmap = c_scores_by_q[qid]
        pstar = p_star_by_q[qid]
        smap = soft_by_q[qid]
        qmap = qrels[qid]

        y = np.array([1 if d in pstar else 0 for d in pids], dtype=np.int32)
        if 0 < int(np.sum(y)) < len(y):
            aurocs.append(float(roc_auc_score(y, np.array([smap[d] for d in pids], dtype=np.float64))))

        for lam in (0.10, 0.15, 0.25, 0.40, 0.60):
            parity, fp = eq1_eq2_trec_audit(pids, cmap, smap, pstar, lam)
            eq_tot += 1
            eq1_ok += int(parity)
            eq2_fp += int(fp)

        def rank_with(score_fn, filt=None):
            cand = [d for d in pids if (filt is None or filt(d))]
            return sorted(cand, key=lambda d: (-score_fn(d), d))[:10]

        per_pol["ExactFilter_Ref"].append(eval_trec_topic(pids, cmap, pstar, qmap, rank_with(lambda d: cmap[d], lambda d: d in pstar)))
        per_pol["ContentOnly_lam0"].append(eval_trec_topic(pids, cmap, pstar, qmap, rank_with(lambda d: cmap[d])))
        per_pol["HardThresh_tau0.50"].append(eval_trec_topic(pids, cmap, pstar, qmap, rank_with(lambda d: cmap[d], lambda d: smap[d] >= 0.50)))
        per_pol["Additive_lam0.15"].append(eval_trec_topic(pids, cmap, pstar, qmap, rank_with(lambda d: cmap[d] + 0.15 * smap[d])))
        per_pol["Additive_lam0.25"].append(eval_trec_topic(pids, cmap, pstar, qmap, rank_with(lambda d: cmap[d] + 0.25 * smap[d])))
        per_pol["Capped_lam0.25_cap0.65"].append(eval_trec_topic(pids, cmap, pstar, qmap, rank_with(lambda d: cmap[d] + 0.25 * min(smap[d], 0.65))))

        if alt_soft_by_q is not None:
            amap = alt_soft_by_q[qid]
            per_pol[f"{alt_label}_Additive_lam0.25"].append(eval_trec_topic(pids, cmap, pstar, qmap, rank_with(lambda d: cmap[d] + 0.25 * amap[d])))
            per_pol[f"{alt_label}_Capped_lam0.25_cap0.65"].append(eval_trec_topic(pids, cmap, pstar, qmap, rank_with(lambda d: cmap[d] + 0.25 * min(amap[d], 0.65))))
            per_pol[f"{alt_label}_HardThresh_tau0.50"].append(eval_trec_topic(pids, cmap, pstar, qmap, rank_with(lambda d: cmap[d], lambda d: amap[d] >= 0.50)))

    summary: dict[str, Any] = {}
    for pname, rows in per_pol.items():
        n = len(rows)
        tot_inv = sum(r["legal_inversions"] for r in rows)
        tot_pairs = sum(r["legal_pairs"] for r in rows)
        summary[pname] = {
            "n_topics": n,
            "empty_frac_h": round(sum(r["empty_frac_h"] for r in rows) / n, 4),
            "exact_prefix_hits": sum(r["exact_prefix_match"] for r in rows),
            "legal_inversions_total": tot_inv,
            "legal_pairs_total": tot_pairs,
            "legal_inversion_micro": round(tot_inv / tot_pairs, 4) if tot_pairs > 0 else 0.0,
            "ndcg10_lin_cond": round(sum(r["ndcg_lin_cond"] for r in rows) / n, 4),
            "ndcg10_exp_cond": round(sum(r["ndcg_exp_cond"] for r in rows) / n, 4),
            "ndcg10_raw_uncond": round(sum(r["ndcg_raw_uncond"] for r in rows) / n, 4),
        }

    def vals(p: str) -> list[float]:
        return [r["ndcg_lin_cond"] for r in per_pol[p]]

    comparisons = {
        "ExactFilter_minus_ContentOnly_lin": paired_wilcoxon_trec(vals("ExactFilter_Ref"), vals("ContentOnly_lam0")),
        "ExactFilter_minus_Additive0.25_lin": paired_wilcoxon_trec(vals("ExactFilter_Ref"), vals("Additive_lam0.25")),
        "Additive0.25_minus_HardThresh0.50_lin": paired_wilcoxon_trec(vals("Additive_lam0.25"), vals("HardThresh_tau0.50")),
        "Capped0.25_minus_Additive0.25_lin": paired_wilcoxon_trec(vals("Capped_lam0.25_cap0.65"), vals("Additive_lam0.25")),
    }
    return {
        "rule_name": rule_name,
        "predictor_auroc_mean": round(float(np.mean(aurocs)), 4) if aurocs else None,
        "eq1_eq2_certificate_audit": {"total_additive_runs": eq_tot, "eq1_exact_parity": eq1_ok, "eq2_false_positives": eq2_fp},
        "policies": summary,
        "paired_ndcg10_comparisons": comparisons,
    }


# ---------------------------------------------------------------------------
# GPU Model Runners (MedCPT + BAAI/bge-reranker-large) with OOM-safe dynamic batching
# ---------------------------------------------------------------------------

def get_hardware_provenance(smoke_test: bool) -> dict[str, Any]:
    info: dict[str, Any] = {
        "python": platform.python_version(),
        "platform": platform.platform(),
        "smoke_test": smoke_test,
        "device": "cpu_smoke" if smoke_test else "cpu",
        "gpu_name": None,
        "vram_gb": None,
        "cuda_version": None,
        "torch_version": None,
        "transformers_version": None,
    }
    if not smoke_test:
        import torch
        import transformers
        info["torch_version"] = torch.__version__
        info["transformers_version"] = transformers.__version__
        if torch.cuda.is_available():
            props = torch.cuda.get_device_properties(0)
            info["device"] = "cuda"
            info["gpu_name"] = props.name
            info["vram_gb"] = round(props.total_memory / (1024**3), 2)
            info["cuda_version"] = torch.version.cuda
    return info


def encode_medcpt_gpu(
    doc_pairs: list[tuple[str, str]],
    query_texts: list[str],
    batch_size: int = 128,
    max_length: int = 512,
) -> tuple[np.ndarray, np.ndarray, dict[str, str]]:
    """Encode documents via MedCPT-Article-Encoder ([title, abstract]) & queries via MedCPT-Query-Encoder (L2-norm CLS)."""
    import torch
    from transformers import AutoModel, AutoTokenizer

    device = "cuda" if torch.cuda.is_available() else "cpu"
    use_bf16 = device == "cuda" and torch.cuda.is_bf16_supported()
    amp_dtype = torch.bfloat16 if use_bf16 else torch.float16
    revs: dict[str, str] = {}

    def run_encoder(repo_id: str, inputs_list: list[Any], is_pair: bool, max_len: int) -> np.ndarray:
        tok = AutoTokenizer.from_pretrained(repo_id)
        model = AutoModel.from_pretrained(repo_id).to(device).eval()
        revs[repo_id] = str(getattr(model.config, "_commit_hash", None) or repo_id)

        # Length-sorted batching for minimal padding
        lengths = [len(x[0]) + len(x[1]) if is_pair else len(x) for x in inputs_list]
        order = sorted(range(len(inputs_list)), key=lambda i: lengths[i])
        out = np.empty((len(inputs_list), model.config.hidden_size), dtype=np.float32)

        cur_bs = batch_size
        pos = 0
        with torch.inference_mode():
            while pos < len(order):
                idxs = order[pos : pos + cur_bs]
                batch = [inputs_list[i] for i in idxs]
                try:
                    if is_pair:
                        enc = tok(
                            [b[0] for b in batch],
                            [b[1] for b in batch],
                            truncation=True,
                            padding=True,
                            max_length=max_len,
                            return_tensors="pt",
                        ).to(device)
                    else:
                        enc = tok(
                            batch,
                            truncation=True,
                            padding=True,
                            max_length=max_len,
                            return_tensors="pt",
                        ).to(device)
                    if device == "cuda":
                        with torch.amp.autocast(device_type="cuda", dtype=amp_dtype):
                            cls = model(**enc).last_hidden_state[:, 0, :]
                    else:
                        cls = model(**enc).last_hidden_state[:, 0, :]
                    arr = cls.float().cpu().numpy()
                    arr /= np.maximum(np.linalg.norm(arr, axis=1, keepdims=True), 1e-12)
                    for k, orig_i in enumerate(idxs):
                        out[orig_i] = arr[k]
                    pos += len(idxs)
                except torch.cuda.OutOfMemoryError:
                    torch.cuda.empty_cache()
                    cur_bs = max(8, cur_bs // 2)
                    print(f"  [OOM] Halved MedCPT batch_size -> {cur_bs}", flush=True)

        del model
        gc.collect()
        if device == "cuda":
            torch.cuda.empty_cache()
        return out

    d_emb = run_encoder(MEDCPT_ARTICLE_MODEL, doc_pairs, is_pair=True, max_len=max_length)
    q_emb = run_encoder(MEDCPT_QUERY_MODEL, query_texts, is_pair=False, max_len=128)
    return d_emb, q_emb, revs


def score_cross_encoder_gpu(
    pairs: list[tuple[str, str]],
    repo_id: str = CROSS_ENCODER_MODEL,
    batch_size: int = 256,
    max_length: int = 384,
    progress_label: str = "",
) -> tuple[np.ndarray, str]:
    """Score (query, doc) pairs with full nonlinear Cross-Encoder using length-sorted dynamic batching."""
    import torch
    from transformers import AutoModelForSequenceClassification, AutoTokenizer

    device = "cuda" if torch.cuda.is_available() else "cpu"
    use_bf16 = device == "cuda" and torch.cuda.is_bf16_supported()
    amp_dtype = torch.bfloat16 if use_bf16 else torch.float16

    tok = AutoTokenizer.from_pretrained(repo_id)
    model = AutoModelForSequenceClassification.from_pretrained(repo_id).to(device).eval()
    rev = str(getattr(model.config, "_commit_hash", None) or repo_id)

    order = sorted(range(len(pairs)), key=lambda i: len(pairs[i][0]) + len(pairs[i][1]))
    scores = np.empty(len(pairs), dtype=np.float32)

    t0 = time.time()
    cur_bs = batch_size
    pos = 0
    last_log = 0
    with torch.inference_mode():
        while pos < len(order):
            idxs = order[pos : pos + cur_bs]
            q_batch = [pairs[i][0] for i in idxs]
            d_batch = [pairs[i][1] for i in idxs]
            try:
                enc = tok(
                    q_batch,
                    d_batch,
                    truncation=True,
                    padding=True,
                    max_length=max_length,
                    return_tensors="pt",
                ).to(device)
                if device == "cuda":
                    with torch.amp.autocast(device_type="cuda", dtype=amp_dtype):
                        logits = model(**enc).logits.view(-1)
                else:
                    logits = model(**enc).logits.view(-1)
                arr = logits.float().cpu().numpy()
                for k, orig_i in enumerate(idxs):
                    scores[orig_i] = arr[k]
                pos += len(idxs)
                if pos - last_log >= 15000 or pos == len(order):
                    elapsed = time.time() - t0
                    rate = pos / max(elapsed, 1e-6)
                    print(f"  [CE {progress_label}] {pos}/{len(order)} pairs ({rate:.0f} pairs/s, {elapsed:.1f}s)", flush=True)
                    last_log = pos
            except torch.cuda.OutOfMemoryError:
                torch.cuda.empty_cache()
                cur_bs = max(16, cur_bs // 2)
                print(f"  [OOM] Halved CE batch_size -> {cur_bs}", flush=True)

    del model
    gc.collect()
    if device == "cuda":
        torch.cuda.empty_cache()
    return scores, rev


# ---------------------------------------------------------------------------
# Main orchestrator with per-stage resumable checkpointing
# ---------------------------------------------------------------------------

def main() -> None:
    parser = argparse.ArgumentParser(description="Paper 1 Colab GPU Final Sprint: MedCPT + bge-reranker-large.")
    parser.add_argument("--bundle-dir", required=True, help="Directory with extracted frozen bundle files")
    parser.add_argument("--bundle-tar", default=None, help="Optional .tar.gz path to verify SHA-256 against --bundle-sha256")
    parser.add_argument("--bundle-sha256", default="local_smoke", help="Expected SHA-256 of input .tar.gz bundle")
    parser.add_argument("--out-dir", required=True, help="Directory for final result JSON")
    parser.add_argument("--checkpoint-dir", required=True, help="Directory for resumable stage .npz checkpoints")
    parser.add_argument("--batch-size-bi", type=int, default=128)
    parser.add_argument("--batch-size-ce", type=int, default=256)
    parser.add_argument("--smoke-test", action="store_true", help="Deterministic fast CPU self-test (zero model downloads)")
    args = parser.parse_args()

    t_start = time.time()
    bundle_dir = Path(args.bundle_dir)
    out_dir = Path(args.out_dir)
    ckpt_dir = Path(args.checkpoint_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    ckpt_dir.mkdir(parents=True, exist_ok=True)

    hw = get_hardware_provenance(args.smoke_test)
    print("Hardware provenance:", json.dumps(hw), flush=True)

    # Verify bundle archive SHA-256 when --bundle-tar is provided, and compute per-file SHA-256 hashes
    if args.bundle_tar is not None:
        h_tar = hashlib.sha256()
        with Path(args.bundle_tar).open("rb") as f_tar:
            for chunk in iter(lambda: f_tar.read(1 << 20), b""):
                h_tar.update(chunk)
        actual_tar_sha = h_tar.hexdigest()
        if args.bundle_sha256 != "local_smoke" and actual_tar_sha != args.bundle_sha256:
            raise RuntimeError(f"Bundle SHA-256 mismatch: expected {args.bundle_sha256}, got {actual_tar_sha}")

    # Load frozen CLEF 2017 TAR v3 + TREC-COVID top-100 pool from bundle
    clef_corpus_raw = (bundle_dir / "clef2017_shared_abstracts.json").read_bytes()
    clef_vocab_raw = (bundle_dir / "clef2017_audited_vocab_v3.json").read_bytes()
    trec_data_raw = (bundle_dir / "trec_covid_bm25_top100_frozen.json").read_bytes()
    bundle_file_sha256 = {
        "clef2017_shared_abstracts.json": hashlib.sha256(clef_corpus_raw).hexdigest(),
        "clef2017_audited_vocab_v3.json": hashlib.sha256(clef_vocab_raw).hexdigest(),
        "trec_covid_bm25_top100_frozen.json": hashlib.sha256(trec_data_raw).hexdigest(),
    }
    clef_corpus = json.loads(clef_corpus_raw.decode("utf-8"))
    clef_vocab = json.loads(clef_vocab_raw.decode("utf-8"))
    trec_data = json.loads(trec_data_raw.decode("utf-8"))

    docs = clef_corpus["documents"]
    topics = clef_vocab["topics"]
    pmids = [str(d["pmid"]) for d in docs]
    pmid_to_idx = {p: i for i, p in enumerate(pmids)}
    pmids_int = [int(p) for p in pmids]
    clef_doc_pairs = [(d["title"], d["abstract"]) for d in docs]
    clef_doc_texts = [f"{d['title']}\n{d['abstract']}" for d in docs]
    clef_doc_lower = [t.lower() for t in clef_doc_texts]

    # Exact CLEF v3 regex eligibility & qrel_pos sets
    legal_list, hits_list, qrel_pos_sets = [], [], []
    for t in topics:
        compiled = [re.compile(c["regex"], re.IGNORECASE) for c in t["concepts"]]
        hits = np.zeros(len(docs), dtype=np.int32)
        for di, txt in enumerate(clef_doc_lower):
            hits[di] = sum(1 for rx in compiled if rx.search(txt))
        legal_list.append(hits >= 1)
        hits_list.append(hits)
        qrel_pos_sets.append({pmid_to_idx[str(p)] for p in t["qrel_pos_pmids_in_pool"] if str(p) in pmid_to_idx})

    # Prepare TREC-COVID structures
    trec_queries = trec_data["queries"]
    trec_pools = trec_data["pools_top100"]
    trec_qrels = trec_data["qrels"]
    trec_docs = trec_data["docs"]
    trec_unique_ids = sorted(trec_docs.keys())
    trec_did_to_idx = {did: i for i, did in enumerate(trec_unique_ids)}
    trec_doc_pairs = [(trec_docs[did]["title"], trec_docs[did]["text"][:1200]) for did in trec_unique_ids]
    trec_doc_flat = [f"{trec_docs[did]['title']}. {trec_docs[did]['text']}".strip(". ").strip()[:1200] for did in trec_unique_ids]
    trec_pubmed_set = {did for did in trec_unique_ids if trec_docs[did]["pubmed_eligible"]}
    trec_clin_set = {did for did in trec_unique_ids if trec_docs[did]["clin_eligible"]}
    trec_clin_hits = {did: int(trec_docs[did]["clin_hits"]) for did in trec_unique_ids}
    p_star_pubmed = {q["_id"]: {d for d in trec_pools[q["_id"]] if d in trec_pubmed_set} for q in trec_queries}
    p_star_clin = {q["_id"]: {d for d in trec_pools[q["_id"]] if d in trec_clin_set} for q in trec_queries}
    trec_q_texts = [q["query_text"] for q in trec_queries]
    trec_extra_texts = [" ".join(desc for _, desc in CLIN_CONCEPTS), *[desc for _, desc in CLIN_CONCEPTS]]

    model_revisions: dict[str, str] = {}
    stage_timings: dict[str, float] = {}

    # -----------------------------------------------------------------------
    # Stage 1: MedCPT (CLEF TAR v3 + TREC-COVID) — with checkpoint resume
    # -----------------------------------------------------------------------
    t1 = time.time()
    medcpt_ckpt = ckpt_dir / ("smoke_medcpt.npz" if args.smoke_test else "medcpt_embeddings.npz")
    clef_q_keys: list[str] = []
    clef_q_texts: list[str] = []
    for t in topics:
        tid = t["topic_id"]
        cnames = [c["name"] for c in t["concepts"]]
        clef_q_keys.append(f"title:{tid}")
        clef_q_texts.append(t["title"])
        clef_q_keys.append(f"single:{tid}")
        clef_q_texts.append("; ".join(cnames))
        for ci, cn in enumerate(cnames):
            clef_q_keys.append(f"concept:{tid}:{ci}")
            clef_q_texts.append(cn)

    if medcpt_ckpt.exists():
        print(f"[Stage 1] Resuming MedCPT from checkpoint {medcpt_ckpt}", flush=True)
        z = np.load(medcpt_ckpt)
        clef_d_emb, clef_q_emb = z["clef_d_emb"], z["clef_q_emb"]
        trec_d_emb, trec_q_emb, trec_e_emb = z["trec_d_emb"], z["trec_q_emb"], z["trec_e_emb"]
        model_revisions[MEDCPT_ARTICLE_MODEL] = str(z["rev_art"])
        model_revisions[MEDCPT_QUERY_MODEL] = str(z["rev_qry"])
    elif args.smoke_test:
        print("[Stage 1] Smoke-test synthetic MedCPT embeddings...", flush=True)
        rng = np.random.default_rng(SEED)
        clef_d_emb = rng.normal(size=(len(docs), 32)).astype(np.float32)
        clef_d_emb /= np.linalg.norm(clef_d_emb, axis=1, keepdims=True)
        clef_q_emb = rng.normal(size=(len(clef_q_texts), 32)).astype(np.float32)
        clef_q_emb /= np.linalg.norm(clef_q_emb, axis=1, keepdims=True)
        trec_d_emb = rng.normal(size=(len(trec_unique_ids), 32)).astype(np.float32)
        trec_d_emb /= np.linalg.norm(trec_d_emb, axis=1, keepdims=True)
        trec_q_emb = rng.normal(size=(len(trec_q_texts), 32)).astype(np.float32)
        trec_q_emb /= np.linalg.norm(trec_q_emb, axis=1, keepdims=True)
        trec_e_emb = rng.normal(size=(len(trec_extra_texts), 32)).astype(np.float32)
        trec_e_emb /= np.linalg.norm(trec_e_emb, axis=1, keepdims=True)
        model_revisions[MEDCPT_ARTICLE_MODEL] = "smoke_synthetic"
        model_revisions[MEDCPT_QUERY_MODEL] = "smoke_synthetic"
        np.savez_compressed(
            medcpt_ckpt, clef_d_emb=clef_d_emb, clef_q_emb=clef_q_emb,
            trec_d_emb=trec_d_emb, trec_q_emb=trec_q_emb, trec_e_emb=trec_e_emb,
            rev_art="smoke_synthetic", rev_qry="smoke_synthetic",
        )
    else:
        print("[Stage 1] Encoding CLEF TAR + TREC-COVID with MedCPT on GPU...", flush=True)
        all_doc_pairs = clef_doc_pairs + trec_doc_pairs
        all_q_texts = clef_q_texts + trec_q_texts + trec_extra_texts
        all_d_emb, all_q_emb, revs = encode_medcpt_gpu(all_doc_pairs, all_q_texts, batch_size=args.batch_size_bi)
        n_cd = len(clef_doc_pairs)
        n_cq = len(clef_q_texts)
        n_tq = len(trec_q_texts)
        clef_d_emb = all_d_emb[:n_cd]
        trec_d_emb = all_d_emb[n_cd:]
        clef_q_emb = all_q_emb[:n_cq]
        trec_q_emb = all_q_emb[n_cq : n_cq + n_tq]
        trec_e_emb = all_q_emb[n_cq + n_tq :]
        model_revisions.update(revs)
        np.savez_compressed(
            medcpt_ckpt, clef_d_emb=clef_d_emb, clef_q_emb=clef_q_emb,
            trec_d_emb=trec_d_emb, trec_q_emb=trec_q_emb, trec_e_emb=trec_e_emb,
            rev_art=revs[MEDCPT_ARTICLE_MODEL], rev_qry=revs[MEDCPT_QUERY_MODEL],
        )
    stage_timings["stage1_medcpt_encode_sec"] = round(time.time() - t1, 2)

    # Evaluate MedCPT on CLEF TAR v3
    q_idx_map = {k: i for i, k in enumerate(clef_q_keys)}
    medcpt_c_list, medcpt_sv_list, medcpt_fm_list = [], [], []
    for t in topics:
        tid = t["topic_id"]
        medcpt_c_list.append((clef_d_emb @ clef_q_emb[q_idx_map[f"title:{tid}"]]).astype(np.float64))
        medcpt_sv_list.append((clef_d_emb @ clef_q_emb[q_idx_map[f"single:{tid}"]]).astype(np.float64))
        bmat = np.vstack([clef_d_emb @ clef_q_emb[q_idx_map[f"concept:{tid}:{ci}"]] for ci in range(len(t["concepts"]))]).astype(np.float64)
        medcpt_fm_list.append(np.max(bmat, axis=0))

    print("[Stage 1b] Evaluating MedCPT on CLEF 2017 TAR v3 (nested LOO)...", flush=True)
    medcpt_clef_res = evaluate_clef_suite(
        "MedCPT_bi_encoder", medcpt_c_list, medcpt_sv_list, medcpt_fm_list,
        legal_list, hits_list, qrel_pos_sets, pmids_int, topics
    )

    # Evaluate MedCPT on TREC-COVID (Rule A + Rule B, strict doc-disjoint LOO)
    print("[Stage 1c] Evaluating MedCPT on TREC-COVID (Rule A & Rule B)...", flush=True)
    trec_medcpt_c = {
        q["_id"]: {did: float(np.dot(trec_q_emb[qi], trec_d_emb[trec_did_to_idx[did]])) for did in trec_pools[q["_id"]]}
        for qi, q in enumerate(trec_queries)
    }
    X_all = trec_d_emb.astype(np.float64)
    y_pm_all = np.array([1.0 if did in trec_pubmed_set else 0.0 for did in trec_unique_ids], dtype=np.float64)
    y_cl_all = np.array([1.0 if did in trec_clin_set else 0.0 for did in trec_unique_ids], dtype=np.float64)
    raw_sv_all = X_all @ trec_e_emb[0].astype(np.float64)
    raw_fm_all = np.max(X_all @ trec_e_emb[1:5].astype(np.float64).T, axis=1)

    soft_pm_q, soft_cl_sv_q, soft_cl_fm_q = {}, {}, {}
    for q in trec_queries:
        qid = q["_id"]
        held_set = set(trec_pools[qid])
        tr_mask = np.array([did not in held_set for did in trec_unique_ids], dtype=bool)
        h_idxs = [trec_did_to_idx[did] for did in trec_pools[qid]]
        w_pm, b_pm = fit_l2_logistic_trec(X_all[tr_mask], y_pm_all[tr_mask], reg_c=2.0)
        p_pm = 1.0 / (1.0 + np.exp(-np.clip(X_all[h_idxs] @ w_pm + b_pm, -30.0, 30.0)))
        soft_pm_q[qid] = {did: float(p) for did, p in zip(trec_pools[qid], p_pm)}

        mu_s, sd_s, a_s, b_s = fit_1d_platt_trec(raw_sv_all[tr_mask], y_cl_all[tr_mask])
        soft_cl_sv_q[qid] = {did: float(p) for did, p in zip(trec_pools[qid], apply_1d_platt_trec(raw_sv_all[h_idxs], mu_s, sd_s, a_s, b_s))}

        mu_f, sd_f, a_f, b_f = fit_1d_platt_trec(raw_fm_all[tr_mask], y_cl_all[tr_mask])
        soft_cl_fm_q[qid] = {did: float(p) for did, p in zip(trec_pools[qid], apply_1d_platt_trec(raw_fm_all[h_idxs], mu_f, sd_f, a_f, b_f))}

    medcpt_trec_rule_a = run_trec_rule_suite(
        "RuleA_PubMed_PeerReviewed_Metadata", trec_queries, trec_pools, trec_qrels, trec_medcpt_c, p_star_pubmed, soft_pm_q
    )
    medcpt_trec_rule_b = run_trec_rule_suite(
        "RuleB_ClinEvidence_OR_4Concept", trec_queries, trec_pools, trec_qrels, trec_medcpt_c, p_star_clin, soft_cl_sv_q, alt_soft_by_q=soft_cl_fm_q
    )
    el_idx = [i for i, did in enumerate(trec_unique_ids) if did in trec_clin_set]
    el_hits = np.array([trec_clin_hits[trec_unique_ids[i]] for i in el_idx], dtype=np.float64)
    rho_sv = float(spearmanr(raw_sv_all[el_idx], el_hits).statistic)
    rho_fm = float(spearmanr(raw_fm_all[el_idx], el_hits).statistic)
    medcpt_trec_rule_b["multi_hit_bias_spearman_in_eligible"] = {
        "single_vec_rho": round(rho_sv, 4),
        "follow_m_max4_rho": round(rho_fm, 4),
        "bias_reduced_by_follow_m": bool(rho_fm < rho_sv),
    }

    # -----------------------------------------------------------------------
    # Stage 2: Full Nonlinear Cross-Encoder (BAAI/bge-reranker-large)
    # -----------------------------------------------------------------------
    t2 = time.time()
    ce_ckpt = ckpt_dir / ("smoke_ce_scores.npz" if args.smoke_test else "bge_reranker_large_scores.npz")
    n_clef_t, n_clef_d = len(topics), len(docs)
    trec_topic_pairs = [(trec_q_texts[qi], trec_doc_flat[trec_did_to_idx[did]]) for qi, q in enumerate(trec_queries) for did in trec_pools[q["_id"]]]

    if ce_ckpt.exists():
        print(f"[Stage 2] Resuming Cross-Encoder scores from checkpoint {ce_ckpt}", flush=True)
        z = np.load(ce_ckpt)
        ce_clef_c_logits = z["ce_clef_c_logits"]
        ce_clef_q_logits = z["ce_clef_q_logits"]
        ce_trec_c_logits = z["ce_trec_c_logits"]
        ce_trec_sv_logits = z["ce_trec_sv_logits"]
        ce_trec_br_logits = z["ce_trec_br_logits"]
        model_revisions[CROSS_ENCODER_MODEL] = str(z["rev_ce"])
    elif args.smoke_test:
        print("[Stage 2] Smoke-test synthetic Cross-Encoder logits...", flush=True)
        rng = np.random.default_rng(SEED + 1)
        ce_clef_c_logits = rng.normal(size=(n_clef_t, n_clef_d)).astype(np.float32)
        ce_clef_q_logits = rng.normal(size=(n_clef_t, n_clef_d)).astype(np.float32)
        ce_trec_c_logits = rng.normal(size=(len(trec_topic_pairs),)).astype(np.float32)
        ce_trec_sv_logits = rng.normal(size=(len(trec_unique_ids),)).astype(np.float32)
        ce_trec_br_logits = rng.normal(size=(4, len(trec_unique_ids))).astype(np.float32)
        model_revisions[CROSS_ENCODER_MODEL] = "smoke_synthetic"
        np.savez_compressed(
            ce_ckpt, ce_clef_c_logits=ce_clef_c_logits, ce_clef_q_logits=ce_clef_q_logits,
            ce_trec_c_logits=ce_trec_c_logits, ce_trec_sv_logits=ce_trec_sv_logits,
            ce_trec_br_logits=ce_trec_br_logits, rev_ce="smoke_synthetic",
        )
    else:
        print(f"[Stage 2] Scoring CLEF TAR ({2 * n_clef_t * n_clef_d} pairs) + TREC-COVID with {CROSS_ENCODER_MODEL}...", flush=True)
        clef_c_pairs = [(t["title"], dtxt) for t in topics for dtxt in clef_doc_texts]
        clef_q_pairs = [("; ".join(c["name"] for c in t["concepts"]), dtxt) for t in topics for dtxt in clef_doc_texts]
        trec_sv_pairs = [(trec_extra_texts[0], dtxt) for dtxt in trec_doc_flat]
        trec_br_pairs = [(trec_extra_texts[1 + bi], dtxt) for bi in range(4) for dtxt in trec_doc_flat]

        c_arr, rev_ce = score_cross_encoder_gpu(clef_c_pairs, CROSS_ENCODER_MODEL, args.batch_size_ce, 384, "CLEF_rel")
        q_arr, _ = score_cross_encoder_gpu(clef_q_pairs, CROSS_ENCODER_MODEL, args.batch_size_ce, 384, "CLEF_qual")
        tc_arr, _ = score_cross_encoder_gpu(trec_topic_pairs, CROSS_ENCODER_MODEL, args.batch_size_ce, 384, "TREC_rel")
        tsv_arr, _ = score_cross_encoder_gpu(trec_sv_pairs, CROSS_ENCODER_MODEL, args.batch_size_ce, 384, "TREC_RuleB_SV")
        tbr_arr, _ = score_cross_encoder_gpu(trec_br_pairs, CROSS_ENCODER_MODEL, args.batch_size_ce, 384, "TREC_RuleB_FM4")

        ce_clef_c_logits = c_arr.reshape(n_clef_t, n_clef_d)
        ce_clef_q_logits = q_arr.reshape(n_clef_t, n_clef_d)
        ce_trec_c_logits = tc_arr
        ce_trec_sv_logits = tsv_arr
        ce_trec_br_logits = tbr_arr.reshape(4, len(trec_unique_ids))
        model_revisions[CROSS_ENCODER_MODEL] = rev_ce
        np.savez_compressed(
            ce_ckpt, ce_clef_c_logits=ce_clef_c_logits, ce_clef_q_logits=ce_clef_q_logits,
            ce_trec_c_logits=ce_trec_c_logits, ce_trec_sv_logits=ce_trec_sv_logits,
            ce_trec_br_logits=ce_trec_br_logits, rev_ce=rev_ce,
        )
    stage_timings["stage2_cross_encoder_score_sec"] = round(time.time() - t2, 2)

    # Map CE base relevance logits through strictly monotone sigmoid -> [0, 1] so lambda scale matches bi-encoders
    def sigmoid_arr(x: np.ndarray) -> np.ndarray:
        return 1.0 / (1.0 + np.exp(-np.clip(x.astype(np.float64), -30.0, 30.0)))

    ce_clef_c_list = [sigmoid_arr(ce_clef_c_logits[i]) for i in range(n_clef_t)]
    ce_clef_q_list = [ce_clef_q_logits[i].astype(np.float64) for i in range(n_clef_t)]

    print("[Stage 2b] Evaluating Cross-Encoder on CLEF 2017 TAR v3 (CE+CE & Hybrid MedCPT+CE)...", flush=True)
    ce_clef_res = evaluate_clef_suite(
        "bge_reranker_large_ce_rel_and_ce_qual", ce_clef_c_list, ce_clef_q_list, None,
        legal_list, hits_list, qrel_pos_sets, pmids_int, topics
    )
    hybrid_clef_res = evaluate_clef_suite(
        "hybrid_MedCPT_rel_plus_bge_reranker_large_qual", medcpt_c_list, ce_clef_q_list, None,
        legal_list, hits_list, qrel_pos_sets, pmids_int, topics
    )

    # Evaluate Cross-Encoder on TREC-COVID Rule B (ClinOR-4: SingleQuery + Follow_m-Max4)
    print("[Stage 2c] Evaluating Cross-Encoder on TREC-COVID Rule B...", flush=True)
    trec_ce_c: dict[str, dict[str, float]] = {}
    cursor = 0
    for q in trec_queries:
        qid = q["_id"]
        pids = trec_pools[qid]
        seg = sigmoid_arr(ce_trec_c_logits[cursor : cursor + len(pids)])
        trec_ce_c[qid] = {did: float(v) for did, v in zip(pids, seg)}
        cursor += len(pids)

    ce_sv_all = ce_trec_sv_logits.astype(np.float64)
    ce_fm_all = np.max(ce_trec_br_logits.astype(np.float64), axis=0)
    ce_soft_sv_q, ce_soft_fm_q = {}, {}
    for q in trec_queries:
        qid = q["_id"]
        held_set = set(trec_pools[qid])
        tr_mask = np.array([did not in held_set for did in trec_unique_ids], dtype=bool)
        h_idxs = [trec_did_to_idx[did] for did in trec_pools[qid]]
        mu_s, sd_s, a_s, b_s = fit_1d_platt_trec(ce_sv_all[tr_mask], y_cl_all[tr_mask])
        ce_soft_sv_q[qid] = {did: float(p) for did, p in zip(trec_pools[qid], apply_1d_platt_trec(ce_sv_all[h_idxs], mu_s, sd_s, a_s, b_s))}
        mu_f, sd_f, a_f, b_f = fit_1d_platt_trec(ce_fm_all[tr_mask], y_cl_all[tr_mask])
        ce_soft_fm_q[qid] = {did: float(p) for did, p in zip(trec_pools[qid], apply_1d_platt_trec(ce_fm_all[h_idxs], mu_f, sd_f, a_f, b_f))}

    ce_trec_rule_b = run_trec_rule_suite(
        "RuleB_ClinEvidence_OR_4Concept", trec_queries, trec_pools, trec_qrels, trec_ce_c, p_star_clin, ce_soft_sv_q, alt_soft_by_q=ce_soft_fm_q
    )
    rho_ce_sv = float(spearmanr(ce_sv_all[el_idx], el_hits).statistic)
    rho_ce_fm = float(spearmanr(ce_fm_all[el_idx], el_hits).statistic)
    ce_trec_rule_b["multi_hit_bias_spearman_in_eligible"] = {
        "single_query_rho": round(rho_ce_sv, 4),
        "follow_m_max4_rho": round(rho_ce_fm, 4),
        "bias_reduced_by_follow_m": bool(rho_ce_fm < rho_ce_sv),
    }

    report = {
        "schema_version": "Paper1ColabSprintEvidence@v1",
        "input_bundle_sha256": args.bundle_sha256,
        "input_bundle_files_sha256": bundle_file_sha256,
        "seed": SEED,
        "runtime_seconds": round(time.time() - t_start, 2),
        "stage_timings": stage_timings,
        "hardware_provenance": hw,
        "model_revisions": model_revisions,
        "clef2017_tar_v3": {
            "medcpt_bi_encoder": medcpt_clef_res,
            "bge_reranker_large_cross_encoder": ce_clef_res,
            "hybrid_medcpt_rel_plus_ce_qual": hybrid_clef_res,
        },
        "trec_covid_50topics": {
            "medcpt_bi_encoder": {
                "rule_a_pubmed_metadata": medcpt_trec_rule_a,
                "rule_b_clin_or_4concept": medcpt_trec_rule_b,
            },
            "bge_reranker_large_cross_encoder": {
                "rule_b_clin_or_4concept": ce_trec_rule_b,
            },
        },
    }

    out_name = "paper1_colab_sprint_smoke_result.json" if args.smoke_test else "paper1_colab_sprint_result.json"
    out_file = out_dir / out_name
    out_file.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"\n[DONE] Saved {out_file} ({report['runtime_seconds']}s)", flush=True)

    # Compact console digest for quick inspection in Colab
    for name, res in report["clef2017_tar_v3"].items():
        c0 = res["cells"]["C0_unfiltered_lam0"]
        c1 = res["cells"]["C1_single_add_lam020"]
        c2 = res["cells"]["C2_single_hard_nested_loo"]
        c5 = res["cells"]["C5_exact_filter_oracle_ref"]
        print(
            f"  CLEF [{name}] C0 Ex={c0['l23_exact_count']}/24 (L2={c0['l2_illegal_mean']*100:.1f}%) | "
            f"C1 Ex={c1['l23_exact_count']}/24 (L3={c1['l3_inv_macro']*100:.1f}%, RBO={c1['rbo10_mean']:.3f}) | "
            f"C2 Ex={c2['l23_exact_count']}/24 | C5* H-cNDCG={c5['human_cond_ndcg10_mean']:.3f}",
            flush=True,
        )


if __name__ == "__main__":
    main()
