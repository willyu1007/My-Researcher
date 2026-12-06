#!/usr/bin/env python3
"""My-Researcher Experiment Foundation v2 local_process entrypoint for wing2-pmc-gate1ab@v1.

Executes the Phase 28A (Q1 Wing 2) scientific workload across 3 paired cells:
  1. arm1-frontier-follow      (Natural Hop-1 + frozen Qwen2.5-7B-Instruct-4bit frontier + 3 table reads)
  2. arm2-mismatched-donor     (Same Hop-1 + type/cardinality-matched D50 donor frontier + 3 table reads)
  3. arm3-single-step-rewrite  (Zero Hop-1 peek + single-step rewrite + 4 table reads)

Seals the full Gate 1A (Wilson 95% CI + missing-outcome bounds), Gate 1B (exact Shan-Wang /
exact unconditional Tango-score paired 95% CI + Table 4-8 4-way verdict across 3 frozen ONNX
encoders + BM25), and independent r=0..6 reread sweep inside a SHA-256 hashed scientific artifact
and emits ExperimentFoundationProviderResultEnvelope@v1 (result.json).
"""
from __future__ import annotations

import argparse
import fcntl
import hashlib
import json
import math
import os
import sys
from pathlib import Path

CODE_DIR = Path(__file__).resolve().parent
if str(CODE_DIR) not in sys.path:
    sys.path.insert(0, str(CODE_DIR))

import run_wing2_pipeline as pipeline_mod

CELL_KEYS = (
    "arm1-frontier-follow",
    "arm2-mismatched-donor",
    "arm3-single-step-rewrite",
)

CELL_TO_ARM_KEY = {
    "arm1-frontier-follow": "arm1_frontier_follow",
    "arm2-mismatched-donor": "arm2_mismatched_donor",
    "arm3-single-step-rewrite": "arm3_single_step_rewrite",
}


