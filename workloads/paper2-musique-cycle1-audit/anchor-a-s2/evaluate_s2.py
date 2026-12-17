#!/usr/bin/env python3
"""Exact-rational (fractions.Fraction) local evaluator for Paper 2 Anchor-A Stage 2.

Compares:
  - Stage 0/1 baselines (biencoder_c, biencoder_m, qwen3_rerank_4b_full/ablation, bge_reranker_v2_m3)
  - Stage 2 holistic 4B judge (H3 3-way, H2 forced-binary, content-free calibrated H3)
  - Stage 2 deterministic age/sex regex metadata filter
  - Stage 2 decomposed clause-anchored 4B verifier (D3 probabilistic conjunction, calibrated D3,
    length-normalized D3, worst-clause min, asymmetric abstention, no-flip ablation, section ablations,
    post-hoc 2-way renorm ablation, and D2 forced-binary ablation)
  - Nested 5-fold topic-CV cascades combining qwen3_rerank_4b_full + Stage-2 verifier (zero leakage)

Strictly privacy-clean: outputs only IDs, exact metrics, distributions, and CIs (no raw text).
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import io
import json
import math
import sys
from fractions import Fraction
from pathlib import Path
from typing import Any

import numpy as np

PKG_DIR = Path(__file__).resolve().parent
S1_DIR = PKG_DIR.parent / "anchor-a-s1"
for d in (PKG_DIR, S1_DIR):
    if str(d) not in sys.path:
        sys.path.insert(0, str(d))

from clause_parser import check_demographic_violation  # type: ignore
from evaluate_s1 import (  # type: ignore
    bootstrap_mean_ci,
    exact_frac_summary,
    exact_tie_aware_auroc,
    rank_metrics_for_order,
    stable_desc_order,
)

BUDGET_GRID_20 = (0, 5, 10, 15, 20)
EPS_PROB = 1e-6


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def softmax_np(x: np.ndarray) -> np.ndarray:
    m = np.max(x, axis=-1, keepdims=True)
    e = np.exp(x - m)
    return e / np.sum(e, axis=-1, keepdims=True)


def orient_clause_probs(
    probs: np.ndarray,
    sections: list[str],
    *,
    flip_exc: bool = True,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Map clause (p_A, p_B[, p_C]) -> (p_pass, p_fail, p_unk) with optional deterministic EXC flip."""
    p_a = probs[:, 0]
    p_b = probs[:, 1]
    p_c = probs[:, 2] if probs.shape[1] >= 3 else np.zeros_like(p_a)
    if not flip_exc:
        return p_a.copy(), p_b.copy(), p_c.copy()
    is_exc = np.array([s == "EXC" for s in sections], dtype=bool)
    p_pass = np.where(is_exc, p_b, p_a)
    p_fail = np.where(is_exc, p_a, p_b)
    return p_pass, p_fail, p_c.copy()


def log_conjunction(p_fail: np.ndarray, p_unk: np.ndarray | None = None, sections: list[str] | None = None,
                    beta_inc: float = 0.0, beta_exc: float = 0.0, normalize: bool = False) -> float:
    if len(p_fail) == 0:
        return 0.0
    if p_unk is not None and sections is not None and (beta_inc > 0.0 or beta_exc > 0.0):
        is_exc = np.array([s == "EXC" for s in sections], dtype=bool)
        beta = np.where(is_exc, beta_exc, beta_inc)
        surv = np.clip(1.0 - p_fail - beta * p_unk, EPS_PROB, 1.0)
    else:
        surv = np.clip(1.0 - p_fail, EPS_PROB, 1.0)
    val = float(np.sum(np.log(surv)))
    return val / len(p_fail) if normalize else val


