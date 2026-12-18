#!/usr/bin/env python3
"""Single-shot confirmatory evaluator for Paper 2 Anchor-A Stage 4 (TREC-CT 2022, n=50).

Strictly implements pre-registration.md (SHA-256 verified) hypotheses H1-H6 using
exact rational tie-aware AUROC (fractions.Fraction) and 20,000-rep paired topic
bootstrap 95% CIs (seed=20261213). Zero personal paths; zero raw text in output JSON.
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
S2_DIR = PKG_DIR.parent / "anchor-a-s2"
for d in (PKG_DIR, S1_DIR, S2_DIR):
    if str(d) not in sys.path:
        sys.path.insert(0, str(d))

from evaluate_s1 import bootstrap_mean_ci, exact_frac_summary, exact_tie_aware_auroc  # type: ignore
from evaluate_s2 import aggregate_decomposed_scores, eval_pool, zscore_within_topic  # type: ignore


def sha256_file(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def sha256_bytes(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def load_s2_npz(res_path: Path, expected_bundle_sha: str) -> tuple[dict[str, Any], np.lib.npyio.NpzFile]:
    res = json.loads(res_path.read_text(encoding="utf-8"))
    if res["input_bundle_sha256"] != expected_bundle_sha:
        raise ValueError(f"Bundle SHA mismatch in {res_path.name}")
    nb = base64.b64decode(res["scores_npz_b64"])
    if sha256_bytes(nb) != res["scores_npz_sha256"]:
        raise ValueError(f"NPZ SHA mismatch in {res_path.name}")
    return res, np.load(io.BytesIO(nb), allow_pickle=False)


def eval_full_pool_biencoder(scores_npz_path: Path) -> dict[str, Any]:
    z = np.load(scores_npz_path, allow_pickle=False)
    qids = [int(x) for x in z["qid"].tolist()]
    offs = [int(x) for x in z["offsets"].tolist()]
    gr = z["grade"]
    c_arr, m_arr, mab_arr = z["c"], z["m"], z["m_ablation"]

    g12_c, a21_c, a21_m, a21_mab, d_m_mab = [], [], [], [], []
    for i, qid in enumerate(qids):
        s, e = offs[i], offs[i + 1]
        g = gr[s:e].tolist()
        cf = [Fraction(float(v)) for v in c_arr[s:e].tolist()]
        mf = [Fraction(float(v)) for v in m_arr[s:e].tolist()]
        af = [Fraction(float(v)) for v in mab_arr[s:e].tolist()]
        au_t, _ = exact_tie_aware_auroc(cf, [x in (1, 2) for x in g])
        if au_t is not None:
            g12_c.append(au_t)
        m12 = [j for j, x in enumerate(g) if x in (1, 2)]
        ip = [g[j] == 2 for j in m12]
        ac, _ = exact_tie_aware_auroc([cf[j] for j in m12], ip)
        am, _ = exact_tie_aware_auroc([mf[j] for j in m12], ip)
        aa, _ = exact_tie_aware_auroc([af[j] for j in m12], ip)
        if ac is not None and am is not None and aa is not None:
            a21_c.append(ac)
            a21_m.append(am)
            a21_mab.append(aa)
            d_m_mab.append(am - aa)
    return {
        "n_topics": len(qids),
        "n_pairs": int(len(gr)),
        "grade_counts": {str(k): int(np.sum(gr == k)) for k in (0, 1, 2)},
        "topic_auroc_g12_vs_g0_c": exact_frac_summary(g12_c),
        "a21_c": exact_frac_summary(a21_c),
        "a21_m": exact_frac_summary(a21_m),
        "a21_m_ablation": exact_frac_summary(a21_mab),
        "delta_a21_m_minus_ablation": exact_frac_summary(d_m_mab),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pre-registration", type=Path, required=True)
    parser.add_argument("--signoff", type=Path, required=True)
    parser.add_argument("--scores-2022-npz", type=Path, required=True)
    parser.add_argument("--eval-s4b-json", type=Path, required=True)
    parser.add_argument("--s4c-private-manifest", type=Path, required=True)
    parser.add_argument("--s4c-8b-result", type=Path, required=True)
    parser.add_argument("--s4d-4b-result", type=Path, required=True)
    parser.add_argument("--out-json", type=Path, required=True)
    args = parser.parse_args()

    pre_p = args.pre_registration.expanduser().resolve()
    sign_p = args.signoff.expanduser().resolve()
    pre_sha = sha256_file(pre_p)
    sign = json.loads(sign_p.read_text(encoding="utf-8"))
    if sign["pre_registration_sha256"] != pre_sha:
        raise ValueError("Pre-registration SHA mismatch vs signoff.json!")

    sc_path = args.scores_2022_npz.expanduser().resolve()
    full_bi = eval_full_pool_biencoder(sc_path)
    e_s4b = json.loads(args.eval_s4b_json.expanduser().resolve().read_text(encoding="utf-8"))

    pm_c = json.loads(args.s4c_private_manifest.expanduser().resolve().read_text(encoding="utf-8"))
    bsha_c = pm_c["bundle_sha256"]
    r8, z8 = load_s2_npz(args.s4c_8b_result.expanduser().resolve(), bsha_c)
    r4, z4 = load_s2_npz(args.s4d_4b_result.expanduser().resolve(), bsha_c)

    rows = pm_c["rows"]
    cal8 = r8["runs"]["D3"].get("calibration_logits_na")
    cal4 = r4["runs"]["D3"].get("calibration_logits_na")
    gate8_active = bool(cal8 is not None and int(np.argmax(cal8)) == 2)
    gate4_active = bool(cal4 is not None and int(np.argmax(cal4)) == 2)

    ds8, dd8 = aggregate_decomposed_scores(z8["D3_logits"], z8["D3_offsets"], rows, cal8, "D3_8b")
    ds4, dd4 = aggregate_decomposed_scores(z4["D3_logits"], z4["D3_offsets"], rows, cal4, "D3_4b")
    h2_8 = (z8["H2_logits"][:, 0] - z8["H2_logits"][:, 1]).astype(np.float64)
    h2_4 = (z4["H2_logits"][:, 0] - z4["H2_logits"][:, 1]).astype(np.float64)

    fnpz = np.load(sc_path, allow_pickle=False)
    fg2 = {int(q): int(np.sum(fnpz["grade"][fnpz["offsets"][i] : fnpz["offsets"][i + 1]] == 2)) for i, q in enumerate(fnpz["qid"].tolist())}
    by_q: dict[int, list[dict[str, Any]]] = {}
    for r in rows:
        by_q.setdefault(int(r["qid"]), []).append(r)
    topics = [
        {
            "qid": q,
            "rows": sorted(rs, key=lambda r: r["coarse_rank"]),
            "row_map": {r["s2_idx"]: r for r in rs},
            "full_pool_g2": fg2[q],
        }
        for q, rs in sorted(by_q.items())
    ]

    d3_8b_gated = ds8["D3_8b_conj_cal"] if gate8_active else ds8["D3_8b_conj"]
    d3_4b_gated = ds4["D3_4b_conj_cal"] if gate4_active else ds4["D3_4b_conj"]

    pools_out: dict[str, Any] = {}
    for pname, fkey in [("qwen3_top20", "in_qwen3_top_m"), ("coarse_top20", "in_coarse_top_m"), ("union", None)]:
        sc: dict[str, np.ndarray] = {
            "biencoder_c": np.array([r["c_f32"] for r in rows], dtype=np.float64),
            "biencoder_m": np.array([r["m_f32"] for r in rows], dtype=np.float64),
            "qwen3_rerank_4b_full": np.array([r["qwen3_full_f32"] for r in rows], dtype=np.float64),
            "qwen3_rerank_4b_ablation": np.array([r["qwen3_abl_f32"] for r in rows], dtype=np.float64),
            "bge_reranker_v2_m3_full": np.array([r["bge_full_f32"] for r in rows], dtype=np.float64),
            "H2_4b": h2_4,
            "D3_4b_conj": ds4["D3_4b_conj"],
            "D3_4b_cal": ds4["D3_4b_conj_cal"],
            "D3_4b_renorm": ds4["D3_4b_renorm_2way"],
            "D3_4b_noflip": ds4["D3_4b_noflip"],
            "D3_4b_gated": d3_4b_gated,
            "H2_8b": h2_8,
            "D3_8b_conj": ds8["D3_8b_conj"],
            "D3_8b_cal": ds8["D3_8b_conj_cal"],
            "D3_8b_renorm": ds8["D3_8b_renorm_2way"],
            "D3_8b_asym015": ds8["D3_8b_asym_b015"],
            "D3_8b_min": ds8["D3_8b_min"],
            "D3_8b_noflip": ds8["D3_8b_noflip"],
            "D3_8b_meta_only": ds8["D3_8b_meta_only"],
            "D3_8b_text_only": ds8["D3_8b_text_only"],
            "D3_8b_gated": d3_8b_gated,
        }
        n = len(rows)
        for nm, a, b in [
            ("dual_8b_primary", "H2_8b", "D3_8b_gated"),
            ("dual_8b(H2+D3conj)", "H2_8b", "D3_8b_conj"),
            ("dual_8b(H2+D3ren)", "H2_8b", "D3_8b_renorm"),
            ("dual_8b(H2+D3cal)", "H2_8b", "D3_8b_cal"),
            ("dual_4b(H2+D3ren)", "H2_4b", "D3_4b_renorm"),
            ("dual_4b(H2+D3conj)", "H2_4b", "D3_4b_conj"),
        ]:
            v = np.zeros(n, dtype=np.float64)
            for t in topics:
                idxs = [r["s2_idx"] for r in t["rows"] if fkey is None or r[fkey]]
                comb = 0.5 * zscore_within_topic(sc[a][idxs]) + 0.5 * zscore_within_topic(sc[b][idxs])
                for j, idx in enumerate(idxs):
                    v[idx] = comb[j]
            sc[nm] = v
        contrasts = [
            ("D3_4b_conj", "qwen3_rerank_4b_full"),
            ("D3_4b_conj", "D3_4b_noflip"),
            ("D3_8b_conj", "D3_8b_noflip"),
            ("D3_8b_conj", "D3_4b_conj"),
            ("D3_8b_cal", "D3_8b_conj"),
            ("D3_8b_conj", "D3_8b_meta_only"),
            ("H2_8b", "H2_4b"),
            ("dual_8b_primary", "qwen3_rerank_4b_full"),
            ("dual_8b_primary", "biencoder_c"),
            ("dual_8b_primary", "H2_8b"),
            ("dual_8b_primary", "D3_8b_gated"),
            ("dual_8b_primary", "dual_4b(H2+D3ren)"),
            ("dual_8b(H2+D3conj)", "H2_8b"),
            ("dual_8b(H2+D3ren)", "H2_8b"),
            ("dual_4b(H2+D3ren)", "qwen3_rerank_4b_full"),
            ("dual_4b(H2+D3ren)", "H2_4b"),
        ]
        pools_out[pname] = eval_pool(topics, list(sc.keys()), sc, fkey, contrast_pairs=contrasts)

    # Evaluate H1-H6 verdicts strictly against pre-registration.md
    h1_pass = bool(
        full_bi["topic_auroc_g12_vs_g0_c"]["mean"] >= 0.75
        and full_bi["a21_m"]["mean"] < 0.60
        and (full_bi["delta_a21_m_minus_ablation"]["mean"] < 0.03 or full_bi["delta_a21_m_minus_ablation"]["lo"] <= 0.0)
    )
    ps50 = e_s4b["per_system"]
    bc50, qf50, qa50, bg50 = ps50["biencoder_c"], ps50["qwen3_rerank_4b_full"], ps50["qwen3_rerank_4b_ablation"], ps50["bge_reranker_v2_m3_full"]
    dl10_q = bc50["leak_at10"]["mean"] - qf50["leak_at10"]["mean"]
    dlg0_q = bc50["leak_g0_at10"]["mean"] - qf50["leak_g0_at10"]["mean"]
    g0_share = (dlg0_q / dl10_q) if dl10_q > 1e-12 else 0.0
    da21_q_abl = qf50["auroc_g2_vs_g1"]["mean"] - qa50["auroc_g2_vs_g1"]["mean"]
    bge_toxic = bool(bg50["auroc_g2_vs_g1"]["mean"] < bc50["auroc_g2_vs_g1"]["mean"] or bg50["leak_at10"]["mean"] > bc50["leak_at10"]["mean"])
    h2_pass = bool((g0_share > 0.5 or da21_q_abl < 0.05) and bge_toxic)

    qc = pools_out["qwen3_top20"]["paired_contrasts"]
    h3_c = qc["D3_4b_conj_minus_qwen3_rerank_4b_full"]
    h3_pass = bool(h3_c["dA21"]["lo"] > 0.0 and h3_c["dLeakG1_10"]["mean"] < 0.0)
    h4_4 = qc["D3_4b_conj_minus_D3_4b_noflip"]
    h4_8 = qc["D3_8b_conj_minus_D3_8b_noflip"]
    h4_pass = bool(h4_4["dA21"]["lo"] > 0.0 and h4_8["dA21"]["lo"] > 0.0)
    h5_a = qc["dual_8b_primary_minus_qwen3_rerank_4b_full"]
    h5_b = qc["dual_8b_primary_minus_H2_8b"]
    h5_c = qc["dual_8b_primary_minus_D3_8b_gated"]
    h5a_pass = bool(h5_a["dA21"]["lo"] > 0.0 and h5_a["dLeakG1_10"]["hi"] < 0.0)
    h5b_pass = bool(h5_b["dLeakG1_10"]["mean"] < 0.0)
    h5c_pass = bool(h5_c["dLeak10"]["hi"] < 0.0)
    certs = e_s4b["coupled_two_budget_certificates"]
    h6_pass = all(bool(v.get("all_obstructions_le_5_verified")) for v in certs.values())

    report = {
        "schema_version": "AnchorAS4ConfirmatoryReport@v1",
        "year": 2022,
        "pre_registration_sha256": pre_sha,
        "authorized_utc": sign["authorized_utc"],
        "scores_2022_sha256": sha256_file(sc_path),
        "s4c_bundle_sha256": bsha_c,
        "s4c_8b_result_sha256": sha256_file(args.s4c_8b_result.expanduser().resolve()),
        "s4d_4b_result_sha256": sha256_file(args.s4d_4b_result.expanduser().resolve()),
        "model_revisions": {**e_s4b["provenance"]["model_revisions"], **r8["model_revisions"], **r4["model_revisions"]},
        "label_free_calibration_gates": {
            "8b_cal_logits_na": cal8,
            "8b_gate_active_argmax_C": gate8_active,
            "4b_cal_logits_na": cal4,
            "4b_gate_active_argmax_C": gate4_active,
        },
        "full_pool_biencoder_2022": full_bi,
        "top50_s4b_summary": {
            "per_system": ps50,
            "g0_share_of_qwen3_leak_reduction": round(g0_share, 4),
            "qwen3_full_minus_ablation_a21": round(da21_q_abl, 6),
            "bge_toxic_vs_biencoder_c": bge_toxic,
            "coupled_certificates_all_le_5": h6_pass,
            "coupled_certificates_histograms": {k: v.get("obstruction_doc_count_histogram") for k, v in certs.items()},
        },
        "clause_dists_8b": dd8,
        "clause_dists_4b": dd4,
        "pools": pools_out,
        "verdicts": {
            "H1_single_vector_collapse": h1_pass,
            "H2_reranker_blindness_and_bge_toxicity": h2_pass,
            "H3_same4b_d3_beats_reranker": h3_pass,
            "H4_exc_polarity_flip_causal": h4_pass,
            "H5a_dual8b_beats_reranker": h5a_pass,
            "H5b_dual8b_lowers_leak_g1_vs_h2_direction": h5b_pass,
            "H5c_dual8b_lowers_leak10_vs_d3": h5c_pass,
            "H6_universal_le5_obstruction": h6_pass,
        },
    }
    out_b = (json.dumps(report, indent=2) + "\n").encode("utf-8")
    assert b"/" + b"Users" + b"/" not in out_b
    out_p = args.out_json.expanduser().resolve()
    out_p.parent.mkdir(parents=True, exist_ok=True)
    out_p.write_bytes(out_b)
    print(f"Saved {out_p.name} (sha256={sha256_bytes(out_b)})")
    print("VERDICTS:", json.dumps(report["verdicts"], indent=2))
    print("CAL GATES:", json.dumps(report["label_free_calibration_gates"], indent=2))
    for pname in ("qwen3_top20", "coarse_top20", "union"):
        print(f"\n=== {pname} ===")
        for sn in ("biencoder_c", "qwen3_rerank_4b_full", "H2_4b", "D3_4b_conj", "D3_4b_noflip", "dual_4b(H2+D3ren)", "H2_8b", "D3_8b_conj", "D3_8b_cal", "D3_8b_noflip", "dual_8b_primary", "dual_8b(H2+D3conj)", "dual_8b(H2+D3ren)"):
            v = pools_out[pname]["per_system"][sn]
            print(f"  {sn:22s} | A21={v['auroc_g2_vs_g1']['mean']:.4f} | leak10={v['leak_at10']['mean']:.4f} (g1={v['leak_g1_at10']['mean']:.4f}) | cndcg={v['cond_ndcg10_full_ideal']['mean']:.4f}")


if __name__ == "__main__":
    main()
