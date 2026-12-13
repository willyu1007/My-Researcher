#!/usr/bin/env python3
"""My-Researcher Experiment Foundation v2 local_process entrypoint for paper2-musique-cycle1-audit@v1.

Executes Paper 2 ValidationCycle 1 (musique_natural_qualification_and_measurement_audit):
  - Probe 1A: Arm-independent natural qualification eligibility screening across all 1,198 twin-safe
    dev_audit MuSiQue cases + dual-track blinded source-offset annotation (Track A: lexical BM25
    sequential hop-by-hop vs Track B: dense ONNX BGE-small-en-v1.5 blinded verifier, both strictly
    blinded to is_supporting / paragraph_support_idx / answerable) + separate pre-adjudication
    inter-rater reliability (Cohen kappa, Krippendorff alpha, Wilson 95% CI) and documented
    disagreement adjudication log.
  - Probe 1B: Prospective no-assumed-effect Cycle 3 adequacy calculation + frozen fixed-denominator
    readout specification & stress-test suite (missing binding, incompatible binding, empty,
    duplicate, invalid-offset invariance) + paired natural-case comparison of Cell 1
    (fixed-denominator-qualification-readout) vs Cell 2 (support-passage-proxy-control).
  - cc1 provenance audit verification (empty v1a decision memory vs 4 v1b topic question candidates).

Emits ECMAScript-exact canonical result.json + digest-bound paper2_cycle1_scientific_report.json.
"""
from __future__ import annotations

import argparse
from decimal import Decimal
import fcntl
import hashlib
import json
import math
import os
import sys
import time
from pathlib import Path
from typing import Any

CODE_DIR = Path(__file__).resolve().parent
if str(CODE_DIR) not in sys.path:
    sys.path.insert(0, str(CODE_DIR))

import audit_pipeline as pipeline_mod

CELL_KEYS = (
    "fixed-denominator-qualification-readout",
    "support-passage-proxy-control",
)

MAX_SAFE_ECMA_INT = (1 << 53) - 1


def format_ecmascript_number(value: float) -> str:
    """Format finite IEEE-754 float strictly matching ECMAScript Number.prototype.toString() / RFC 8785 JCS."""
    if not math.isfinite(value):
        raise ValueError(f"Non-finite float cannot be serialized to canonical JSON: {value!r}")
    if value == 0.0:
        return "0"
    neg = value < 0.0
    av = abs(value)
    d = Decimal(repr(av)).normalize()
    sign, digits, exp = d.as_tuple()
    assert sign == 0 and isinstance(exp, int)
    n_digits = len(digits)
    k = exp + n_digits - 1
    dig_str = "".join(str(x) for x in digits)

    if -6 <= k < 21:
        if k >= n_digits - 1:
            out = dig_str + ("0" * (k - n_digits + 1))
        elif k >= 0:
            out = dig_str[: k + 1] + "." + dig_str[k + 1 :]
        else:
            out = "0." + ("0" * (-k - 1)) + dig_str
    else:
        mant = dig_str if n_digits == 1 else f"{dig_str[0]}.{dig_str[1:]}"
        exp_sign = "+" if k >= 0 else "-"
        out = f"{mant}e{exp_sign}{abs(k)}"

    return f"-{out}" if neg else out


def canonical_json(obj: Any) -> str:
    """ECMAScript/RFC-8785 JCS compatible canonical JSON serializer matching canonicalizeExperimentV2Json."""
    if obj is None:
        return "null"
    if isinstance(obj, bool):
        return "true" if obj else "false"
    if isinstance(obj, int):
        if abs(obj) <= MAX_SAFE_ECMA_INT:
            return str(obj)
        as_float = float(obj)
        if not math.isfinite(as_float) or int(as_float) != obj:
            raise ValueError(f"Integer {obj} overflows lossless IEEE-754 double")
        return format_ecmascript_number(as_float)
    if isinstance(obj, float):
        return format_ecmascript_number(obj)
    if isinstance(obj, str):
        return json.dumps(obj, ensure_ascii=False)
    if isinstance(obj, (list, tuple)):
        return "[" + ",".join(canonical_json(item) for item in obj) + "]"
    if isinstance(obj, dict):
        items = sorted(obj.items(), key=lambda kv: kv[0].encode("utf-16-be"))
        return "{" + ",".join(f"{json.dumps(k, ensure_ascii=False)}:{canonical_json(v)}" for k, v in items) + "}"
    raise TypeError(f"Unsupported type for canonical_json: {type(obj)!r}")