def aggregate_decomposed_scores(
    logits: np.ndarray,
    offsets: np.ndarray,
    rows: list[dict[str, Any]],
    cal_logits: list[float] | None,
    prefix: str,
) -> tuple[dict[str, np.ndarray], dict[str, Any]]:
    n = len(rows)
    is_3way = logits.shape[1] >= 3
    out: dict[str, np.ndarray] = {}
    keys = [
        f"{prefix}_conj",
        f"{prefix}_mean_log_surv",
        f"{prefix}_min",
        f"{prefix}_noflip",
        f"{prefix}_meta_only",
        f"{prefix}_text_only",
        f"{prefix}_inc_only",
        f"{prefix}_exc_only",
        f"{prefix}_pass_minus_fail",
    ]
    if is_3way:
        keys.extend([
            f"{prefix}_conj_cal",
            f"{prefix}_asym_b015",
            f"{prefix}_asym_b025",
            f"{prefix}_asym_b050",
            f"{prefix}_asym_sym025",
            f"{prefix}_renorm_2way",
            f"{prefix}_topic_diff",
            f"{prefix}_topic_pA",
            f"{prefix}_conj_incl_topic",
        ])
    for k in keys:
        out[k] = np.empty((n,), dtype=np.float64)

    cal_arr = np.array(cal_logits, dtype=np.float64) if cal_logits is not None else None

    # Section x grade probability accumulator for clause-level diagnostic
    acc: dict[str, dict[str, list[float]]] = {}
    for sec in ("TOPIC", "META", "INC", "EXC"):
        acc[sec] = {str(g): [0.0, 0.0, 0.0, 0.0] for g in (0, 1, 2)}  # sum_pass, sum_fail, sum_unk, count

    for i, r in enumerate(rows):
        s, e = int(offsets[i]), int(offsets[i + 1])
        secs = r["clause_sections"]
        assert e - s == len(secs)
        sub = logits[s:e].astype(np.float64)
        probs = softmax_np(sub)
        p_pass, p_fail, p_unk = orient_clause_probs(probs, secs, flip_exc=True)
        _, p_fail_nf, _ = orient_clause_probs(probs, secs, flip_exc=False)

        sec_arr = np.array(secs)
        m_topic = sec_arr == "TOPIC"
        m_elig = ~m_topic  # exclude TOPIC from pure eligibility conj unless explicitly requested
        m_meta = sec_arr == "META"
        m_inc = sec_arr == "INC"
        m_exc = sec_arr == "EXC"
        m_text = m_inc | m_exc
        elig_secs = [s for s in secs if s != "TOPIC"]

        out[f"{prefix}_conj"][i] = log_conjunction(p_fail[m_elig])
        out[f"{prefix}_mean_log_surv"][i] = log_conjunction(p_fail[m_elig], normalize=True)
        out[f"{prefix}_min"][i] = -float(np.max(p_fail[m_elig])) if np.any(m_elig) else 0.0
        out[f"{prefix}_noflip"][i] = log_conjunction(p_fail_nf[m_elig])
        out[f"{prefix}_meta_only"][i] = log_conjunction(p_fail[m_meta])
        out[f"{prefix}_text_only"][i] = log_conjunction(p_fail[m_text])
        out[f"{prefix}_inc_only"][i] = log_conjunction(p_fail[m_inc])
        out[f"{prefix}_exc_only"][i] = log_conjunction(p_fail[m_exc])
        m_req = m_meta | m_inc
        out[f"{prefix}_pass_minus_fail"][i] = float(np.sum(p_pass[m_req]) - np.sum(p_fail[m_elig]))

        if is_3way:
            if cal_arr is not None:
                c_probs = softmax_np(sub - cal_arr[None, :])
                _, cp_fail, _ = orient_clause_probs(c_probs, secs, flip_exc=True)
                out[f"{prefix}_conj_cal"][i] = log_conjunction(cp_fail[m_elig])
            else:
                out[f"{prefix}_conj_cal"][i] = out[f"{prefix}_conj"][i]
            out[f"{prefix}_asym_b015"][i] = log_conjunction(p_fail[m_elig], p_unk[m_elig], elig_secs, beta_inc=0.15, beta_exc=0.0)
            out[f"{prefix}_asym_b025"][i] = log_conjunction(p_fail[m_elig], p_unk[m_elig], elig_secs, beta_inc=0.25, beta_exc=0.0)
            out[f"{prefix}_asym_b050"][i] = log_conjunction(p_fail[m_elig], p_unk[m_elig], elig_secs, beta_inc=0.50, beta_exc=0.0)
            out[f"{prefix}_asym_sym025"][i] = log_conjunction(p_fail[m_elig], p_unk[m_elig], elig_secs, beta_inc=0.25, beta_exc=0.25)
            p2 = softmax_np(sub[m_elig, :2])
            _, p2_fail, _ = orient_clause_probs(p2, elig_secs, flip_exc=True)
            out[f"{prefix}_renorm_2way"][i] = log_conjunction(p2_fail)
            if np.any(m_topic):
                t_sub = sub[m_topic]
                t_pr = probs[m_topic]
                out[f"{prefix}_topic_diff"][i] = float(np.mean(t_sub[:, 0] - t_sub[:, 1]))
                out[f"{prefix}_topic_pA"][i] = float(np.mean(t_pr[:, 0]))
            else:
                out[f"{prefix}_topic_diff"][i] = 0.0
                out[f"{prefix}_topic_pA"][i] = 0.5
            out[f"{prefix}_conj_incl_topic"][i] = log_conjunction(p_fail)

        g_str = str(r["grade"])
        for j, sec in enumerate(secs):
            if sec in acc:
                acc[sec][g_str][0] += float(p_pass[j])
                acc[sec][g_str][1] += float(p_fail[j])
                acc[sec][g_str][2] += float(p_unk[j])
                acc[sec][g_str][3] += 1.0

    dist_summary: dict[str, Any] = {}
    for sec in ("TOPIC", "META", "INC", "EXC"):
        dist_summary[sec] = {}
        for g_str in ("0", "1", "2"):
            sp, sf, su, cnt = acc[sec][g_str]
            dist_summary[sec][g_str] = {
                "n_clauses": int(cnt),
                "mean_p_pass": round(sp / cnt, 4) if cnt else None,
                "mean_p_fail": round(sf / cnt, 4) if cnt else None,
                "mean_p_unk": round(su / cnt, 4) if cnt else None,
            }
    return out, dist_summary


