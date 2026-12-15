"""Priority 1-3 quantitative feasibility audit across MuSiQue, TempReason, HotpotQA, and HybridQA.

Strictly read-only over frozen supply-pilot checks. Produces a single deterministic summary table
without touching sealed MuSiQue test or fabricating cross-corpus pooled rates.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any


def build_natural_priority_audit(supply_root: Path) -> dict[str, Any]:
    checks = supply_root / "checks"
    rem = json.loads((checks / "remaining.json").read_text(encoding="utf-8"))
    cov = json.loads((checks / "passage-coverage.json").read_text(encoding="utf-8"))
    pres = json.loads((checks / "passage-results.json").read_text(encoding="utf-8"))
    temp = json.loads((checks / "temporal.json").read_text(encoding="utf-8"))
    hot = json.loads((checks / "hotpot-results.json").read_text(encoding="utf-8"))
    hyb = json.loads((checks / "hybrid-results.json").read_text(encoding="utf-8"))

    # MuSiQue confirmed-Q coverage (full dual registration A)
    m_full = cov["by_group"]["all/q"]["answers"]["A"]["full"]
    m_q_rate = 28 / 399

    return {
        "schema_version": "ReadoutV2NaturalPriorityAudit@v1",
        "sources_ranked": [
            {
                "priority": "P1",
                "source": "MuSiQue TRAIN (existing confirmed-Q + strict no-title remainder)",
                "confirmed_Q_available_now": 28,
                "remaining_unscreened_ceilings": {
                    "exact_dedup": rem["policies"]["exact"]["ceiling"],
                    "normalized_dedup": rem["policies"]["normalized"]["ceiling"],
                    "strict_no_title_reuse": rem["policies"]["titles"]["ceiling"],
                },
                "expected_additional_Q_extrapolated": {
                    "from_normalized_129": round(rem["policies"]["normalized"]["ceiling"] * m_q_rate, 1),
                    "from_no_title_27": round(rem["policies"]["titles"]["ceiling"] * m_q_rate, 1),
                },
                "physical_isolation_on_28": {
                    "positive_at_h": m_full["positive1"],
                    "positive_at_h_plus_2": m_full["positive2"],
                    "whole_passage_clean_both_budgets": m_full["nested"],
                    "whole_passage_unavoidable_cooccurrence": m_full["unavoidable"],
                    "span_clean_within_h": m_full["spans_within1"],
                    "span_clean_within_h_plus_2": m_full["spans_within2"],
                    "neither_whole_nor_span_clean": m_full["neither"],
                },
                "finite_census_review_cap_hw_005": 28 // 20,
                "recommendation": (
                    "Retain all 28 confirmed-Q contexts stratified into {whole-clean: 3, span-only: 16, co-occurring: 9} "
                    "for mechanism & 5-doc obstruction verification. Do NOT spend budget on title-reused 125-129 draw (~9 Q); "
                    "optionally inspect only the 27 strict no-title pairs."
                ),
            },
            {
                "priority": "P2A",
                "source": "TempReason (strict disjoint before/after directional twins)",
                "disjoint_contexts_available_now": temp["strict_contexts"],
                "directional_queries_available_now": 2 * temp["strict_contexts"],
                "finite_census_review_cap_hw_005": temp["strict_contexts"] // 20,
                "external_registration_cost_usd": 0.0,
                "recommendation": (
                    "Highest immediate SNR zero-cost natural mechanism diagnostic (118 disjoint contexts, 236 queries). "
                    "Ready for Colab frozen-reader 8-comparison & 5-doc certificate evaluation immediately after Gate G2."
                ),
            },
            {
                "priority": "P2B",
                "source": "HotpotQA TRAIN (excluding 264 already attempted)",
                "frame_size_total": hot["strata"]["cue"]["N"] + hot["strata"]["other"]["N"],
                "already_attempted_excluded": hot["attempted"],
                "weighted_Q_rate": round(hot["screen_rates"]["Q_both"], 6),
                "weighted_Q_possible_rate": round(hot["screen_rates"]["Q_possible"], 6),
                "agreement_kappa_C": round(hot["agreement"]["C"]["raw"]["kappa"], 6),
                "agreement_kappa_Q": round(hot["agreement"]["Q"]["raw"]["kappa"], 6),
                "estimated_frame_Q_pool": round((hot["strata"]["cue"]["N"] + hot["strata"]["other"]["N"]) * hot["screen_rates"]["Q_both"], 1),
                "recommendation": (
                    "Only multi-passage corpus large enough for an N~100 confirmed-Q finite census (r_j <= 5). "
                    "Use gold-free Colab 14B pre-stratification + fixed-sample Horvitz-Thompson/Hajek ratio estimation "
                    "preserving a positive-probability low-score stratum (never stop on hitting 100)."
                ),
            },
            {
                "priority": "P2C",
                "source": "HybridQA TRAIN (separate table+text diagnostic only)",
                "frame_size_total": hyb["strata"]["cue"]["N"] + hyb["strata"]["other"]["N"],
                "already_attempted": hyb["attempted"],
                "weighted_Q_rate": round(hyb["screen_rates"]["Q_both"], 6),
                "agreement_kappa_C": round(hyb["agreement"]["C"]["raw"]["kappa"], 6),
                "agreement_kappa_Q": round(hyb["agreement"]["Q"]["raw"]["kappa"], 6),
                "recommendation": (
                    "Diagnostic-only: table cells cannot be equated to text-passage reading slots (h, h+2), "
                    "and historical protocol logged only the first table rival (insufficient for clean-cover certificates)."
                ),
            },
        ],
        "asymptotic_2991_status": (
            "Unsupported by any single natural corpus without pooling heterogeneous populations; "
            "pivot primary empirical claim to finite-cohort mechanism certificates + exact 5-doc obstructions."
        ),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--supply-root", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()

    rep = build_natural_priority_audit(args.supply_root)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(rep, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(rep, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
