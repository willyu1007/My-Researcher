#!/usr/bin/env python3
"""My-Researcher Experiment Foundation v2 local_process entrypoint for wing2-pmc-gate1ab@v1.

Hardened v2 (Phase 28A-1b):
  - Keys shared sibling-cell report cache by the COMPLETE cryptographic digest of ALL code files
    (entrypoint.py, run_wing2_pipeline.py, pmc_parser_and_hrel.py, shan_wang_ci.py, shan_wang_core.c),
    corpus, model manifest (incl. all 3 pinned ONNX encoder digests), donor bank, seed cache, and
    workload config; records producing_run_id and cache_replay boolean.
  - Uses run-key-scoped writable LLM cache seeded STRICTLY inside fcntl.flock via atomic rename.
  - Requires explicit n_plan in workload_config.json (never silently defaults to 30).
  - Emits ECMAScript-exact canonical JSON (matching canonicalizeExperimentV2Json byte-for-byte on
    floats such as 1e-5 -> 0.00001 and -0.0 -> 0).
  - Machine-binds run-owned wing2_scientific_report.json as a digest-verified EF v2 scientific
    artifact slot matching authority/protocol.json.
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


def format_ecmascript_number(value: float) -> str:
    """Format finite IEEE-754 float strictly matching ECMAScript Number.prototype.toString() / RFC 8785 JCS.
    Critically ensures 1e-6 <= |x| < 1e21 uses fixed-point notation (e.g. 1e-5 -> '0.00001', NOT '1e-05')
    and -0.0 -> '0', matching Node/V8 JSON.stringify & canonicalizeExperimentV2Json byte-for-byte!
    """
    if not math.isfinite(value):
        raise ValueError(f"Non-finite float cannot be serialized to canonical JSON: {value!r}")
    if value == 0.0:
        return "0"
    neg = value < 0.0
    av = abs(value)
    # Python repr(av) uses Gay's shortest round-trip IEEE-754 decimal representation (identical digits to V8)
    d = Decimal(repr(av)).normalize()
    sign, digits, exp = d.as_tuple()
    assert sign == 0 and isinstance(exp, int)
    # Scientific exponent k where av = d0.d1... * 10^k
    n_digits = len(digits)
    k = exp + n_digits - 1
    dig_str = "".join(str(x) for x in digits)

    if -6 <= k < 21:
        if k >= n_digits - 1:
            # Integer with trailing zeros
            out = dig_str + ("0" * (k - n_digits + 1))
        elif k >= 0:
            # Decimal point inside digits
            out = dig_str[: k + 1] + "." + dig_str[k + 1 :]
        else:
            # 0.000...digits (k in [-6, -1])
            out = "0." + ("0" * (-k - 1)) + dig_str
    else:
        # Exponential notation matching ECMAScript: e+21 / e-7 (no leading zero on exponent!)
        mant = dig_str if n_digits == 1 else f"{dig_str[0]}.{dig_str[1:]}"
        exp_sign = "+" if k >= 0 else "-"
        out = f"{mant}e{exp_sign}{abs(k)}"

    return f"-{out}" if neg else out


MAX_SAFE_ECMA_INT = (1 << 53) - 1


def canonical_json(obj: Any) -> str:
    """ECMAScript/RFC-8785 JCS compatible canonical JSON serializer matching canonicalizeExperimentV2Json:
    - IEEE-754 float formatting identical to ECMAScript Number.prototype.toString()
    - Rejects integers outside IEEE-754 safe integer range (-2^53+1 .. 2^53-1)
    - Sorts object keys by UTF-16 code unit order (matching JS Array.prototype.sort / RFC 8785 JCS)
    """
    if obj is None:
        return "null"
    if isinstance(obj, bool):
        return "true" if obj else "false"
    if isinstance(obj, int):
        if abs(obj) <= MAX_SAFE_ECMA_INT:
            return str(obj)
        try:
            as_float = float(obj)
        except OverflowError as exc:
            raise ValueError(f"Integer {obj} overflows IEEE-754 double for ECMAScript canonical JSON") from exc
        if not math.isfinite(as_float) or int(as_float) != obj:
            raise ValueError(
                f"Integer {obj} cannot be represented losslessly as an ECMAScript IEEE-754 Number"
            )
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
    """Hash ALL files in target_dir recursively (ignoring __pycache__/hidden/bytecode files)."""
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


def parse_strict_bool(val: Any, field_name: str) -> bool:
    """Require genuine JSON boolean (rejecting strings like 'false' that bool() coerces to True, P1-4)."""
    if isinstance(val, bool):
        return val
    raise ValueError(f"workload_config.json field '{field_name}' must be a JSON boolean, got {val!r}")


def _load_or_run_shared_report(
    *,
    corpus_path: Path,
    model_manifest_path: Path,
    donor_bank_path: Path | None,
    donor_bank_expected_sha256: str | None,
    bm25_donor_bank_path: Path | None,
    bm25_donor_bank_expected_sha256: str | None,
    locked_manifest_path: Path | None,
    build_donor_bank: bool,
    seed_llm_cache_path: Path | None,
    cache_dir: Path,
    run_key: str,
    full_input_digests: dict[str, Any],
    run_id: str,
    cell_key: str,
    n_plan: int,
) -> tuple[dict, bool]:
    cache_dir.mkdir(parents=True, exist_ok=True)
    lock_path = cache_dir / f".lock_{run_key}"
    cached_report_path = cache_dir / f"wing2_report_{run_key}.json"
    llm_cache_path = cache_dir / f"llm_cache_{run_key}.json"

    with lock_path.open("w", encoding="utf-8") as lock_fh:
        fcntl.flock(lock_fh.fileno(), fcntl.LOCK_EX)

        # P2-E5: Seed run-scoped writable LLM cache STRICTLY under lock via atomic rename!
        if seed_llm_cache_path is not None and seed_llm_cache_path.exists() and not llm_cache_path.exists():
            atomic_write_bytes(llm_cache_path, seed_llm_cache_path.read_bytes())

        if cached_report_path.exists():
            cached = json.loads(cached_report_path.read_text(encoding="utf-8"))
            cached_prov = cached.get("entrypoint_cache_provenance") or {}
            # P1-E1: Cryptographically verify full input + bundle + lock + protocol bindings on cache hit!
            if cached_prov.get("run_key") == run_key and cached_prov.get("full_input_digests") == full_input_digests:
                return cached, True

        report = pipeline_mod.run_full_wing2_pipeline(
            corpus_path=corpus_path,
            model_manifest_path=model_manifest_path,
            output_dir=cache_dir / f"run_{run_key}",
            n_plan=n_plan,
            llm_cache_path=llm_cache_path,
            donor_bank_in_path=donor_bank_path,
            donor_bank_expected_sha256=donor_bank_expected_sha256,
            bm25_donor_bank_in_path=bm25_donor_bank_path,
            bm25_donor_bank_expected_sha256=bm25_donor_bank_expected_sha256,
            locked_manifest_path=locked_manifest_path,
            build_donor_bank=build_donor_bank,
            verify_model_hashes=True,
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

    corpus_path = input_1 / "parsed_corpus.json"
    model_manifest_path = input_2 / "model_manifest.json"
    config_path = input_2 / "workload_config.json"
    donor_bank_candidate = input_2 / "frozen_d50_donor_bank.json"
    bm25_donor_bank_candidate = input_2 / "frozen_d50_bm25_donor_bank.json"
    seed_llm_cache = input_2 / "llm_deterministic_cache.json"

    if not config_path.exists():
        raise FileNotFoundError(f"Required workload_config.json missing in {input_2}")
    cfg_bytes = config_path.read_bytes()
    cfg = json.loads(cfg_bytes.decode("utf-8"))
    if "n_plan" not in cfg or isinstance(cfg["n_plan"], bool) or int(cfg["n_plan"]) <= 0:
        raise ValueError("workload_config.json MUST specify an explicit positive integer 'n_plan'")
    n_plan = int(cfg["n_plan"])
    build_donor_bank = parse_strict_bool(cfg.get("build_donor_bank", False), "build_donor_bank")
    locked_manifest_candidate = input_1 / "locked_manifest.json"
    locked_manifest_path = locked_manifest_candidate if locked_manifest_candidate.exists() else None
    donor_bank_expected_sha256 = cfg.get("donor_bank_expected_sha256")
    bm25_donor_bank_expected_sha256 = cfg.get("bm25_donor_bank_expected_sha256")
    donor_bank_path = donor_bank_candidate if donor_bank_candidate.exists() else None
    bm25_donor_bank_path = bm25_donor_bank_candidate if bm25_donor_bank_candidate.exists() else None
    if not build_donor_bank:
        if donor_bank_path is None or not donor_bank_expected_sha256:
            raise FileNotFoundError(
                "build_donor_bank is False (Cycle 2 / C400 mode): BOTH frozen_d50_donor_bank.json in input_2 "
                "AND donor_bank_expected_sha256 in workload_config.json are mandatory"
            )
        if bm25_donor_bank_path is None or not bm25_donor_bank_expected_sha256:
            raise FileNotFoundError(
                "build_donor_bank is False (Cycle 2 / C400 mode): BOTH frozen_d50_bm25_donor_bank.json in input_2 "
                "AND bm25_donor_bank_expected_sha256 in workload_config.json are mandatory"
            )

    code_digest_info = compute_full_dir_digest(CODE_DIR)
    input_1_digest_info = compute_full_dir_digest(input_1)
    input_2_digest_info = compute_full_dir_digest(input_2)
    req_lock_path = CODE_DIR.parent / "requirements.lock"
    req_lock_sha256 = sha256_bytes(req_lock_path.read_bytes()) if req_lock_path.exists() else None

    # P1-E1: Bind cache key to ALL code files, ALL input_1 + input_2 files (incl. protocol Markdown,
    # manifest, config, donor banks, seed cache), dependency lock, and signed EF v2 bundle/run binding!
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
        "n_plan": n_plan,
        "build_donor_bank": build_donor_bank,
    }
    run_key = hashlib.sha256(canonical_json(full_input_digests).encode("utf-8")).hexdigest()[:32]

    # Shared cache scoped by FULL input + code + bundle + lock + protocol + manifest + seed + config digest!
    shared_cache_root = Path(os.environ.get("WING2_SHARED_CACHE_DIR", str(CODE_DIR.parent / ".run_cache")))
    report, is_cache_replay = _load_or_run_shared_report(
        corpus_path=corpus_path,
        model_manifest_path=model_manifest_path,
        donor_bank_path=donor_bank_path,
        donor_bank_expected_sha256=donor_bank_expected_sha256,
        bm25_donor_bank_path=bm25_donor_bank_path,
        bm25_donor_bank_expected_sha256=bm25_donor_bank_expected_sha256,
        locked_manifest_path=locked_manifest_path,
        build_donor_bank=build_donor_bank,
        seed_llm_cache_path=seed_llm_cache if seed_llm_cache.exists() else None,
        cache_dir=shared_cache_root,
        run_key=run_key,
        full_input_digests=full_input_digests,
        run_id=str(binding["run_id"]),
        cell_key=args.cell_key,
        n_plan=n_plan,
    )

    arm_key = CELL_TO_ARM_KEY[args.cell_key]
    primary_g1b = report["stage4_gate1b_primary"]
    arm_metrics = primary_g1b["arms"][arm_key]
    primary_ppm = int(arm_metrics["rate_ppm"])
    m_admitted = int(primary_g1b["m_admitted"])

    # Emit run-owned scientific report file bound into EF v2 scientific_result.artifacts!
    run_report_payload = {
        **report,
        "cell_execution_provenance": {
            "run_id": binding["run_id"],
            "run_cell_id": binding["run_cell_id"],
            "cell_key": args.cell_key,
            "arm_key": arm_key,
            "cache_key": run_key,
            "cache_replay": is_cache_replay,
            "producing_run_id": report["entrypoint_cache_provenance"]["producing_run_id"],
            "producing_cell_key": report["entrypoint_cache_provenance"]["producing_cell_key"],
        },
    }
    report_path = output_dir / "wing2_scientific_report.json"
    report_bytes = (json.dumps(run_report_payload, indent=2, sort_keys=True, ensure_ascii=False) + "\n").encode("utf-8")
    atomic_write_bytes(report_path, report_bytes)
    report_sha256 = sha256_bytes(report_bytes)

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
        "artifacts": [
            {
                "artifact_key": "wing2_scientific_report",
                "artifact_kind": "wing2_scientific_report_json",
                "content_hash": report_sha256,
                "byte_size": len(report_bytes),
                "media_type": "application/json",
            }
        ],
    }

    deploy_ci = primary_g1b["primary_delta_deploy_arm1_minus_arm3"]
    strict_ci = primary_g1b["strict_zero_leakage_delta_deploy_arm1_minus_arm3"]
    mech_ci = primary_g1b["secondary_delta_mech_arm1_minus_arm2"]
    stage2 = report["stage2_gate1a"]
    if stage2.get("excluded_from_gate1a") is True:
        g1a_decidable_d = stage2.get("n_decidable", 0)
        g1a_verdict_str = "excluded_from_gate1a_gate1b_only_cohort"
    else:
        g1a_v = stage2["table_4_8_verdict"]
        g1a_decidable_d = g1a_v["decidable_D"]
        g1a_verdict_str = g1a_v["verdict"]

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
                "cache_key": run_key,
                "cache_replay": is_cache_replay,
                "producing_run_id": report["entrypoint_cache_provenance"]["producing_run_id"],
                "exact_topk_hit_ppm": primary_ppm,
                "exact_topk_hit_rate": arm_metrics["rate"],
                "exact_topk_wilson_95": arm_metrics["wilson_95"],
                "strict_certified_prefix_rate": arm_metrics["strict_certified_prefix_rate"],
                "full_list_L_zero_leakage_rate": arm_metrics["full_list_L_zero_leakage_rate"],
                "non_empty_clean_delivery_rate": arm_metrics["non_empty_clean_delivery_rate"],
                "zero_out_of_set_emission_rate": arm_metrics["zero_out_of_set_emission_rate"],
                "top1_hit_rate": arm_metrics["top1_rate"],
                "mean_reads": arm_metrics["mean_reads"],
                "mean_tokens": arm_metrics["mean_tokens"],
                "m_admitted": m_admitted,
                "gate1a_decidable_D": g1a_decidable_d,
                "gate1a_verdict": g1a_verdict_str,
                "gate1b_deploy_delta_hat": deploy_ci["paired_ci"]["delta_hat"],
                "gate1b_deploy_exact_ci_95": deploy_ci["paired_ci"]["ci_95"],
                "gate1b_deploy_precision_E_satisfied": deploy_ci["precision_E_satisfied"],
                "gate1b_deploy_verdict": deploy_ci["verdict"],
                "gate1b_strict_zero_leak_delta_hat": strict_ci["paired_ci"]["delta_hat"],
                "gate1b_strict_zero_leak_ci_95": strict_ci["paired_ci"]["ci_95"],
                "gate1b_mech_delta_hat": mech_ci["paired_ci"]["delta_hat"],
                "gate1b_mech_exact_ci_95": mech_ci["paired_ci"]["ci_95"],
                "scientific_report_file": report_path.name,
                "scientific_report_sha256": report_sha256,
            },
        },
    }

    atomic_write_bytes(output_dir / "result.json", canonical_json(envelope).encode("utf-8"))


if __name__ == "__main__":
    main()