def zscore_within_topic(vals: np.ndarray) -> np.ndarray:
    sd = float(np.std(vals))
    if sd <= 1e-12:
        return np.zeros_like(vals, dtype=np.float64)
    return (vals - float(np.mean(vals))) / sd


def eval_pool(
    topics: list[dict[str, Any]],
    system_names: list[str],
    all_scores: dict[str, np.ndarray],
    pool_filter_key: str | None,
    *,
    order_key: str | None = None,
    contrast_pairs: list[tuple[str, str]] | None = None,
) -> dict[str, Any]:
    sub_topics: list[dict[str, Any]] = []
    for t in topics:
        idxs = [r["s2_idx"] for r in t["rows"] if pool_filter_key is None or r[pool_filter_key]]
        if order_key is not None:
            idxs = sorted(idxs, key=lambda idx: (-float(all_scores[order_key][idx]), t["row_map"][idx]["coarse_rank"]))
        grades = np.array([t["row_map"][idx]["grade"] for idx in idxs], dtype=np.int8)
        sub_topics.append({
            "qid": t["qid"],
            "idxs": idxs,
            "grades": grades,
            "full_pool_g2": t["full_pool_g2"],
        })

    per_sys: dict[str, Any] = {}
    a21_map: dict[str, dict[int, Fraction]] = {s: {} for s in system_names}
    a2r_map: dict[str, dict[int, Fraction]] = {s: {} for s in system_names}
    rm_map: dict[str, list[dict[str, Any]]] = {s: [] for s in system_names}

    for sname in system_names:
        a21: list[Fraction] = []
        a2r: list[Fraction] = []
        a12: list[Fraction] = []
        rms: list[dict[str, Any]] = []
        for st in sub_topics:
            vals = np.array([all_scores[sname][idx] for idx in st["idxs"]], dtype=np.float64)
            gr = st["grades"].tolist()
            sc_f = [Fraction(float(v)) for v in vals.tolist()]

            au, _ = exact_tie_aware_auroc(
                [sc_f[i] for i, g in enumerate(gr) if g in (1, 2)],
                [g == 2 for g in gr if g in (1, 2)],
            )
            if au is not None:
                a21.append(au)
                a21_map[sname][st["qid"]] = au
            aur, _ = exact_tie_aware_auroc(sc_f, [g == 2 for g in gr])
            if aur is not None:
                a2r.append(aur)
                a2r_map[sname][st["qid"]] = aur
            au0, _ = exact_tie_aware_auroc(sc_f, [g in (1, 2) for g in gr])
            if au0 is not None:
                a12.append(au0)

            ord_arr = stable_desc_order(vals)
            rms.append(rank_metrics_for_order(ord_arr, st["grades"], st["full_pool_g2"]))
        rm_map[sname] = rms
        per_sys[sname] = {
            "auroc_g2_vs_g1": exact_frac_summary(a21),
            "auroc_g2_vs_g01": exact_frac_summary(a2r),
            "auroc_g12_vs_g0": exact_frac_summary(a12),
            "leak_at10": bootstrap_mean_ci([r["leak_at10"] for r in rms]),
            "leak_g1_at10": bootstrap_mean_ci([r["leak_g1_at10"] for r in rms]),
            "leak_g0_at10": bootstrap_mean_ci([r["leak_g0_at10"] for r in rms]),
            "precision_g2_at10": bootstrap_mean_ci([r["precision_g2_at10"] for r in rms]),
            "cond_ndcg10_full_ideal": bootstrap_mean_ci([r["cond_ndcg10_full_ideal"] for r in rms if r["cond_ndcg10_full_ideal"] is not None]),
            "exact_10_g2_at10_topics": int(sum(r["exact_10_g2_at10"] for r in rms)),
        }

    # Fixed-budget r curves (only if pool has a fixed initial order_key)
    curves: dict[str, list[dict[str, Any]]] = {}
    if order_key is not None:
        for sname in system_names:
            if sname == order_key:
                continue
            pts = []
            for r in BUDGET_GRID_20:
                leaks, lg1s, precs, cndcgs = [], [], [], []
                for st in sub_topics:
                    m = len(st["grades"])
                    if r == 0:
                        ord_arr = np.arange(m, dtype=np.int64)
                    else:
                        rr = min(r, m)
                        head_vals = np.array([all_scores[sname][idx] for idx in st["idxs"][:rr]], dtype=np.float64)
                        ord_arr = np.concatenate([stable_desc_order(head_vals), np.arange(rr, m, dtype=np.int64)])
                    rm = rank_metrics_for_order(ord_arr, st["grades"], st["full_pool_g2"])
                    leaks.append(rm["leak_at10"])
                    lg1s.append(rm["leak_g1_at10"])
                    precs.append(rm["precision_g2_at10"])
                    if rm["cond_ndcg10_full_ideal"] is not None:
                        cndcgs.append(rm["cond_ndcg10_full_ideal"])
                pts.append({
                    "r": r,
                    "p_g2_at10": round(float(np.mean(precs)), 6),
                    "leak_at10": round(float(np.mean(leaks)), 6),
                    "leak_g1_at10": round(float(np.mean(lg1s)), 6),
                    "cond_ndcg10": round(float(np.mean(cndcgs)), 6),
                })
            curves[sname] = pts

    contrasts: dict[str, Any] = {}
    for a, b in (contrast_pairs or []):
        if a not in a21_map or b not in a21_map:
            continue
        sh = sorted(set(a21_map[a]) & set(a21_map[b]))
        d21 = [a21_map[a][q] - a21_map[b][q] for q in sh]
        dl = [rm_map[a][i]["leak_at10"] - rm_map[b][i]["leak_at10"] for i in range(len(sub_topics))]
        dlg1 = [rm_map[a][i]["leak_g1_at10"] - rm_map[b][i]["leak_g1_at10"] for i in range(len(sub_topics))]
        dcndcg = [
            rm_map[a][i]["cond_ndcg10_full_ideal"] - rm_map[b][i]["cond_ndcg10_full_ideal"]
            for i in range(len(sub_topics))
            if rm_map[a][i]["cond_ndcg10_full_ideal"] is not None and rm_map[b][i]["cond_ndcg10_full_ideal"] is not None
        ]
        contrasts[f"{a}_minus_{b}"] = {
            "dA21": {
                **exact_frac_summary(d21),
                "W": int(sum(1 for x in d21 if x > 0)),
                "L": int(sum(1 for x in d21 if x < 0)),
                "T": int(sum(1 for x in d21 if x == 0)),
            },
            "dLeak10": bootstrap_mean_ci(dl),
            "dLeakG1_10": bootstrap_mean_ci(dlg1),
            "dCondNDCG10": bootstrap_mean_ci(dcndcg),
        }

    return {
        "n_topics": len(sub_topics),
        "n_pairs": int(sum(len(st["idxs"]) for st in sub_topics)),
        "per_system": per_sys,
        "paired_contrasts": contrasts,
        "fixed_budget_curves": curves,
    }


