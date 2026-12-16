"""Full local CPU evaluation & logprob diagnostic driver for readout-v2 Colab runs.

Decodes embedded logprobs_npz_b64, verifies SHA-256 integrity, computes fixed-denominator
failure decompositions, clustered paired differences, Gate P1 canonical-greedy invariance,
greedy vs sequence-MAP (+EOS) comparisons, and root null-vs-pair mass diagnostics.
"""
from __future__ import annotations

import argparse
import base64
import io
import json
import math
from collections import defaultdict
from pathlib import Path
from typing import Any

from common import sha256_bytes
from scorer import score_map_eos_diagnostics, score_run


def analyze_root_mass_from_npz(
    result: dict[str, Any],
    manifest_rows: list[dict[str, Any]],
) -> dict[str, Any]:
    b64 = result.get("logprobs_npz_b64")
    expected_sha = result.get("logprobs_npz_sha256")
    if not b64:
        return {"available": False}
    import numpy as np

    raw_bytes = base64.b64decode(b64)
    actual_sha = sha256_bytes(raw_bytes)
    if expected_sha and actual_sha != expected_sha:
        raise ValueError(f"logprobs_npz SHA-256 mismatch: {actual_sha} != {expected_sha}")

    npz = np.load(io.BytesIO(raw_bytes), allow_pickle=False)
    call_ids = [str(x) for x in npz["call_ids"].tolist()]
    eos_lp = npz["leaf_eos_logp"]  # [N, 37], index 0 is "null", 1..36 are pairs
    man_by_id = {r["call_id"]: r for r in manifest_rows}

    by_grp: dict[str, list[dict[str, float]]] = defaultdict(list)
    for idx, cid in enumerate(call_ids):
        meta = man_by_id.get(cid)
        if meta is None:
            continue
        vec = eos_lp[idx]
        p_null = math.exp(float(vec[0]))
        pair_probs = [math.exp(float(v)) for v in vec[1:]]
        sum_pairs = sum(pair_probs)
        max_pair = max(pair_probs)
        total_canon = p_null + sum_pairs
        by_grp[f"{meta['source']}:{meta['view_kind']}"].append(
            {
                "p_null": p_null,
                "max_pair": max_pair,
                "sum_pairs": sum_pairs,
                "total_canonical_mass": total_canon,
                "null_beats_max_pair_but_loses_sum": float(p_null > max_pair and sum_pairs > p_null),
            }
        )

    out = {}
    for k, rows in sorted(by_grp.items()):
        n = len(rows)
        out[k] = {
            "n": n,
            "mean_p_null": round(sum(r["p_null"] for r in rows) / n, 6),
            "mean_max_pair": round(sum(r["max_pair"] for r in rows) / n, 6),
            "mean_sum_pairs": round(sum(r["sum_pairs"] for r in rows) / n, 6),
            "mean_total_canonical_mass": round(sum(r["total_canonical_mass"] for r in rows) / n, 6),
            "root_myopia_rate": round(sum(r["null_beats_max_pair_but_loses_sum"] for r in rows) / n, 6),
        }
    return {"available": True, "npz_sha256_verified": actual_sha, "by_group": out}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--result", type=Path, required=True)
    parser.add_argument("--build-summary", type=Path, default=None)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()

    manifest_rows = [json.loads(l) for l in args.manifest.read_text(encoding="utf-8").splitlines() if l.strip()]
    result = json.loads(args.result.read_text(encoding="utf-8"))
    preds = result["predictions"]

    score_rep = score_run(manifest_rows, preds)
    map_diag = score_map_eos_diagnostics(manifest_rows, preds)
    mass_diag = analyze_root_mass_from_npz(result, manifest_rows)
    build_meta = json.loads(args.build_summary.read_text(encoding="utf-8")) if args.build_summary and args.build_summary.exists() else None

    served_rate = score_rep["total_calls_returned"] / max(1, score_rep["total_calls_planned"])
    inv = score_rep["canonical_greedy_invariance"]
    full_report = {
        "schema_version": "ReadoutV2FullEvaluation@v1",
        "model_revisions": result.get("model_revisions"),
        "hardware_provenance": result.get("hardware_provenance"),
        "timing": result.get("timing"),
        "grammar_audit": result.get("grammar_audit"),
        "literal_baselines": build_meta.get("literal_baselines") if build_meta else None,
        "gates": {
            "served_rate": round(served_rate, 6),
            "gate_served_995": served_rate >= 0.995,
            "gate_P1_invariance_100": inv["eligible_canonical_free2"] > 0 and inv["mismatch_count"] == 0,
        },
        "scores": score_rep,
        "map_eos_vs_greedy": map_diag,
        "root_mass_diagnostics": mass_diag,
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(full_report, ensure_ascii=False, indent=2), encoding="utf-8")

    # Concise stdout summary
    print("=== GATES & TIMING ===")
    print(json.dumps({"model": result.get("model_revisions"), "timing": result.get("timing"), "gates": full_report["gates"], "invariance": inv}, indent=2))
    print("\n=== FIXED-DENOMINATOR GROUP SCORES ===")
    for k, v in score_rep["groups"].items():
        print(
            f"  {k:40s} exact={v['exact_count']:3d}/{v['cases']:3d} ({v['exact_rate']*100:5.1f}%) "
            f"| all_worlds={v['all_worlds_exact_families']:2d}/{v['families']:2d} ({v['all_worlds_exact_rate']*100:5.1f}%) "
            f"| val_ok={v['value_ok_rate']*100:5.1f}% | abstain={v['abstain_rate']*100:5.1f}%"
        )
        print(f"      outcomes={v['outcomes']}")
    print("\n=== CLUSTERED PAIRED DIFFERENCES BY BASE UNIT ===")
    for k, d in score_rep["clustered_paired_diffs"].items():
        print(f"  {k:55s} mean={d['mean']*100:+6.2f}pp  95%CI=[{d['ci95_low']*100:+6.2f}, {d['ci95_high']*100:+6.2f}]pp (n={d['n_clusters']})")
    print("\n=== GREEDY vs 37-LEAF SEQUENCE MAP (+EOS) ===")
    print(json.dumps(map_diag, indent=2))
    print("\n=== ROOT CANONICAL MASS DIAGNOSTICS ===")
    print(json.dumps(mass_diag, indent=2))


if __name__ == "__main__":
    main()
