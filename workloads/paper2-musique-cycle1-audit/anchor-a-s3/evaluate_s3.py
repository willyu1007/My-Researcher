#!/usr/bin/env python3
"""Exact-rational local evaluator for Paper 2 Anchor-A Stage 3 (FollowIR 104 strict-narrowing topics).

Computes per collection (robust04, core17, news21) and macro/pooled across all 104 topics:
  - Official FollowIR p-MRR (Weller et al., NAACL 2025) on flipped (rel -> nr) docs (both top_50 and og_rel pool)
  - Exact tie-aware rational A21 (still_rel vs flipped) under `changed` (exact analog of TREC-CT g2 vs g1)
  - nDCG@5 & nDCG@10 (og and changed) and leak_flipped@10 on top_50
  - Paired 20,000-rep bootstrap 95% CIs (seed=20261213)
Compares:
  - Qwen3-Reranker-4B (og vs changed)
  - H2 (holistic 4B, og vs changed)
  - S3-Full D3_conj / D3_renorm_2way / D3_noflip (independent og & changed decomposition — official protocol!)
  - S3-Delta D3_conj / D3_renorm_2way (explicit narrowing-update upper bound)
  - Dual-track 0.5*z(H2) + 0.5*z(D3_renorm_2way) (and 0.5*z(rerank) + 0.5*z(D3_renorm_2way))
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import io
import json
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

from evaluate_s1 import bootstrap_mean_ci, exact_frac_summary, exact_tie_aware_auroc, stable_desc_order  # type: ignore

EPS_PROB = 1e-6


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def softmax_np(x: np.ndarray) -> np.ndarray:
    m = np.max(x, axis=-1, keepdims=True)
    e = np.exp(x - m)
    return e / np.sum(e, axis=-1, keepdims=True)


def pmrr_single_doc(rank_og: int, rank_new: int) -> Fraction:
    """Official FollowIR p-MRR for one flipped (rel -> nr) doc (1-based ranks).
    Positive when demoted (rank_new > rank_og); negative when wrongly promoted (rank_new < rank_og).
    """
    if rank_og > rank_new:
        return Fraction(rank_new, rank_og) - Fraction(1)
    return Fraction(1) - Fraction(rank_og, rank_new)


def ndcg_at_k(rels_ordered: np.ndarray, all_rels: np.ndarray, k: int) -> float | None:
    w = 1.0 / np.log2(np.arange(2, min(k, len(all_rels)) + 2, dtype=np.float64))
    ideal = np.sort(np.maximum(all_rels, 0.0))[::-1][: len(w)]
    denom = float(w @ ideal)
    if denom <= 0.0:
        return None
    ret = np.maximum(rels_ordered[: len(w)], 0.0)
    return float(w @ ret) / denom


def zscore(v: np.ndarray) -> np.ndarray:
    sd = float(np.std(v))
    return np.zeros_like(v, dtype=np.float64) if sd <= 1e-12 else (v - float(np.mean(v))) / sd


def score_clause_refs(
    sub_logits: np.ndarray,
    refs: list[dict[str, Any]],
    *,
    flip_exc: bool = True,
    renorm_2way: bool = False,
) -> float:
    if not refs:
        return 0.0
    total = 0.0
    for ref in refs:
        lv = sub_logits[int(ref["u_idx"])].astype(np.float64)
        if renorm_2way:
            pr = softmax_np(lv[:2])
        else:
            pr = softmax_np(lv)
        is_exc = ref["section"] == "EXC" and flip_exc
        p_fail = float(pr[0]) if is_exc else float(pr[1])
        total += float(np.log(max(EPS_PROB, min(1.0, 1.0 - p_fail))))
    return total


def evaluate_stage3(
    private_manifest_path: Path,
    llm_result_path: Path,
    rerank_result_path: Path | None,
    out_json_path: Path,
) -> dict[str, Any]:
    pm = json.loads(private_manifest_path.read_text(encoding="utf-8"))
    l_bytes = llm_result_path.read_bytes()
    l_res = json.loads(l_bytes.decode("utf-8"))
    assert l_res["input_bundle_sha256"] == pm["bundle_sha256"]
    l_npz_b = base64.b64decode(l_res["scores_npz_b64"])
    assert sha256_bytes(l_npz_b) == l_res["scores_npz_sha256"]
    l_npz = np.load(io.BytesIO(l_npz_b), allow_pickle=False)
    d3_logits = l_npz["d3_logits"]
    d3_offsets = l_npz["d3_offsets"]
    h2_logits = l_npz["h2_logits"]
    decomposed = l_res["decomposed_queries"]

    rows = pm["rows"]
    n = len(rows)
    # Pair of (og_vec, ch_vec) per system
    sys_vecs: dict[str, tuple[np.ndarray, np.ndarray]] = {}
    sys_vecs["H2"] = (
        (h2_logits[:, 0, 0] - h2_logits[:, 0, 1]).astype(np.float64),
        (h2_logits[:, 1, 0] - h2_logits[:, 1, 1]).astype(np.float64),
    )

    if rerank_result_path is not None and rerank_result_path.is_file():
        r_res = json.loads(rerank_result_path.read_text(encoding="utf-8"))
        assert r_res["input_bundle_sha256"] == pm["bundle_sha256"]
        r_npz_b = base64.b64decode(r_res["scores_npz_b64"])
        assert sha256_bytes(r_npz_b) == r_res["scores_npz_sha256"]
        rd = np.load(io.BytesIO(r_npz_b), allow_pickle=False)["rerank_diff"].astype(np.float64)
        sys_vecs["qwen3_rerank_4b"] = (rd[:, 0], rd[:, 1])

    for name in ("full_D3_conj", "full_D3_renorm", "full_D3_noflip", "delta_D3_conj", "delta_D3_renorm"):
        sys_vecs[name] = (np.zeros(n, dtype=np.float64), np.zeros(n, dtype=np.float64))

    for i, r in enumerate(rows):
        s, e = int(d3_offsets[i]), int(d3_offsets[i + 1])
        sub = d3_logits[s:e]
        dec = decomposed[r["qid"]]
        og_refs, ch_refs, dl_refs = dec["og_refs"], dec["chg_refs"], dec["delta_refs"]
        sys_vecs["full_D3_conj"][0][i] = score_clause_refs(sub, og_refs)
        sys_vecs["full_D3_conj"][1][i] = score_clause_refs(sub, ch_refs)
        sys_vecs["full_D3_renorm"][0][i] = score_clause_refs(sub, og_refs, renorm_2way=True)
        sys_vecs["full_D3_renorm"][1][i] = score_clause_refs(sub, ch_refs, renorm_2way=True)
        sys_vecs["full_D3_noflip"][0][i] = score_clause_refs(sub, og_refs, flip_exc=False)
        sys_vecs["full_D3_noflip"][1][i] = score_clause_refs(sub, ch_refs, flip_exc=False)
        # Delta mode: og = H2_og (or 0 for pure-delta), ch = og + delta_D3
        dl_c = score_clause_refs(sub, dl_refs)
        dl_r = score_clause_refs(sub, dl_refs, renorm_2way=True)
        sys_vecs["delta_D3_conj"][0][i] = 0.0
        sys_vecs["delta_D3_conj"][1][i] = dl_c
        sys_vecs["delta_D3_renorm"][0][i] = 0.0
        sys_vecs["delta_D3_renorm"][1][i] = dl_r

    by_q: dict[str, list[dict[str, Any]]] = {}
    for r in rows:
        by_q.setdefault(r["qid"], []).append(r)

    def _eval_subset(pool_key: str, qids_subset: list[str]) -> dict[str, Any]:
        # Build strictly in-pool dual-track combinations
        local_sys = dict(sys_vecs)
        for base_name in ("H2", "qwen3_rerank_4b"):
            if base_name not in sys_vecs:
                continue
            for add_name in ("full_D3_renorm", "full_D3_conj"):
                vo = np.zeros(n); vc = np.zeros(n)
                for qid in qids_subset:
                    idxs = [r["s3_idx"] for r in by_q[qid] if r[pool_key]]
                    zo = 0.5 * zscore(sys_vecs[base_name][0][idxs]) + 0.5 * zscore(sys_vecs[add_name][0][idxs])
                    zc = 0.5 * zscore(sys_vecs[base_name][1][idxs]) + 0.5 * zscore(sys_vecs[add_name][1][idxs])
                    for j, idx in enumerate(idxs):
                        vo[idx] = zo[j]; vc[idx] = zc[j]
                local_sys[f"dual({base_name}+{add_name})"] = (vo, vc)
            # Delta dual-track: og = z(base_og), ch = 0.5*z(base_og) + 0.5*z(delta_D3_renorm)
            vo = np.zeros(n); vc = np.zeros(n)
            for qid in qids_subset:
                idxs = [r["s3_idx"] for r in by_q[qid] if r[pool_key]]
                zb = zscore(sys_vecs[base_name][0][idxs])
                zd = zscore(sys_vecs["delta_D3_renorm"][1][idxs])
                for j, idx in enumerate(idxs):
                    vo[idx] = zb[j]; vc[idx] = 0.5 * zb[j] + 0.5 * zd[j]
            local_sys[f"delta_dual({base_name})"] = (vo, vc)

        out: dict[str, Any] = {}
        for sname, (v_og, v_ch) in local_sys.items():
            pmrrs: list[Fraction] = []
            a21s: list[Fraction] = []
            ndcg5_ch: list[float] = []
            ndcg5_og: list[float] = []
            leak_flip10: list[float] = []
            for qid in qids_subset:
                sub = [r for r in by_q[qid] if r[pool_key]]
                idxs = [r["s3_idx"] for r in sub]
                ord_og = stable_desc_order(v_og[idxs])
                ord_ch = stable_desc_order(v_ch[idxs])
                rk_og = {int(ord_og[pos]): pos + 1 for pos in range(len(sub))}
                rk_ch = {int(ord_ch[pos]): pos + 1 for pos in range(len(sub))}
                # p-MRR over flipped docs
                f_vals = [pmrr_single_doc(rk_og[j], rk_ch[j]) for j, r in enumerate(sub) if r["flipped_rel_to_nr"]]
                if f_vals:
                    pmrrs.append(sum(f_vals, Fraction(0)) / len(f_vals))
                # A21: still_rel vs flipped under changed
                og_mask = [j for j, r in enumerate(sub) if r["in_og_rel"]]
                if og_mask:
                    sc_f = [Fraction(float(v_ch[idxs[j]])) for j in og_mask]
                    is_p = [bool(sub[j]["still_rel"]) for j in og_mask]
                    au, _ = exact_tie_aware_auroc(sc_f, is_p)
                    if au is not None:
                        a21s.append(au)
                r_og = np.array([r["og_rel"] for r in sub], dtype=np.float64)
                r_ch = np.array([r["changed_rel"] for r in sub], dtype=np.float64)
                n5o = ndcg_at_k(r_og[ord_og], r_og, 5)
                n5c = ndcg_at_k(r_ch[ord_ch], r_ch, 5)
                if n5o is not None: ndcg5_og.append(n5o)
                if n5c is not None: ndcg5_ch.append(n5c)
                k10 = min(10, len(sub))
                leak_flip10.append(sum(1 for j in ord_ch[:k10] if sub[j]["flipped_rel_to_nr"]) / k10)
            out[sname] = {
                "p_mrr": exact_frac_summary(pmrrs),
                "a21_still_vs_flip": exact_frac_summary(a21s),
                "ndcg5_og": bootstrap_mean_ci(ndcg5_og),
                "ndcg5_ch": bootstrap_mean_ci(ndcg5_ch),
                "leak_flipped_at10": bootstrap_mean_ci(leak_flip10),
            }
        return out

    all_qids = sorted(by_q)
    by_coll: dict[str, list[str]] = {}
    for qid in all_qids:
        by_coll.setdefault(by_q[qid][0]["collection"], []).append(qid)

    report = {
        "schema_version": "AnchorAS3FollowIREvalReport@v1",
        "provenance": {
            "bundle_sha256": pm["bundle_sha256"],
            "llm_result_sha256": sha256_bytes(l_bytes),
            "llm_revisions": l_res["model_revisions"],
            "decomp_fallbacks": l_res["decomp_fallbacks"],
        },
        "collections_meta": pm["collections"],
        "pools": {
            "top_50_pooled_104": _eval_subset("in_top_m", all_qids),
            "og_rel_pooled_104": _eval_subset("in_og_rel", all_qids),
            "top_50_by_collection": {c: _eval_subset("in_top_m", qs) for c, qs in sorted(by_coll.items())},
        },
    }
    out_json_path.parent.mkdir(parents=True, exist_ok=True)
    out_json_path.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--private-manifest", type=Path, required=True)
    parser.add_argument("--llm-result", type=Path, required=True)
    parser.add_argument("--rerank-result", type=Path, default=None)
    parser.add_argument("--out-json", type=Path, required=True)
    args = parser.parse_args()
    rep = evaluate_stage3(
        args.private_manifest.expanduser().resolve(),
        args.llm_result.expanduser().resolve(),
        args.rerank_result.expanduser().resolve() if args.rerank_result else None,
        args.out_json.expanduser().resolve(),
    )
    print("=== FollowIR top_50 pooled (104 topics) ===")
    for k, v in sorted(rep["pools"]["top_50_pooled_104"].items(), key=lambda kv: -(kv[1]["a21_still_vs_flip"]["mean"] or 0)):
        print(f"  {k:36s} | A21={v['a21_still_vs_flip']['mean']:.4f} | pMRR={v['p_mrr']['mean']*100:+6.2f} | nDCG@5(ch)={v['ndcg5_ch']['mean']:.4f} | leakFlip@10={v['leak_flipped_at10']['mean']:.4f}")


if __name__ == "__main__":
    main()
