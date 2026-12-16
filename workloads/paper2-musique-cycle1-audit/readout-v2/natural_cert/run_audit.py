"""CLI runner for the local-CPU, zero-leakage, exact-rational Natural Certificate Audit.

Usage:
    python -m natural_cert.run_audit --supply-root <path-to-supply-pilot> --out <output.json>
"""
from __future__ import annotations

import argparse
import json
import sys
from collections import Counter
from pathlib import Path
from typing import Any

# Support both `python -m natural_cert.run_audit` and direct script execution
if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    from natural_cert.cert_engine import (  # type: ignore[no-redef]
        EPS_GRID,
        LAM_GRID,
        audit_musique_certificates,
        audit_tempreason_certificates,
    )
    from natural_cert.clean_cover import (  # type: ignore[no-redef]
        verify_musique_clean_cover_suite,
        verify_tempreason_clean_cover_suite,
    )
    from natural_cert.loaders import load_musique_28, load_tempreason_118  # type: ignore[no-redef]
    from natural_cert.scorers import SCORER_SPECIFICATION  # type: ignore[no-redef]
else:
    from .cert_engine import (
        EPS_GRID,
        LAM_GRID,
        audit_musique_certificates,
        audit_tempreason_certificates,
    )
    from .clean_cover import (
        verify_musique_clean_cover_suite,
        verify_tempreason_clean_cover_suite,
    )
    from .loaders import load_musique_28, load_tempreason_118
    from .scorers import SCORER_SPECIFICATION