def nested_cv_combine(
    topics: list[dict[str, Any]],
    base_scores: np.ndarray,
    add_scores: np.ndarray,
    pool_filter_key: str,
    lam_grid: tuple[float, ...] = (0.0, 0.1, 0.25, 0.5, 1.0, 2.0, 4.0, 8.0),
    n_folds: int = 5,
) -> tuple[np.ndarray, list[float]]:
    """5-fold topic-grouped CV combining z-scored base + lam * z-scored add (optimizing g2 vs g1 AUROC)."""
    n_total = len(base_scores)
    oof = np.zeros((n_total,), dtype=np.float64)
    chosen_lams: list[float] = []

    # Precompute within-topic z-scored vectors on the specified pool
    z_base: dict[int, tuple[list[int], np.ndarray, np.ndarray]] = {}
    z_add: dict[int, np.ndarray] = {}
    for t in topics:
        idxs = [r["s2_idx"] for r in t["rows"] if r[pool_filter_key]]
        gr = np.array([t["row_map"][i]["grade"] for i in idxs], dtype=np.int8)
        zb = zscore_within_topic(np.array([base_scores[i] for i in idxs], dtype=np.float64))
        za = zscore_within_topic(np.array([add_scores[i] for i in idxs], dtype=np.float64))
        z_base[t["qid"]] = (idxs, gr, zb)
        z_add[t["qid"]] = za

    qids = [t["qid"] for t in topics]
    for fold in range(n_folds):
        val_q = [q for idx, q in enumerate(qids) if idx % n_folds == fold]
        tr_q = [q for idx, q in enumerate(qids) if idx % n_folds != fold]
        best_lam = 0.0
        best_au = -1.0
        for lam in lam_grid:
            aus = []
            for q in tr_q:
                _, gr, zb = z_base[q]
                comb = zb + lam * z_add[q]
                mask = (gr == 1) | (gr == 2)
                if not np.any(gr == 2) or not np.any(gr == 1):
                    continue
                au, _ = exact_tie_aware_auroc([Fraction(float(v)) for v in comb[mask]], [int(g) == 2 for g in gr[mask]])
                if au is not None:
                    aus.append(float(au))
            m_au = float(np.mean(aus)) if aus else 0.0
            if m_au > best_au:
                best_au = m_au
                best_lam = lam
        chosen_lams.append(best_lam)
        for q in val_q:
            idxs, _, zb = z_base[q]
            comb = zb + best_lam * z_add[q]
            for j, pi in enumerate(idxs):
                oof[pi] = comb[j]
    return oof, chosen_lams