def _normalize_jcs(obj: object) -> object:
    if isinstance(obj, bool) or obj is None or isinstance(obj, (int, str)):
        return obj
    if isinstance(obj, float):
        if math.isfinite(obj) and obj.is_integer():
            return int(obj)
        return obj
    if isinstance(obj, dict):
        return {k: _normalize_jcs(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_normalize_jcs(v) for v in obj]
    return obj


def canonical_json(obj: object) -> str:
    return json.dumps(_normalize_jcs(obj), sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def sha256_bytes(data: bytes) -> str:
    return "sha256:" + hashlib.sha256(data).hexdigest()


def _load_or_run_shared_report(
    *,
    corpus_path: Path,
    model_manifest_path: Path,
    donor_bank_path: Path | None,
    llm_cache_path: Path,
    cache_dir: Path,
    corpus_hash: str,
    vocab_hash: str,
    n_plan: int,
) -> dict:
    code_hash = sha256_bytes((CODE_DIR / "run_wing2_pipeline.py").read_bytes())
    run_key = hashlib.sha256(f"{corpus_hash}:{vocab_hash}:{code_hash}:{n_plan}".encode("utf-8")).hexdigest()[:24]
    cache_dir.mkdir(parents=True, exist_ok=True)
    lock_path = cache_dir / f".lock_{run_key}"
    cached_report_path = cache_dir / f"wing2_report_{run_key}.json"

    with lock_path.open("w", encoding="utf-8") as lock_fh:
        fcntl.flock(lock_fh.fileno(), fcntl.LOCK_EX)
        if cached_report_path.exists():
            return json.loads(cached_report_path.read_text(encoding="utf-8"))
        report = pipeline_mod.run_full_wing2_pipeline(
            corpus_path=corpus_path,
            model_manifest_path=model_manifest_path,
            output_dir=cache_dir / f"run_{run_key}",
            llm_cache_path=llm_cache_path,
            donor_bank_in_path=donor_bank_path,
            n_plan_override=n_plan,
        )
        cached_report_path.write_text(
            json.dumps(report, indent=2, sort_keys=True, ensure_ascii=False) + "\n",
            encoding="utf-8",
        )
        return report


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--cell-key", required=True, choices=CELL_KEYS)
    args = parser.parse_args()

    binding = json.loads(os.environ["EXPERIMENT_FOUNDATION_SOURCE_BINDING_JSON"])
    input_1 = Path(os.environ["EXPERIMENT_FOUNDATION_INPUT_1_DIR"])
    input_2 = Path(os.environ["EXPERIMENT_FOUNDATION_INPUT_2_DIR"])
    output_dir = Path(os.environ["EXPERIMENT_FOUNDATION_OUTPUT_DIR"])
    output_dir.mkdir(parents=True, exist_ok=True)

    corpus_path = input_1 / "parsed_corpus.json"
    model_manifest_path = input_2 / "model_manifest.json"
    config_path = input_2 / "workload_config.json"
    donor_bank_candidate = input_2 / "frozen_d50_donor_bank.json"

    corpus_bytes = corpus_path.read_bytes()
    manifest_bytes = model_manifest_path.read_bytes()
    corpus_hash = sha256_bytes(corpus_bytes)
    vocab_hash = sha256_bytes(manifest_bytes)
    cfg = json.loads(config_path.read_text(encoding="utf-8")) if config_path.exists() else {}
    n_plan = int(cfg.get("n_plan", 30))

    # Deterministic shared cache across the 3 paired cells of the same cycle.
    # NEVER write inside input_2 (pinned read-only mount); seed writable shared cache from input_2 if present.
    shared_cache_root = Path(os.environ.get("WING2_SHARED_CACHE_DIR", str(CODE_DIR.parent / ".run_cache")))
    shared_cache_root.mkdir(parents=True, exist_ok=True)
    seed_llm_cache = input_2 / "llm_deterministic_cache.json"
    llm_cache_path = shared_cache_root / f"llm_cache_{vocab_hash[7:23]}.json"
    if seed_llm_cache.exists() and not llm_cache_path.exists():
        llm_cache_path.write_bytes(seed_llm_cache.read_bytes())

    report = _load_or_run_shared_report(
        corpus_path=corpus_path,
        model_manifest_path=model_manifest_path,
        donor_bank_path=donor_bank_candidate if donor_bank_candidate.exists() else None,
        llm_cache_path=llm_cache_path,
        cache_dir=shared_cache_root,
        corpus_hash=corpus_hash,
        vocab_hash=vocab_hash,
        n_plan=n_plan,
    )

    arm_key = CELL_TO_ARM_KEY[args.cell_key]
    primary_g1b = report["stage4_gate1b_primary"]
    arm_metrics = primary_g1b["arms"][arm_key]
    primary_ppm = int(arm_metrics["rate_ppm"])
    m_admitted = int(primary_g1b["m_admitted"])

    evidence_payload = {
        "schema_version": "Wing2PmcGate1abCellEvidence@v1",
        "cell_key": args.cell_key,
        "arm_key": arm_key,
        "corpus_sha256": corpus_hash,
        "model_manifest_sha256": vocab_hash,
        "report": report,
    }
    evidence_path = output_dir / f"wing2_pmc_evidence_{args.cell_key}.json"
    evidence_bytes = (json.dumps(evidence_payload, indent=2, sort_keys=True, ensure_ascii=False) + "\n").encode("utf-8")
    evidence_path.write_bytes(evidence_bytes)

    scientific_result = {
        "schema_version": "ExperimentFoundationScientificResultPayload@v1",
        "observations": [
            {
                "observation_key": "wing2_gate1b_exact_topk_hit_ppm",
                "metric_key": "gate1b_exact_topk_hit_ppm",
                "split_key": "pmc_eval",
                "value": primary_ppm,
                "value_type": "number",
                "unit": "ppm",
                "statistic": {
                    "kind": "proportion",
                    "sample_size": m_admitted,
                },
                "uncertainty": {
                    "kind": "none",
                    "reason": "not_required_by_protocol",
                },
            }
        ],
        "artifacts": [],
    }

    deploy_ci = primary_g1b["primary_delta_deploy_arm1_minus_arm3"]
    mech_ci = primary_g1b["secondary_delta_mech_arm1_minus_arm2"]
    g1a_v = report["stage2_gate1a"]["table_4_8_verdict"]

    envelope = {
        "result_envelope_schema": binding["result_envelope_schema"],
        "execution_bundle_revision_id": binding["execution_bundle_revision_id"],
        "execution_bundle_revision_hash": binding["execution_bundle_revision_hash"],
        "run_id": binding["run_id"],
        "run_manifest_hash": binding["run_manifest_hash"],
        "run_cell_id": binding["run_cell_id"],
        "cell_key": binding["cell_key"],
        "training_task_spec_id": binding["training_task_spec_id"],
        "training_task_spec_hash": binding["training_task_spec_hash"],
        "parser_profile_version": binding["parser_profile_version"],
        "parser_profile_hash": binding["parser_profile_hash"],
        "outputs": {
            "scientific_result": scientific_result,
            "cell_summary": {
                "primary_encoder": primary_g1b["encoder"],
                "local_llm_repo": report["model_manifest"]["repo_id"],
                "arm_key": arm_key,
                "exact_topk_hit_ppm": primary_ppm,
                "exact_topk_hit_rate": arm_metrics["rate"],
                "exact_topk_wilson_95": arm_metrics["wilson_95"],
                "top1_hit_rate": arm_metrics["top1_rate"],
                "mean_reads": arm_metrics["mean_reads"],
                "mean_tokens": arm_metrics["mean_tokens"],
                "m_admitted": m_admitted,
                "gate1a_decidable_D": g1a_v["decidable_D"],
                "gate1a_verdict": g1a_v["verdict"],
                "gate1b_deploy_delta_hat": deploy_ci["paired_ci"]["delta_hat"],
                "gate1b_deploy_exact_ci_95": deploy_ci["paired_ci"]["ci_95"],
                "gate1b_deploy_verdict": deploy_ci["verdict"],
                "gate1b_mech_delta_hat": mech_ci["paired_ci"]["delta_hat"],
                "gate1b_mech_exact_ci_95": mech_ci["paired_ci"]["ci_95"],
                "full_list_L_zero_leakage_rate": arm_metrics["full_list_L_zero_leakage_rate"],
                "evidence_file": evidence_path.name,
                "evidence_sha256": sha256_bytes(evidence_bytes),
            },
        },
    }

    (output_dir / "result.json").write_text(canonical_json(envelope), encoding="utf-8")


if __name__ == "__main__":
    main()