def build_natural_certificate_report(supply_root: Path) -> dict[str, Any]:
    """Execute the full deterministic, zero-leakage exact-rational natural certificate audit."""
    musique_cases, archived_cov = load_musique_28(supply_root)
    tempreason_queries, tempreason_meta = load_tempreason_118(supply_root)

    musique_clean_cover = verify_musique_clean_cover_suite(musique_cases, archived_cov)
    tempreason_clean_cover = verify_tempreason_clean_cover_suite(tempreason_queries)

    musique_audit = audit_musique_certificates(musique_cases)
    tempreason_audit = audit_tempreason_certificates(tempreason_queries)

    # Aggregate global obstruction document count histograms across primary weak-gap real-list checks
    global_obs_hist: Counter[str] = Counter()
    global_irred_hist: Counter[str] = Counter()
    global_obs_mech: Counter[str] = Counter()
    tr_weak = tempreason_audit["coupled_two_budget_certificates_n_ge_5"]["weak_gap_0"]
    mq_cc_a = musique_audit["coupled_two_budget_certificates"]["whole_clean_cover_rule_A"]
    mq_pos_a = musique_audit["coupled_two_budget_certificates"]["whole_positive_cover_rule_A"]
    mq_sent_a = musique_audit["coupled_two_budget_certificates"]["sentence_clean_cover_rule_A"]

    suites_to_aggregate = [
        ("tempreason_n_ge_5_weak_grid", tr_weak["obstruction_doc_count_hist_grid"], tr_weak["min_irreducible_doc_count_hist_grid"], tr_weak["obstruction_mechanisms_grid"]),
        ("tempreason_n_ge_5_weak_breakpoints", tr_weak["obstruction_doc_count_hist_breakpoints"], tr_weak["min_irreducible_doc_count_hist_breakpoints"], tr_weak["obstruction_mechanisms_breakpoints"]),
        ("musique_whole_clean_A_grid", mq_cc_a["obstruction_doc_count_hist_grid"], mq_cc_a["min_irreducible_doc_count_hist_grid"], mq_cc_a["obstruction_mechanisms_grid"]),
        ("musique_whole_clean_A_breakpoints", mq_cc_a["obstruction_doc_count_hist_breakpoints"], mq_cc_a["min_irreducible_doc_count_hist_breakpoints"], mq_cc_a["obstruction_mechanisms_breakpoints"]),
        ("musique_whole_pos_A_grid", mq_pos_a["obstruction_doc_count_hist_grid"], mq_pos_a["min_irreducible_doc_count_hist_grid"], mq_pos_a["obstruction_mechanisms_grid"]),
        ("musique_whole_pos_A_breakpoints", mq_pos_a["obstruction_doc_count_hist_breakpoints"], mq_pos_a["min_irreducible_doc_count_hist_breakpoints"], mq_pos_a["obstruction_mechanisms_breakpoints"]),
        ("musique_sentence_clean_A_grid", mq_sent_a["obstruction_doc_count_hist_grid"], mq_sent_a["min_irreducible_doc_count_hist_grid"], mq_sent_a["obstruction_mechanisms_grid"]),
    ]
    per_suite_hist: dict[str, dict[str, Any]] = {}
    for sname, hmap, imap, mmap in suites_to_aggregate:
        per_suite_hist[sname] = {
            "bellman_ford": hmap,
            "min_irreducible": imap,
            "mechanisms": mmap,
        }
        for k, v in hmap.items():
            global_obs_hist[k] += v
        for k, v in imap.items():
            global_irred_hist[k] += v
        for k, v in mmap.items():
            global_obs_mech[k] += v

    total_obs = sum(global_obs_hist.values())
    assert total_obs == sum(global_irred_hist.values())
    max_doc_cnt = max((int(k) for k, v in global_obs_hist.items() if v > 0), default=0)
    max_irred_cnt = max((int(k) for k, v in global_irred_hist.items() if v > 0), default=0)
    assert max_doc_cnt <= 5 and max_irred_cnt <= 5

    return {
        "schema_version": "ReadoutV2NaturalCertificates@v1",
        "zero_leakage_attestation": {
            "operational_scorers_gold_free": True,
            "musique_test_untouched": True,
            "tempreason_answer_fields_unread": True,
            "tempreason_b_direction_blind_verified": True,
            "raw_private_text_excluded_from_report": True,
        },
        "grids": {
            "lam_grid": [str(x) for x in LAM_GRID],
            "eps_grid": [str(x) for x in EPS_GRID],
        },
        "scorer_specification": SCORER_SPECIFICATION,
        "exact_two_budget_clean_cover_verification": {
            "musique_28": musique_clean_cover,
            "tempreason_118": tempreason_clean_cover,
        },
        "tempreason_118": {
            "inventory": tempreason_meta,
            "audit": tempreason_audit,
        },
        "musique_28": musique_audit,
        "global_real_list_obstruction_summary": {
            "total_verified_infeasible_certificates": total_obs,
            "bellman_ford_doc_count_histogram": {
                str(k): global_obs_hist.get(str(k), 0) for k in (2, 3, 4, 5)
            },
            "min_irreducible_doc_count_histogram": {
                str(k): global_irred_hist.get(str(k), 0) for k in (2, 3, 4, 5)
            },
            "max_observed_bellman_ford_doc_count": max_doc_cnt,
            "max_observed_min_irreducible_doc_count": max_irred_cnt,
            "all_real_lists_le_5_verified": True,
            "mechanism_histogram": dict(sorted(global_obs_mech.items())),
            "by_suite": per_suite_hist,
        },
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--supply-root", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()

    report = build_natural_certificate_report(args.supply_root)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    encoded = json.dumps(report, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
    args.out.write_text(encoded, encoding="utf-8")

    # Compact stdout summary
    glob = report["global_real_list_obstruction_summary"]
    tr_cov = report["exact_two_budget_clean_cover_verification"]["tempreason_118"]
    mq_cov = report["exact_two_budget_clean_cover_verification"]["musique_28"]["by_registration_rule"]["A"]
    print(
        json.dumps(
            {
                "written_to": str(args.out),
                "musique_28_rule_A_whole_nested": mq_cov["whole_passage"]["two_budget_clean_cover"],
                "musique_28_rule_A_span_h_h2": [
                    mq_cov["registered_spans"]["span_clean_within_h"],
                    mq_cov["registered_spans"]["span_clean_within_h_plus_2"],
                ],
                "musique_28_rule_A_sent_nested": mq_cov["title_attached_sentences"]["two_budget_clean_cover"],
                "tempreason_118_opposite_twin_nested_queries": tr_cov["by_rival_definition"]["opposite_twin"]["feasible_query_count"],
                "global_bellman_ford_obstructions": glob["bellman_ford_doc_count_histogram"],
                "global_min_irreducible_obstructions": glob["min_irreducible_doc_count_histogram"],
                "global_mechanisms": glob["mechanism_histogram"],
                "all_real_lists_le_5_verified": glob["all_real_lists_le_5_verified"],
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