def sha256_bytes(data: bytes) -> str:
    return "sha256:" + hashlib.sha256(data).hexdigest()


def atomic_write_bytes(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.parent / f".{path.name}.{os.getpid()}.{time.time_ns()}.tmp"
    tmp.write_bytes(data)
    os.replace(tmp, path)


def compute_full_dir_digest(target_dir: Path) -> dict[str, Any]:
    entries: dict[str, str] = {}
    for p in sorted(target_dir.rglob("*")):
        if not p.is_file():
            continue
        rel = str(p.relative_to(target_dir))
        if "__pycache__" in p.parts or p.name.startswith(".") or p.suffix in (".pyc", ".pyo"):
            continue
        entries[rel] = sha256_bytes(p.read_bytes())
    aggregate = sha256_bytes(canonical_json(entries).encode("utf-8"))
    return {"aggregate": aggregate, "files": entries}


def _load_or_run_shared_report(
    *,
    input_1: Path,
    input_2: Path,
    cache_dir: Path,
    run_key: str,
    full_input_digests: dict[str, Any],
    run_id: str,
    cell_key: str,
) -> tuple[dict[str, Any], bool]:
    cache_dir.mkdir(parents=True, exist_ok=True)
    lock_path = cache_dir / f".lock_{run_key}"
    cached_report_path = cache_dir / f"paper2_cycle1_report_{run_key}.json"
    llm_cache_path = cache_dir / f"llm_cache_{run_key}.json"

    with lock_path.open("w", encoding="utf-8") as lock_fh:
        fcntl.flock(lock_fh.fileno(), fcntl.LOCK_EX)

        if cached_report_path.exists():
            cached = json.loads(cached_report_path.read_text(encoding="utf-8"))
            cached_prov = cached.get("entrypoint_cache_provenance") or {}
            if cached_prov.get("run_key") == run_key and cached_prov.get("full_input_digests") == full_input_digests:
                return cached, True

        report = pipeline_mod.run_cycle1_audit(
            corpus_dir=input_1,
            protocol_dir=input_2,
            output_dir=cache_dir / f"run_{run_key}",
            llm_cache_path=llm_cache_path,
        )
        report["entrypoint_cache_provenance"] = {
            "run_key": run_key,
            "producing_run_id": run_id,
            "producing_cell_key": cell_key,
            "full_input_digests": full_input_digests,
        }
        report_bytes = (json.dumps(report, indent=2, sort_keys=True, ensure_ascii=False) + "\n").encode("utf-8")
        atomic_write_bytes(cached_report_path, report_bytes)
        return report, False


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--cell-key", required=True, choices=CELL_KEYS)
    args = parser.parse_args()

    binding = json.loads(os.environ["EXPERIMENT_FOUNDATION_SOURCE_BINDING_JSON"])
    input_1 = Path(os.environ["EXPERIMENT_FOUNDATION_INPUT_1_DIR"])
    input_2 = Path(os.environ["EXPERIMENT_FOUNDATION_INPUT_2_DIR"])
    output_dir = Path(os.environ["EXPERIMENT_FOUNDATION_OUTPUT_DIR"])
    output_dir.mkdir(parents=True, exist_ok=True)

    code_digest_info = compute_full_dir_digest(CODE_DIR)
    input_1_digest_info = compute_full_dir_digest(input_1)
    input_2_digest_info = compute_full_dir_digest(input_2)
    req_lock_path = CODE_DIR.parent / "requirements.lock"
    req_lock_sha256 = sha256_bytes(req_lock_path.read_bytes()) if req_lock_path.exists() else None

    full_input_digests = {
        "execution_bundle_revision_id": str(binding["execution_bundle_revision_id"]),
        "execution_bundle_revision_hash": str(binding["execution_bundle_revision_hash"]),
        "run_manifest_hash": str(binding["run_manifest_hash"]),
        "parser_profile_version": str(binding["parser_profile_version"]),
        "parser_profile_hash": str(binding["parser_profile_hash"]),
        "requirements_lock_sha256": req_lock_sha256,
        "code_dir_aggregate_sha256": code_digest_info["aggregate"],
        "code_files_sha256": code_digest_info["files"],
        "input_1_aggregate_sha256": input_1_digest_info["aggregate"],
        "input_1_files_sha256": input_1_digest_info["files"],
        "input_2_aggregate_sha256": input_2_digest_info["aggregate"],
        "input_2_files_sha256": input_2_digest_info["files"],
    }
    run_key = hashlib.sha256(canonical_json(full_input_digests).encode("utf-8")).hexdigest()[:32]

    shared_cache_root = Path(os.environ.get("PAPER2_SHARED_CACHE_DIR", str(CODE_DIR.parent / ".run_cache")))
    report, is_cache_replay = _load_or_run_shared_report(
        input_1=input_1,
        input_2=input_2,
        cache_dir=shared_cache_root,
        run_key=run_key,
        full_input_digests=full_input_digests,
        run_id=str(binding["run_id"]),
        cell_key=args.cell_key,
    )

    cell_metrics = report["probe_1b_readout_comparison"]["cells"][args.cell_key]
    primary_ppm = int(cell_metrics["observable_qualification_error_detection_ppm"])
    sample_size = int(cell_metrics["denominator_n"])

    run_report_payload = {
        **report,
        "cell_execution_provenance": {
            "run_id": binding["run_id"],
            "run_cell_id": binding["run_cell_id"],
            "cell_key": args.cell_key,
            "cache_key": run_key,
            "cache_replay": is_cache_replay,
            "producing_run_id": report["entrypoint_cache_provenance"]["producing_run_id"],
            "producing_cell_key": report["entrypoint_cache_provenance"]["producing_cell_key"],
        },
    }
    report_path = output_dir / "paper2_cycle1_scientific_report.json"
    report_bytes = (json.dumps(run_report_payload, indent=2, sort_keys=True, ensure_ascii=False) + "\n").encode("utf-8")
    atomic_write_bytes(report_path, report_bytes)
    report_sha256 = sha256_bytes(report_bytes)

    scientific_result = {
        "schema_version": "ExperimentFoundationScientificResultPayload@v1",
        "observations": [
            {
                "observation_key": "paper2_observable_qual_error_detection_ppm",
                "metric_key": "observable_qualification_error_detection_ppm",
                "split_key": "musique_dev_audit",
                "value": primary_ppm,
                "value_type": "number",
                "unit": "ppm",
                "statistic": {
                    "kind": "proportion",
                    "sample_size": sample_size,
                },
                "uncertainty": {
                    "kind": "none",
                    "reason": "not_required_by_protocol",
                },
            }
        ],
        "artifacts": [
            {
                "artifact_key": "paper2_cycle1_scientific_report",
                "artifact_kind": "paper2_cycle1_scientific_report_json",
                "content_hash": report_sha256,
                "byte_size": len(report_bytes),
                "media_type": "application/json",
            }
        ],
    }

    probe1a = report["probe_1a_eligibility_and_annotation"]
    probe1b = report["probe_1b_readout_comparison"]
    adequacy = report["prospective_adequacy"]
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
                "cell_key": args.cell_key,
                "cache_key": run_key,
                "cache_replay": is_cache_replay,
                "observable_qualification_error_detection_ppm": primary_ppm,
                "observable_qualification_error_detection_rate": cell_metrics["detection_rate"],
                "denominator_n": sample_size,
                "delta_readout_minus_support_proxy_ppm": probe1b["paired_comparison"]["delta_ppm"],
                "mcnemar_exact_p_value": probe1b["paired_comparison"]["mcnemar_exact_p_value"],
                "pre_adjudication_cohen_kappa": probe1a["pre_adjudication_reliability"]["cohen_kappa"],
                "pre_adjudication_raw_agreement": probe1a["pre_adjudication_reliability"]["raw_agreement"],
                "source_offset_verification_rate": probe1a["pre_adjudication_reliability"]["source_offset_verification_rate"],
                "eligible_count_dev_audit": probe1a["screening"]["eligible_count"],
                "screened_count_dev_audit": probe1a["screening"]["screened_count"],
                "projected_sealed_eval_eligible_lower_95": adequacy["projected_sealed_eval_eligible_lower_95"],
                "adequacy_conservative_pass": adequacy["passes_conservative_n_min"],
                "adequacy_worst_case_pass": adequacy["passes_worst_case_n_min"],
                "stress_tests_all_passed": probe1b["fixed_denominator_stress_tests"]["all_passed"],
                "scientific_report_file": report_path.name,
                "scientific_report_sha256": report_sha256,
            },
        },
    }

    atomic_write_bytes(output_dir / "result.json", canonical_json(envelope).encode("utf-8"))


if __name__ == "__main__":
    main()