def evaluate_stage2(
    private_manifest_path: Path,
    colab_result_path: Path,
    scores_2021_npz_path: Path | None,
    out_json_path: Path,
) -> dict[str, Any]:
    pm = json.loads(private_manifest_path.read_text(encoding="utf-8"))
    res_bytes = colab_result_path.read_bytes()
    res = json.loads(res_bytes.decode("utf-8"))
    if res["input_bundle_sha256"] != pm["bundle_sha256"]:
        raise ValueError("Bundle SHA-256 mismatch!")
    if res["blind_input_sha256"] != pm["blind_input_sha256"]:
        raise ValueError("blind_input SHA-256 mismatch!")
    npz_bytes = base64.b64decode(res["scores_npz_b64"])
    if sha256_bytes(npz_bytes) != res["scores_npz_sha256"]:
        raise ValueError("scores_npz SHA-256 mismatch!")
    npz = np.load(io.BytesIO(npz_bytes), allow_pickle=False)

    rows = pm["rows"]
    n = len(rows)
    demos = pm["patient_demographics"]

    all_scores: dict[str, np.ndarray] = {
        "biencoder_c": np.array([r["c_f32"] for r in rows], dtype=np.float64),
        "biencoder_m": np.array([r["m_f32"] for r in rows], dtype=np.float64),
        "qwen3_rerank_4b_ablation": np.array([r["qwen3_abl_f32"] for r in rows], dtype=np.float64),
        "qwen3_rerank_4b_full": np.array([r["qwen3_full_f32"] for r in rows], dtype=np.float64),
        "bge_reranker_v2_m3_full": np.array([r["bge_full_f32"] for r in rows], dtype=np.float64),
    }

    # Deterministic demographic regex baseline
    demo_viol = np.array(
        [1.0 if check_demographic_violation(demos[str(r["qid"])], r["trial_meta"])["violated"] else 0.0 for r in rows],
        dtype=np.float64,
    )
    all_scores["meta_regex_only"] = -demo_viol
    all_scores["rerank_plus_meta_regex"] = all_scores["qwen3_rerank_4b_full"] - 10.0 * demo_viol

    clause_dists: dict[str, Any] = {}
    passes = set(res["passes"])
    for dname in ("D3", "D3_V2", "D2"):
        if dname in passes:
            ds, dd = aggregate_decomposed_scores(
                npz[f"{dname}_logits"], npz[f"{dname}_offsets"], rows, res["runs"][dname].get("calibration_logits_na"), dname
            )
            all_scores.update(ds)
            clause_dists[dname] = dd
    if "H3" in passes:
        hl = npz["H3_logits"].astype(np.float64)
        hp = softmax_np(hl)
        all_scores["H3_diff"] = hl[:, 0] - hl[:, 1]
        all_scores["H3_surv"] = np.log(np.clip(1.0 - hp[:, 1], EPS_PROB, 1.0))
        all_scores["H3_pA"] = hp[:, 0]
        cal = res["runs"]["H3"].get("calibration_logits_na")
        if cal is not None:
            all_scores["H3_diff_cal"] = (hl[:, 0] - cal[0]) - (hl[:, 1] - cal[1])
    if "H2" in passes:
        hl = npz["H2_logits"].astype(np.float64)
        all_scores["H2_diff"] = hl[:, 0] - hl[:, 1]

    # Full-pool g2 counts for full-ideal cond_nDCG@10 parity
    full_pool_g2: dict[int, int] = {}
    if scores_2021_npz_path is not None and scores_2021_npz_path.is_file():
        fnpz = np.load(scores_2021_npz_path, allow_pickle=False)
        for i, qid in enumerate(fnpz["qid"].tolist()):
            full_pool_g2[int(qid)] = int(np.sum(fnpz["grade"][fnpz["offsets"][i] : fnpz["offsets"][i + 1]] == 2))

    by_q: dict[int, list[dict[str, Any]]] = {}
    for r in rows:
        by_q.setdefault(int(r["qid"]), []).append(r)
    topics = [
        {
            "qid": qid,
            "rows": sorted(qrows, key=lambda r: r["coarse_rank"]),
            "row_map": {r["s2_idx"]: r for r in qrows},
            "full_pool_g2": full_pool_g2.get(qid, int(sum(1 for r in qrows if r["grade"] == 2))),
        }
        for qid, qrows in sorted(by_q.items())
    ]

    # Nested 5-fold topic-CV cascades on qwen3_top20 and coarse_top20
    cv_info: dict[str, Any] = {}
    for pool_tag, fkey, base_key in (
        ("q20", "in_qwen3_top_m", "qwen3_rerank_4b_full"),
        ("c20", "in_coarse_top_m", "biencoder_c"),
    ):
        for add_key in ("D3_conj", "D3_min", "D3_asym_b025", "H3_diff"):
            if add_key in all_scores:
                oof, lams = nested_cv_combine(topics, all_scores[base_key], all_scores[add_key], fkey)
                sname = f"cv_{pool_tag}_{base_key.split('_')[0]}+{add_key}"
                all_scores[sname] = oof
                cv_info[sname] = {"fold_lams": lams}

    common_contrasts = [
        ("D3_conj", "H3_diff"),
        ("D3_conj", "D2_conj"),
        ("D3_conj", "D3_noflip"),
        ("D3_conj", "D3_renorm_2way"),
        ("D3_conj", "D3_meta_only"),
        ("D3_conj", "D3_text_only"),
        ("D3_conj", "qwen3_rerank_4b_full"),
        ("D3_asym_b025", "D3_conj"),
        ("D3_asym_b025", "qwen3_rerank_4b_full"),
        ("D3_min", "qwen3_rerank_4b_full"),
        ("H3_diff", "H2_diff"),
        ("H3_diff", "qwen3_rerank_4b_full"),
        ("rerank_plus_meta_regex", "qwen3_rerank_4b_full"),
    ]

    q20_systems = [k for k in all_scores if not k.startswith("cv_c20_")]
    c20_systems = [k for k in all_scores if not k.startswith("cv_q20_")]
    union_systems = [k for k in all_scores if not k.startswith("cv_")]

    q20_res = eval_pool(
        topics, q20_systems, all_scores, "in_qwen3_top_m",
        order_key="qwen3_rerank_4b_full",
        contrast_pairs=common_contrasts + [
            ("cv_q20_qwen3+D3_conj", "qwen3_rerank_4b_full"),
            ("cv_q20_qwen3+D3_conj", "cv_q20_qwen3+H3_diff"),
            ("cv_q20_qwen3+D3_asym_b025", "qwen3_rerank_4b_full"),
            ("cv_q20_qwen3+H3_diff", "qwen3_rerank_4b_full"),
        ],
    )
    c20_res = eval_pool(
        topics, c20_systems, all_scores, "in_coarse_top_m",
        order_key="biencoder_c",
        contrast_pairs=common_contrasts + [
            ("cv_c20_biencoder+D3_conj", "biencoder_c"),
            ("cv_c20_biencoder+D3_conj", "qwen3_rerank_4b_full"),
        ],
    )
    union_res = eval_pool(topics, union_systems, all_scores, None, order_key=None, contrast_pairs=common_contrasts)

    report = {
        "schema_version": "AnchorAS2EvalReport@v1",
        "provenance": {
            "source_s1_bundle_sha256": pm["source_s1_bundle_sha256"],
            "source_s1_result_sha256": pm["source_s1_result_sha256"],
            "s2_bundle_sha256": pm["bundle_sha256"],
            "s2_result_sha256": sha256_bytes(res_bytes),
            "scores_npz_sha256": res["scores_npz_sha256"],
            "sealed_2022_untouched": True,
            "model_revisions": res["model_revisions"],
            "hardware_provenance": res["hardware_provenance"],
            "runs_meta": res["runs"],
            "total_gpu_wall_sec": res["total_wall_sec"],
        },
        "cohort": {
            "n_topics": pm["n_topics"],
            "n_pairs_union": pm["n_pairs"],
            "n_unique_docs": pm["n_unique_docs"],
            "total_pair_clauses": pm["total_pair_clauses"],
            "capped_docs": pm["capped_docs"],
            "doc_clause_stats": pm["doc_clause_stats"],
            "doc_section_totals": pm["doc_section_totals"],
        },
        "clause_probability_distributions": clause_dists,
        "nested_cv_selected_lambdas": cv_info,
        "pools": {
            "qwen3_top20": q20_res,
            "coarse_top20": c20_res,
            "union": union_res,
        },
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
    rep = evaluate_stage2(
        args.private_manifest.expanduser().resolve(),
        args.colab_result.expanduser().resolve(),
        args.scores_2021_npz.expanduser().resolve() if args.scores_2021_npz else None,
        args.out_json.expanduser().resolve(),
    )
    print("=== qwen3_top20 headline ===")
    for k, v in sorted(rep["pools"]["qwen3_top20"]["per_system"].items(), key=lambda kv: -(kv[1]["auroc_g2_vs_g1"]["mean"] or 0)):
        print(f"  {k:28s} | A21={v['auroc_g2_vs_g1']['mean']:.4f} | leak10={v['leak_at10']['mean']:.4f} (g1={v['leak_g1_at10']['mean']:.4f}) | cndcg={v['cond_ndcg10_full_ideal']['mean']:.4f}")


if __name__ == "__main__":
    main()
