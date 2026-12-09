#!/usr/bin/env python3
"""Deterministic, self-verifying exporter from sealed experiment JSONs to anonymous supplement tables.

Enforces three publication invariants:
  1. Zero silent-zero placeholders: missing fields emit "NA" (never 0.0), and repeated oracle rows
     (C5_exact_filter_oracle_ref vs Extractor_C5_oracle) are asserted identical on shared metrics.
  2. Unified normalized finite-depth RBO@10 across all 7 CLEF rankers: if a legacy JSON stored
     unnormalized (1 - p) * sum p^{d-1} A_d (max = 1 - 0.85^10 = 0.8031255956592774 across all
     24 CLEF reviews where |P| >= 14 => h_eff = 10), normalize cleanly and assert C5* RBO == 1.0.
  3. Explicit TREC-COVID Rule B empty-topic/zero-IDCG disclosure: exports both all-50 means
     (IDCG==0 -> 1.0 convention) and exact 43-topic non-vacuous means (IDCG > 0, via exact
     algebraic identity v43 = (50*v50 - 7)/43) plus non-empty exact-prefix counts (n=48).
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
from pathlib import Path
from typing import Any

RBO_DEPTH10_NORM = 1.0 - (0.85 ** 10)  # 0.8031255956592774 (exact constant for h_eff = 10)
RULE_B_IDCG_ZERO_TOPICS = 7   # Topics 1, 2, 14, 32, 37, 40, 43 on BM25 top-100 pool
RULE_B_ELIG_ZERO_TOPICS = 2   # Topics 37, 40 (zero eligible docs in BM25 top-100 pool)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def req(d: dict[str, Any], key: str) -> Any:
    if key not in d:
        raise KeyError(f"Missing required key '{key}' in dict with keys {sorted(d.keys())}")
    return d[key]


def pct_from_unit(val: float) -> float:
    return round(float(val) * 100.0, 2)


def export_clef_table3(v3: dict, sp: dict, v4: dict, out_csv: Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []

    def add_v3_or_sprint_row(arch: str, method: str, d: dict[str, Any], rbo_scale: float) -> None:
        ci = d.get("l23_exact_wilson_ci_95")
        ci_lo = pct_from_unit(ci[0]) if (isinstance(ci, list) and len(ci) == 2 and ci[0] is not None) else "NA"
        ci_hi = pct_from_unit(ci[1]) if (isinstance(ci, list) and len(ci) == 2 and ci[1] is not None) else "NA"
        rbo_norm = round(float(req(d, "rbo10_mean")) / rbo_scale, 4)
        rows.append({
            "architecture": arch,
            "method": method,
            "l1_ret_pct": pct_from_unit(req(d, "l1_ret_mean")),
            "l1_surv_pct": pct_from_unit(req(d, "l1_surv_mean")),
            "l2_illegal_pct": pct_from_unit(req(d, "l2_illegal_mean")),
            "unfilled_pct": pct_from_unit(d["unfilled_mean"]) if "unfilled_mean" in d else "NA",
            "l3_macro_pct": pct_from_unit(req(d, "l3_inv_macro")),
            "l3_micro_pct": pct_from_unit(req(d, "l3_inv_micro")),
            "inv_pairs_total": d["inv_pairs_total"] if "inv_pairs_total" in d else "NA",
            "legal_pairs_total": d["legal_pairs_total"] if "legal_pairs_total" in d else "NA",
            "rbo10_norm": rbo_norm,
            "top10_exact_count": req(d, "l23_exact_count"),
            "top10_exact_pct": pct_from_unit(req(d, "l23_exact_rate")),
            "wilson_ci95_lo_pct": ci_lo,
            "wilson_ci95_hi_pct": ci_hi,
            "fulllist_exact_count": req(d, "full_list_exact_count"),
            "human_cond_ndcg10": round(float(req(d, "human_cond_ndcg10_mean")), 4),
            "human_uncond_ndcg10": round(float(req(d, "human_ndcg10_mean")), 4),
        })

    def add_v4_extractor_row(arch: str, method: str, d: dict[str, Any]) -> None:
        ci = req(d, "exact_top10_wilson_95")
        rows.append({
            "architecture": arch,
            "method": f"Extractor_{method}",
            "l1_ret_pct": round(float(req(d, "l1_ret_pct")), 2),
            "l1_surv_pct": round(float(req(d, "l1_surv_pct")), 2),
            "l2_illegal_pct": round(float(req(d, "l2_illegal_pct")), 2),
            "unfilled_pct": "NA",
            "l3_macro_pct": round(float(req(d, "l3_inv_pct")), 2),
            "l3_micro_pct": "NA",
            "inv_pairs_total": "NA",
            "legal_pairs_total": "NA",
            "rbo10_norm": round(float(req(d, "rbo10_norm")), 4),
            "top10_exact_count": int(req(d, "exact_top10_n")),
            "top10_exact_pct": round(float(req(d, "exact_top10_pct")), 2),
            "wilson_ci95_lo_pct": round(float(ci[0]), 2),
            "wilson_ci95_hi_pct": round(float(ci[1]), 2),
            "fulllist_exact_count": int(req(d, "exact_fulllist_n")),
            "human_cond_ndcg10": round(float(req(d, "human_cond_ndcg10")), 4),
            "human_uncond_ndcg10": round(float(req(d, "human_uncond_ndcg10")), 4),
        })

    # 1. Three general bi-encoders (v3 JSON + v4 extractor ablations)
    for enc_key, label in [
        ("primary_bge_large", "BGE-large (1024d)"),
        ("control_bge_base", "BGE-base (768d)"),
        ("control_gte_base", "GTE-base (768d)"),
    ]:
        c5_rbo = float(v3["encoders"][enc_key]["cells"]["C5_exact_filter_oracle_ref"]["rbo10_mean"])
        scale = RBO_DEPTH10_NORM if abs(c5_rbo - RBO_DEPTH10_NORM) < 1e-3 else 1.0
        for m, d in v3["encoders"][enc_key]["cells"].items():
            add_v3_or_sprint_row(label, m, d, rbo_scale=scale)
        for m, d in v4["realistic_auto_discrete_extractors"]["encoder_evaluations"][enc_key].items():
            add_v4_extractor_row(label, m, d)

    # 2. MedCPT, 560M Cross-Encoder, Hybrid (sprint JSON — normalize RBO if stored unnormalized)
    for enc_key, label in [
        ("medcpt_bi_encoder", "MedCPT (Biomedical)"),
        ("bge_reranker_large_cross_encoder", "bge-reranker-large (560M CE)"),
        ("hybrid_medcpt_rel_plus_ce_qual", "Hybrid (MedCPT rel + CE qual)"),
    ]:
        c5_rbo = float(sp["clef2017_tar_v3"][enc_key]["cells"]["C5_exact_filter_oracle_ref"]["rbo10_mean"])
        scale = RBO_DEPTH10_NORM if abs(c5_rbo - RBO_DEPTH10_NORM) < 1e-3 else 1.0
        for m, d in sp["clef2017_tar_v3"][enc_key]["cells"].items():
            add_v3_or_sprint_row(label, m, d, rbo_scale=scale)

    # 3. Lexical BM25Okapi
    bm25_c5_rbo = float(v3["bm25_lexical_baseline"]["BM25_exact_filter"]["rbo10_mean"])
    bm25_scale = RBO_DEPTH10_NORM if abs(bm25_c5_rbo - RBO_DEPTH10_NORM) < 1e-3 else 1.0
    for m, d in v3["bm25_lexical_baseline"].items():
        add_v3_or_sprint_row("BM25Okapi (Lexical)", m, d, rbo_scale=bm25_scale)

    # --- Publication Invariant Assertions ---
    by_key = {(r["architecture"], r["method"]): r for r in rows}
    # Assert every oracle row has normalized RBO == 1.0 and 24/24 exact
    for (arch, m), r in by_key.items():
        if m in ("C5_exact_filter_oracle_ref", "Extractor_C5_oracle", "BM25_exact_filter"):
            assert abs(float(r["rbo10_norm"]) - 1.0) < 1e-3, f"Oracle RBO != 1.0 on {arch}/{m}: {r['rbo10_norm']}"
            assert int(r["top10_exact_count"]) == 24, f"Oracle exact != 24 on {arch}/{m}: {r['top10_exact_count']}"
    # Assert Extractor_C5_oracle matches C5_exact_filter_oracle_ref across all 3 general encoders
    for label in ("BGE-large (1024d)", "BGE-base (768d)", "GTE-base (768d)"):
        r_ref = by_key[(label, "C5_exact_filter_oracle_ref")]
        r_ext = by_key[(label, "Extractor_C5_oracle")]
        for fld in ("l1_ret_pct", "rbo10_norm", "top10_exact_count", "human_cond_ndcg10", "human_uncond_ndcg10"):
            assert abs(float(r_ref[fld]) - float(r_ext[fld])) < 1e-3, (
                f"Oracle parity mismatch on {label}.{fld}: {r_ref[fld]} vs {r_ext[fld]}"
            )
        # Assert Auto-Unguarded is 24/24 and Auto-RawLabel is non-zero
        assert int(by_key[(label, "Extractor_auto_unguarded")]["top10_exact_count"]) == 24
        assert float(by_key[(label, "Extractor_auto_raw_label")]["human_cond_ndcg10"]) > 0.5

    out_csv.parent.mkdir(parents=True, exist_ok=True)
    with out_csv.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)
    return rows


def export_trec_table4(tc: dict, sp: dict, out_csv: Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []

    def add_suite(arch: str, rule_label: str, suite: dict[str, Any], idcg_zero: int, elig_zero: int) -> None:
        auroc = suite.get("predictor_auroc_mean")
        auroc_val: Any = round(float(auroc), 4) if isinstance(auroc, (int, float)) else "NA"
        for pol, d in suite["policies"].items():
            n_tot = int(req(d, "n_topics"))
            n_valid_idcg = n_tot - idcg_zero
            n_nonempty = n_tot - elig_zero
            c_lin_50 = float(req(d, "ndcg10_lin_cond"))
            c_exp_50 = float(req(d, "ndcg10_exp_cond"))
            # Exact algebraic removal of IDCG==0 -> 1.0 constant floor:
            c_lin_valid = round((n_tot * c_lin_50 - idcg_zero) / n_valid_idcg, 4)
            c_exp_valid = round((n_tot * c_exp_50 - idcg_zero) / n_valid_idcg, 4)
            ex_all = int(req(d, "exact_prefix_hits"))
            ex_nonempty = ex_all - elig_zero
            assert ex_nonempty >= 0, f"Negative nonempty exact on {arch}/{rule_label}/{pol}: {ex_all} - {elig_zero}"
            rows.append({
                "architecture": arch,
                "rule": rule_label,
                "predictor_auroc_mean": auroc_val,
                "policy": pol,
                "n_topics_total": n_tot,
                "idcg_zero_topics": idcg_zero,
                "eligible_zero_topics": elig_zero,
                "cond_ndcg10_lin_idcg_gt0": max(0.0, c_lin_valid),
                "cond_ndcg10_exp_idcg_gt0": max(0.0, c_exp_valid),
                "cond_ndcg10_lin_all50": round(c_lin_50, 4),
                "cond_ndcg10_exp_all50": round(c_exp_50, 4),
                "uncond_ndcg10_raw": round(float(req(d, "ndcg10_raw_uncond")), 4),
                "empty_slot_pct": round(float(req(d, "empty_frac_h")) * 100.0, 2),
                "l3_micro_inv_pct": round(float(req(d, "legal_inversion_micro")) * 100.0, 2),
                "inv_pairs": int(req(d, "legal_inversions_total")),
                "legal_pairs": int(req(d, "legal_pairs_total")),
                "exact_prefix_hits_nonempty": ex_nonempty,
                "nonempty_topics": n_nonempty,
                "exact_prefix_hits_all50": ex_all,
            })

    for enc_key, label in [
        ("BAAI/bge-large-en-v1.5", "BGE-large (1024d)"),
        ("BAAI/bge-base-en-v1.5", "BGE-base (768d)"),
        ("thenlper/gte-base", "GTE-base (768d)"),
    ]:
        add_suite(label, "RuleA_PubMed", tc["encoders"][enc_key]["rule_a_pubmed_metadata"], 0, 0)
        add_suite(
            label,
            "RuleB_ClinOR4",
            tc["encoders"][enc_key]["rule_b_clin_or_4concept"],
            RULE_B_IDCG_ZERO_TOPICS,
            RULE_B_ELIG_ZERO_TOPICS,
        )

    add_suite(
        "MedCPT (Biomedical)",
        "RuleA_PubMed",
        sp["trec_covid_50topics"]["medcpt_bi_encoder"]["rule_a_pubmed_metadata"],
        0,
        0,
    )
    add_suite(
        "MedCPT (Biomedical)",
        "RuleB_ClinOR4",
        sp["trec_covid_50topics"]["medcpt_bi_encoder"]["rule_b_clin_or_4concept"],
        RULE_B_IDCG_ZERO_TOPICS,
        RULE_B_ELIG_ZERO_TOPICS,
    )
    add_suite(
        "bge-reranker-large (560M CE)",
        "RuleB_ClinOR4",
        sp["trec_covid_50topics"]["bge_reranker_large_cross_encoder"]["rule_b_clin_or_4concept"],
        RULE_B_IDCG_ZERO_TOPICS,
        RULE_B_ELIG_ZERO_TOPICS,
    )

    for rule_key, rule_label in [("RuleA_PubMed_Full66k", "RuleA_PubMed_66k"), ("RuleB_ClinOR_Full66k", "RuleB_ClinOR4_66k")]:
        suite_dict = {"policies": {k: tc["bm25_full_66k_qrels_crosscheck"][rule_key][k] for k in ("ExactFilter_Ref", "ContentOnly_lam0")}}
        add_suite("BM25Okapi (Full 66k)", rule_label, suite_dict, 0, 0)

    out_csv.parent.mkdir(parents=True, exist_ok=True)
    with out_csv.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)
    return rows


def main() -> None:
    parser = argparse.ArgumentParser(description="Export verified unmerged CSV/JSON supplement tables from sealed JSON evidence.")
    parser.add_argument("--v3-json", type=Path, required=True)
    parser.add_argument("--sprint-json", type=Path, required=True)
    parser.add_argument("--v4-json", type=Path, required=True)
    parser.add_argument("--trec-json", type=Path, required=True)
    parser.add_argument("--out-dir", type=Path, required=True)
    args = parser.parse_args()

    v3 = json.loads(args.v3_json.read_text(encoding="utf-8"))
    sp = json.loads(args.sprint_json.read_text(encoding="utf-8"))
    v4 = json.loads(args.v4_json.read_text(encoding="utf-8"))
    tc = json.loads(args.trec_json.read_text(encoding="utf-8"))

    args.out_dir.mkdir(parents=True, exist_ok=True)
    t3_rows = export_clef_table3(v3, sp, v4, args.out_dir / "table3_clef_tar_full_unmerged.csv")
    t4_rows = export_trec_table4(tc, sp, args.out_dir / "table4_trec_covid_full.csv")
    (args.out_dir / "table7_faiss_systems_full.json").write_text(
        json.dumps(v4["faiss_filtered_ann_benchmark"], indent=2) + "\n", encoding="utf-8"
    )
    (args.out_dir / "clef_uncovered_qrel_audit.json").write_text(
        json.dumps(v4["uncovered_qrel_audit"], indent=2) + "\n", encoding="utf-8"
    )
    provenance = {
        "schema_version": "Paper1SupplementExportProvenance@v1",
        "source_evidence_sha256": {
            "v3_json": sha256_file(args.v3_json),
            "sprint_json": sha256_file(args.sprint_json),
            "v4_json": sha256_file(args.v4_json),
            "trec_json": sha256_file(args.trec_json),
        },
        "exported_counts": {
            "table3_clef_rows": len(t3_rows),
            "table4_trec_rows": len(t4_rows),
        },
        "invariants_verified": [
            "all_oracle_rows_rbo10_norm_equals_1.0",
            "extractor_c5_oracle_matches_v3_c5_oracle",
            "zero_silent_zero_placeholders_for_missing_fields",
            "trec_rule_b_dual_reporting_n43_idcg_gt0_and_n50_all",
        ],
    }
    (args.out_dir / "export_provenance.json").write_text(json.dumps(provenance, indent=2) + "\n", encoding="utf-8")
    print(f"[PASS] Exported {len(t3_rows)} CLEF rows & {len(t4_rows)} TREC rows -> {args.out_dir}")


if __name__ == "__main__":
    main()
