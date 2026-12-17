#!/usr/bin/env python3
"""Exact-rational (fractions.Fraction) local evaluator for Paper 2 Anchor-A Stage 1.

Strictly privacy-clean and deterministic:
  - Verifies SHA-256 integrity of returned Colab result JSON, embedded scores_s1.npz,
    and private_manifest.json.
  - Computes exact tie-aware rational macro AUROC (g2 vs g1, g2 vs {g0,g1}, {g1,g2} vs g0)
    plus 20,000-rep paired topic bootstrap 95% CIs (seed=20261213).
  - Computes top-10 leak rates (leak@10, leak_g1@10), cond_nDCG@10, raw_nDCG@10,
    fixed-budget r reranking curve (r in {0, 5, 10, 15, 20, 30, 50}), and exact paired diffs.
  - Evaluates pre-committed Go/No-Go gate S1-A vs S1-B (protocol.md Section 4).
  - Runs coupled two-budget <=5-document obstruction certification (reusing theory_cert.py
    read-only) pairing normalized coarse content score `c` with each reranker score.
  - Outputs privacy-clean JSON (zero raw clinical text, zero personal filesystem paths).
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import io
import json
import sys
from collections import Counter
from fractions import Fraction
from pathlib import Path
from typing import Any

import numpy as np

BOOTSTRAP_SEED = 20261213
BOOTSTRAP_REPS = 20000
TOP_K = 10
NDCG_WEIGHT = 1.0 / np.log2(np.arange(2, TOP_K + 2, dtype=np.float64))
BUDGET_GRID = (0, 5, 10, 15, 20, 30, 50)


def _import_theory_cert():
    readout_dir = Path(__file__).resolve().parent.parent / "readout-v2"
    if str(readout_dir) not in sys.path:
        sys.path.insert(0, str(readout_dir))
    import theory_cert  # type: ignore

    return theory_cert


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def exact_tie_aware_auroc(scores: list[Fraction], is_pos: list[bool]) -> tuple[Fraction | None, Fraction]:
    """Return (exact_auroc, exact_tie_rate) using O((P+N) log (P+N)) rank-group sweep."""
    pos_count = sum(1 for flag in is_pos if flag)
    neg_count = len(is_pos) - pos_count
    if pos_count == 0 or neg_count == 0:
        return None, Fraction(0)

    order = sorted(range(len(scores)), key=lambda i: scores[i])
    wins_x2 = 0
    ties = 0
    neg_below = 0
    i = 0
    n = len(order)
    while i < n:
        val = scores[order[i]]
        j = i + 1
        while j < n and scores[order[j]] == val:
            j += 1
        grp_pos = 0
        grp_neg = 0
        for k in range(i, j):
            if is_pos[order[k]]:
                grp_pos += 1
            else:
                grp_neg += 1
        wins_x2 += 2 * grp_pos * neg_below + grp_pos * grp_neg
        ties += grp_pos * grp_neg
        neg_below += grp_neg
        i = j

    denom = pos_count * neg_count
    return Fraction(wins_x2, 2 * denom), Fraction(ties, denom)


def bootstrap_mean_ci(vals: list[float], *, seed: int = BOOTSTRAP_SEED, reps: int = BOOTSTRAP_REPS) -> dict[str, Any]:
    arr = np.array(vals, dtype=np.float64)
    n = len(arr)
    if n == 0:
        return {"n": 0, "mean": None, "lo": None, "hi": None}
    rng = np.random.default_rng(seed)
    idx = rng.integers(0, n, size=(reps, n))
    means = arr[idx].mean(axis=1)
    lo, hi = np.percentile(means, [2.5, 97.5])
    return {
        "n": int(n),
        "mean": round(float(arr.mean()), 6),
        "lo": round(float(lo), 6),
        "hi": round(float(hi), 6),
    }


def exact_frac_summary(fracs: list[Fraction], *, seed: int = BOOTSTRAP_SEED) -> dict[str, Any]:
    n = len(fracs)
    if n == 0:
        return {"n": 0, "mean": None, "lo": None, "hi": None, "exact_mean_num_digits": 0}
    mean_f = sum(fracs, Fraction(0)) / n
    ci = bootstrap_mean_ci([float(x) for x in fracs], seed=seed)
    ci["mean"] = round(float(mean_f), 6)
    if len(str(mean_f.numerator)) <= 120 and len(str(mean_f.denominator)) <= 120:
        ci["exact_fraction"] = f"{mean_f.numerator}/{mean_f.denominator}"
    else:
        ci["exact_fraction_sha256"] = sha256_bytes(f"{mean_f.numerator}/{mean_f.denominator}".encode("ascii"))
    return ci


def compute_ndcg10(gains_sorted_by_rank: np.ndarray, ideal_gains_top10: np.ndarray) -> float | None:
    denom = float(NDCG_WEIGHT[: len(ideal_gains_top10)] @ ideal_gains_top10)
    if denom <= 0.0:
        return None
    ret = gains_sorted_by_rank[:TOP_K]
    return float(NDCG_WEIGHT[: len(ret)] @ np.maximum(ret, 0.0)) / denom


def stable_desc_order(scores: np.ndarray) -> np.ndarray:
    return np.argsort(-scores.astype(np.float64), kind="mergesort")


def rank_metrics_for_order(order: np.ndarray, grades: np.ndarray, full_pool_g2: int) -> dict[str, Any]:
    top10 = order[:TOP_K]
    g10 = grades[top10]
    leak10 = float(np.sum(g10 != 2)) / TOP_K
    leak_g1 = float(np.sum(g10 == 1)) / TOP_K
    leak_g0 = float(np.sum(g10 == 0)) / TOP_K
    prec_g2 = float(np.sum(g10 == 2)) / TOP_K

    cond_gains_top10 = np.where(g10 == 2, 2.0, 0.0)
    raw_gains_top10 = g10.astype(np.float64)

    ideal_cond_pool = np.sort(np.where(grades == 2, 2.0, 0.0))[::-1][:TOP_K]
    ideal_raw_pool = np.sort(grades.astype(np.float64))[::-1][:TOP_K]
    ideal_cond_full = np.full((min(TOP_K, full_pool_g2),), 2.0, dtype=np.float64)

    # Depth inside top-M to find target = min(10, n_g2_in_top_m) eligible trials
    n_g2_pool = int(np.sum(grades == 2))
    target = min(TOP_K, n_g2_pool)
    lmin_in_pool: int | None = None
    seen = 0
    for pos, idx in enumerate(order.tolist(), 1):
        if int(grades[idx]) == 2:
            seen += 1
            if seen == target:
                lmin_in_pool = pos
                break
    return {
        "leak_at10": leak10,
        "leak_g1_at10": leak_g1,
        "leak_g0_at10": leak_g0,
        "precision_g2_at10": prec_g2,
        "cond_ndcg10_in_topm": compute_ndcg10(cond_gains_top10, ideal_cond_pool),
        "cond_ndcg10_full_ideal": compute_ndcg10(cond_gains_top10, ideal_cond_full),
        "raw_ndcg10_in_topm": compute_ndcg10(raw_gains_top10, ideal_raw_pool),
        "reached_10_g2_in_topm": bool(n_g2_pool >= 10),
        "lmin_target_in_topm": lmin_in_pool,
        "exact_10_g2_at10": int(np.sum(g10 == 2) == 10),
        "any_10_g2_at20": int(np.sum(grades[order[:20]] == 2) >= 10),
    }


def unit_quantize(arr: np.ndarray, scale: int = 10000) -> list[Fraction]:
    lo = float(arr.min())
    hi = float(arr.max())
    span = hi - lo
    if span <= 0.0:
        return [Fraction(0) for _ in range(len(arr))]
    return [Fraction(int(round(((float(x) - lo) / span) * scale)), scale) for x in arr]


def run_coupled_certificate_audit(
    topics: list[dict[str, Any]],
    score_key: str,
    *,
    cut_pairs: tuple[tuple[int, int], ...] = ((2, 4), (5, 7)),
    lam_grid: tuple[Fraction, ...] = (Fraction(1, 4), Fraction(1), Fraction(4)),
    eps_grid: tuple[Fraction, ...] = (Fraction(0), Fraction(1, 20), Fraction(1, 10)),
) -> dict[str, Any]:
    tc = _import_theory_cert()
    total_checks = 0
    feasible_count = 0
    infeasible_count = 0
    doc_count_hist: Counter[int] = Counter()
    by_cut: dict[str, dict[str, Any]] = {}
    all_le_5 = True

    for h, h2 in cut_pairs:
        cut_label = f"({h},{h2})"
        cut_stats: dict[str, dict[str, int]] = {}
        eligible_topics = [t for t in topics if int(np.sum(t["grades"] == 2)) >= h2]
        for eps in eps_grid:
            for lam in lam_grid:
                cell_key = f"eps={eps},lam={lam}"
                f_cnt = 0
                inf_cnt = 0
                for t in eligible_topics:
                    b_q = unit_quantize(t["scores"]["biencoder_c"])
                    c_q = unit_quantize(t["scores"][score_key])
                    # Arm 0 fixed to coarse top-(h, h2) (indices 0..h-1 and 0..h2-1 since pre-sorted by coarse c)
                    w0_h = set(range(h))
                    w0_h2 = set(range(h2))
                    # Arm 1 target: ideal coarse-ordered top-(h, h2) grade-2 eligible trials
                    g2_idxs = [i for i, g in enumerate(t["grades"].tolist()) if g == 2]
                    w1_h = set(g2_idxs[:h])
                    w1_h2 = set(g2_idxs[:h2])
                    res = tc.solve_coupled_prefix_feasibility(
                        b_q, c_q, lam, eps, w0_h, w0_h2, w1_h, w1_h2, strict_gap=0
                    )
                    total_checks += 1
                    if res["feasible"]:
                        feasible_count += 1
                        f_cnt += 1
                    else:
                        infeasible_count += 1
                        inf_cnt += 1
                        nd = int(res["obstruction_doc_count"])
                        doc_count_hist[nd] += 1
                        if nd > 5:
                            all_le_5 = False
                cut_stats[cell_key] = {"feasible": f_cnt, "infeasible": inf_cnt, "eligible_topics": len(eligible_topics)}
        by_cut[cut_label] = cut_stats

    return {
        "arm0": "biencoder_c",
        "arm1_signal": score_key,
        "total_checks": total_checks,
        "feasible": feasible_count,
        "infeasible": infeasible_count,
        "all_obstructions_le_5_verified": all_le_5,
        "obstruction_doc_count_histogram": {str(k): int(doc_count_hist.get(k, 0)) for k in sorted(doc_count_hist)},
        "by_cut_and_params": by_cut,
    }


def evaluate_stage1(
    private_manifest_path: Path,
    colab_result_path: Path,
    scores_2021_npz_path: Path | None,
    out_json_path: Path,
) -> dict[str, Any]:
    pm = json.loads(private_manifest_path.read_text(encoding="utf-8"))
    res_bytes = colab_result_path.read_bytes()
    res = json.loads(res_bytes.decode("utf-8"))

    if res["input_bundle_sha256"] != pm["bundle_sha256"]:
        raise ValueError("Bundle SHA-256 mismatch between Colab result and private manifest!")
    if res["blind_input_sha256"] != pm["blind_input_sha256"]:
        raise ValueError("blind_input SHA-256 mismatch!")

    npz_bytes = base64.b64decode(res["scores_npz_b64"])
    if sha256_bytes(npz_bytes) != res["scores_npz_sha256"]:
        raise ValueError("Embedded scores_s1.npz SHA-256 mismatch!")
    s_npz = np.load(io.BytesIO(npz_bytes), allow_pickle=False)
    pair_idx = s_npz["pair_idx"]
    if len(pair_idx) != pm["n_pairs"] or not np.array_equal(pair_idx, np.arange(pm["n_pairs"], dtype=np.int32)):
        raise ValueError("pair_idx ordering mismatch!")

    # Optional full-pool g2 count per topic for full-ideal cond_nDCG@10 parity with Paper 1
    full_pool_g2_by_qid: dict[int, int] = {}
    if scores_2021_npz_path is not None and scores_2021_npz_path.is_file():
        full_npz = np.load(scores_2021_npz_path, allow_pickle=False)
        qids_f = full_npz["qid"].tolist()
        offs_f = full_npz["offsets"].tolist()
        gr_f = full_npz["grade"]
        for i, qid in enumerate(qids_f):
            full_pool_g2_by_qid[int(qid)] = int(np.sum(gr_f[offs_f[i] : offs_f[i + 1]] == 2))

    # Group rows by topic (already sorted by coarse_rank 1..top_m within each topic)
    by_qid: dict[int, list[int]] = {}
    for row in pm["rows"]:
        by_qid.setdefault(int(row["qid"]), []).append(int(row["pair_idx"]))

    systems = [
        "biencoder_c",
        "biencoder_m",
        "biencoder_m_ablation",
        "qwen3_rerank_4b_full",
        "qwen3_rerank_4b_ablation",
        "bge_reranker_v2_m3_full",
    ]
    rows = pm["rows"]
    raw_vecs = {
        "biencoder_c": np.array([r["c_f32"] for r in rows], dtype=np.float32),
        "biencoder_m": np.array([r["m_f32"] for r in rows], dtype=np.float32),
        "biencoder_m_ablation": np.array([r["m_ablation_f32"] for r in rows], dtype=np.float32),
        "qwen3_rerank_4b_full": s_npz["qwen3_full_logit_diff"].astype(np.float32),
        "qwen3_rerank_4b_ablation": s_npz["qwen3_ablation_logit_diff"].astype(np.float32),
        "bge_reranker_v2_m3_full": s_npz["bge_full_logit"].astype(np.float32),
    }

    topics: list[dict[str, Any]] = []
    for qid in sorted(by_qid):
        idxs = by_qid[qid]
        # Verify strictly coarse-rank order 1..M
        assert [rows[i]["coarse_rank"] for i in idxs] == list(range(1, len(idxs) + 1))
        grades = np.array([rows[i]["grade"] for i in idxs], dtype=np.int8)
        t_scores = {sys_name: raw_vecs[sys_name][idxs] for sys_name in systems}
        topics.append({
            "qid": qid,
            "grades": grades,
            "full_pool_g2": full_pool_g2_by_qid.get(qid, int(np.sum(grades == 2))),
            "scores": t_scores,
        })

    per_system: dict[str, Any] = {}
    auroc_g2_g1_by_sys: dict[str, dict[int, Fraction]] = {s: {} for s in systems}
    auroc_g2_rest_by_sys: dict[str, dict[int, Fraction]] = {s: {} for s in systems}
    rank_stats_by_sys: dict[str, list[dict[str, Any]]] = {s: [] for s in systems}

    for sys_name in systems:
        a_21: list[Fraction] = []
        a_21_ties: list[Fraction] = []
        a_2r: list[Fraction] = []
        a_rel0: list[Fraction] = []
        rm_list: list[dict[str, Any]] = []

        for t in topics:
            gr = t["grades"].tolist()
            sc_f = [Fraction(float(x)) for x in t["scores"][sys_name].tolist()]
            # g2 vs g1
            sub_s = [sc_f[i] for i, g in enumerate(gr) if g in (1, 2)]
            sub_p = [gr[i] == 2 for i in range(len(gr)) if gr[i] in (1, 2)]
            au, tr = exact_tie_aware_auroc(sub_s, sub_p)
            if au is not None:
                a_21.append(au)
                a_21_ties.append(tr)
                auroc_g2_g1_by_sys[sys_name][t["qid"]] = au
            # g2 vs {g0, g1}
            au_r, _ = exact_tie_aware_auroc(sc_f, [g == 2 for g in gr])
            if au_r is not None:
                a_2r.append(au_r)
                auroc_g2_rest_by_sys[sys_name][t["qid"]] = au_r
            # {g1, g2} vs g0
            au_0, _ = exact_tie_aware_auroc(sc_f, [g in (1, 2) for g in gr])
            if au_0 is not None:
                a_rel0.append(au_0)

            order = stable_desc_order(t["scores"][sys_name])
            rm_list.append(rank_metrics_for_order(order, t["grades"], t["full_pool_g2"]))

        rank_stats_by_sys[sys_name] = rm_list
        lmins_10 = [r["lmin_target_in_topm"] for r in rm_list if r["reached_10_g2_in_topm"] and r["lmin_target_in_topm"] is not None]
        per_system[sys_name] = {
            "auroc_g2_vs_g1": exact_frac_summary(a_21),
            "tie_rate_g2_vs_g1_mean": round(float(sum(a_21_ties, Fraction(0)) / len(a_21_ties)), 8) if a_21_ties else 0.0,
            "auroc_g2_vs_g01": exact_frac_summary(a_2r),
            "auroc_g12_vs_g0": exact_frac_summary(a_rel0),
            "leak_at10": bootstrap_mean_ci([r["leak_at10"] for r in rm_list]),
            "leak_g1_at10": bootstrap_mean_ci([r["leak_g1_at10"] for r in rm_list]),
            "leak_g0_at10": bootstrap_mean_ci([r["leak_g0_at10"] for r in rm_list]),
            "precision_g2_at10": bootstrap_mean_ci([r["precision_g2_at10"] for r in rm_list]),
            "cond_ndcg10_in_topm": bootstrap_mean_ci([r["cond_ndcg10_in_topm"] for r in rm_list if r["cond_ndcg10_in_topm"] is not None]),
            "cond_ndcg10_full_ideal": bootstrap_mean_ci([r["cond_ndcg10_full_ideal"] for r in rm_list if r["cond_ndcg10_full_ideal"] is not None]),
            "raw_ndcg10_in_topm": bootstrap_mean_ci([r["raw_ndcg10_in_topm"] for r in rm_list if r["raw_ndcg10_in_topm"] is not None]),
            "exact_10_g2_at10_topics": int(sum(r["exact_10_g2_at10"] for r in rm_list)),
            "any_10_g2_at20_topics": int(sum(r["any_10_g2_at20"] for r in rm_list)),
            "lmin_10_topics_with_ge10_g2": len(lmins_10),
            "lmin_10_median": float(np.median(lmins_10)) if lmins_10 else None,
            "lmin_10_p90": float(np.percentile(lmins_10, 90)) if lmins_10 else None,
        }

    # Paired contrasts
    contrast_pairs = [
        ("qwen3_rerank_4b_full", "qwen3_rerank_4b_ablation"),
        ("qwen3_rerank_4b_full", "biencoder_m"),
        ("qwen3_rerank_4b_full", "biencoder_c"),
        ("qwen3_rerank_4b_full", "bge_reranker_v2_m3_full"),
        ("bge_reranker_v2_m3_full", "biencoder_m"),
        ("bge_reranker_v2_m3_full", "biencoder_c"),
    ]
    contrasts: dict[str, Any] = {}
    for a_name, b_name in contrast_pairs:
        shared_21 = sorted(set(auroc_g2_g1_by_sys[a_name]) & set(auroc_g2_g1_by_sys[b_name]))
        diffs_21 = [auroc_g2_g1_by_sys[a_name][q] - auroc_g2_g1_by_sys[b_name][q] for q in shared_21]
        shared_2r = sorted(set(auroc_g2_rest_by_sys[a_name]) & set(auroc_g2_rest_by_sys[b_name]))
        diffs_2r = [auroc_g2_rest_by_sys[a_name][q] - auroc_g2_rest_by_sys[b_name][q] for q in shared_2r]
        leak_diff = [
            rank_stats_by_sys[a_name][i]["leak_at10"] - rank_stats_by_sys[b_name][i]["leak_at10"]
            for i in range(len(topics))
        ]
        leak_g1_diff = [
            rank_stats_by_sys[a_name][i]["leak_g1_at10"] - rank_stats_by_sys[b_name][i]["leak_g1_at10"]
            for i in range(len(topics))
        ]
        contrasts[f"{a_name}_minus_{b_name}"] = {
            "auroc_g2_vs_g1": {
                **exact_frac_summary(diffs_21),
                "wins": int(sum(1 for d in diffs_21 if d > 0)),
                "losses": int(sum(1 for d in diffs_21 if d < 0)),
                "ties": int(sum(1 for d in diffs_21 if d == 0)),
            },
            "auroc_g2_vs_g01": exact_frac_summary(diffs_2r),
            "leak_at10_diff": bootstrap_mean_ci(leak_diff),
            "leak_g1_at10_diff": bootstrap_mean_ci(leak_g1_diff),
        }

    # Fixed-budget reranking curve: rerank only coarse top-r, leave r..M-1 in coarse order
    budget_curves: dict[str, list[dict[str, Any]]] = {}
    for sys_name in ("qwen3_rerank_4b_full", "qwen3_rerank_4b_ablation", "bge_reranker_v2_m3_full"):
        curve: list[dict[str, Any]] = []
        for r in BUDGET_GRID:
            leaks = []
            leaks_g1 = []
            prec = []
            cndcg = []
            for t in topics:
                m = len(t["grades"])
                if r == 0:
                    order = np.arange(m, dtype=np.int64)
                else:
                    rr = min(r, m)
                    head_ord = stable_desc_order(t["scores"][sys_name][:rr])
                    tail_ord = np.arange(rr, m, dtype=np.int64)
                    order = np.concatenate([head_ord, tail_ord])
                rm = rank_metrics_for_order(order, t["grades"], t["full_pool_g2"])
                leaks.append(rm["leak_at10"])
                leaks_g1.append(rm["leak_g1_at10"])
                prec.append(rm["precision_g2_at10"])
                if rm["cond_ndcg10_full_ideal"] is not None:
                    cndcg.append(rm["cond_ndcg10_full_ideal"])
            curve.append({
                "budget_r": r,
                "precision_g2_at10": round(float(np.mean(prec)), 6),
                "leak_at10": round(float(np.mean(leaks)), 6),
                "leak_g1_at10": round(float(np.mean(leaks_g1)), 6),
                "cond_ndcg10_full_ideal": round(float(np.mean(cndcg)), 6),
            })
        budget_curves[sys_name] = curve

    # Pre-committed Go/No-Go gate (protocol.md Section 4)
    best_ce = max(
        ("qwen3_rerank_4b_full", "bge_reranker_v2_m3_full"),
        key=lambda s: per_system[s]["auroc_g2_vs_g1"]["mean"],
    )
    best_a21 = per_system[best_ce]["auroc_g2_vs_g1"]["mean"]
    best_lg1 = per_system[best_ce]["leak_g1_at10"]["mean"]
    gate_s1_a = bool(best_a21 < 0.80 or best_lg1 >= 0.20)

    # Exact rational coupled two-budget <=5-doc certificate audit
    certs = {
        "qwen3_rerank_4b_full": run_coupled_certificate_audit(topics, "qwen3_rerank_4b_full"),
        "bge_reranker_v2_m3_full": run_coupled_certificate_audit(topics, "bge_reranker_v2_m3_full"),
    }

    report = {
        "schema_version": "AnchorAS1EvalReport@v1",
        "provenance": {
            "source_frozen_input_sha256": pm["source_frozen_input_sha256"],
            "source_scores_2021_sha256": pm["source_scores_2021_sha256"],
            "bundle_sha256": pm["bundle_sha256"],
            "blind_input_sha256": pm["blind_input_sha256"],
            "colab_result_sha256": sha256_bytes(res_bytes),
            "scores_npz_sha256": res["scores_npz_sha256"],
            "sealed_2022_untouched": True,
            "model_revisions": res["model_revisions"],
            "hardware_provenance": res["hardware_provenance"],
            "runs_meta": res["runs"],
            "total_gpu_wall_sec": res["total_wall_sec"],
        },
        "cohort": {
            "year": 2021,
            "split": "dev_top50",
            "n_topics": len(topics),
            "top_m": pm["top_m"],
            "n_pairs": pm["n_pairs"],
            "n_unique_docs": pm["n_unique_docs"],
            "grade_counts": pm["grade_counts"],
            "topics_with_both_g1_and_g2": len(auroc_g2_g1_by_sys["biencoder_c"]),
            "topics_with_ge10_g2_in_topm": int(sum(1 for t in topics if int(np.sum(t["grades"] == 2)) >= 10)),
        },
        "gate_decision": {
            "best_full_cross_encoder": best_ce,
            "best_auroc_g2_vs_g1": best_a21,
            "best_leak_g1_at10": best_lg1,
            "threshold_a21_lt": 0.80,
            "threshold_leak_g1_ge": 0.20,
            "verdict": "S1-A_HEADROOM_REMAINS" if gate_s1_a else "S1-B_HOLISTIC_SATURATED",
            "interpretation": (
                "Holistic scalar cross-encoders retain substantial hard near-neighbor headroom; "
                "proceed to Stage 2 decomposed clause-anchored verifier targeting failure slices."
                if gate_s1_a
                else "Holistic cross-encoders saturate raw scalar AUROC and leak_g1; "
                "pivot Stage 2 toward budget efficiency, calibrated abstention, and verbatim span verifiability."
            ),
        },
        "per_system": per_system,
        "paired_contrasts": contrasts,
        "fixed_budget_curves": budget_curves,
        "coupled_two_budget_certificates": certs,
    }
    out_text = json.dumps(report, indent=2, sort_keys=True) + "\n"
    out_json_path.parent.mkdir(parents=True, exist_ok=True)
    out_json_path.write_text(out_text, encoding="utf-8")
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--private-manifest", type=Path, required=True)
    parser.add_argument("--colab-result", type=Path, required=True)
    parser.add_argument("--scores-2021-npz", type=Path, default=None)
    parser.add_argument("--out-json", type=Path, required=True)
    args = parser.parse_args()

    report = evaluate_stage1(
        private_manifest_path=args.private_manifest.expanduser().resolve(),
        colab_result_path=args.colab_result.expanduser().resolve(),
        scores_2021_npz_path=args.scores_2021_npz.expanduser().resolve() if args.scores_2021_npz else None,
        out_json_path=args.out_json.expanduser().resolve(),
    )
    print(json.dumps({
        "gate_decision": report["gate_decision"],
        "summary": {
            k: {
                "a21": v["auroc_g2_vs_g1"]["mean"],
                "a21_ci": [v["auroc_g2_vs_g1"]["lo"], v["auroc_g2_vs_g1"]["hi"]],
                "leak10": v["leak_at10"]["mean"],
                "leak_g1_10": v["leak_g1_at10"]["mean"],
                "p_g2_10": v["precision_g2_at10"]["mean"],
                "cndcg10_full": v["cond_ndcg10_full_ideal"]["mean"],
            }
            for k, v in report["per_system"].items()
        },
        "certs": {
            k: {ck: cv for ck, cv in v.items() if ck != "by_cut_and_params"}
            for k, v in report["coupled_two_budget_certificates"].items()
        },
    }, indent=2))


if __name__ == "__main__":
    main()
