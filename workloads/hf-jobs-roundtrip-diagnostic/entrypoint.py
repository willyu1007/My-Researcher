#!/usr/bin/env python3
"""Fixed-byte HF workflow diagnostic; never emits a scientific result."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import time

CELLS = ("upload-roundtrip", "cancel-wait")
FIXTURE = b"EF workflow diagnostic fixture v1\n"
PARSER_VERSION = "hf_roundtrip_diagnostic_envelope@v1"
PARSER_HASH = "sha256:" + hashlib.sha256(
    b"ExperimentFoundationProviderResultEnvelope@v1:hf-jobs-roundtrip-diagnostic@v1"
).hexdigest()


def validate_binding(binding, cell):
    constants = {"result_envelope_schema": "ExperimentFoundationProviderResultEnvelope@v1",
                 "parser_profile_version": PARSER_VERSION, "parser_profile_hash": PARSER_HASH,
                 "cell_key": cell}
    ids = ("execution_bundle_revision_id", "run_id", "run_cell_id", "training_task_spec_id")
    hashes = ("execution_bundle_revision_hash", "run_manifest_hash", "training_task_spec_hash")
    if not isinstance(binding, dict) or set(binding) != set(constants) | set(ids) | set(hashes):
        raise ValueError("diagnostic source binding fields mismatch")
    if any(binding[key] != value for key, value in constants.items()):
        raise ValueError("diagnostic source binding identity mismatch")
    if any(not isinstance(binding[key], str) or not binding[key].strip() for key in ids):
        raise ValueError("diagnostic source binding id missing")
    if any(not isinstance(binding[key], str) or not re.fullmatch(r"sha256:[a-f0-9]{64}", binding[key]) for key in hashes):
        raise ValueError("diagnostic source binding hash invalid")
    return dict(binding)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--cell-key", required=True, choices=CELLS)
    args = parser.parse_args()
    binding = validate_binding(json.loads(os.environ["EXPERIMENT_FOUNDATION_SOURCE_BINDING_JSON"]), args.cell_key)
    code = Path(os.environ["EXPERIMENT_FOUNDATION_CODE_DIR"]) / "fixtures/fixture.txt"
    data = Path(os.environ["EXPERIMENT_FOUNDATION_INPUT_1_DIR"]) / "fixture.txt"
    for path in (code, data):
        with path.open("rb") as source:
            if source.read(len(FIXTURE) + 1) != FIXTURE:
                raise ValueError("diagnostic fixture bytes mismatch")
    if args.cell_key == "cancel-wait":
        print("diagnostic_cancel_ready", flush=True)
        time.sleep(1200)
        raise RuntimeError("diagnostic cancellation was not observed within its bound")
    envelope = {**binding, "outputs": {"diagnostic": {
        "schema_version": "HfRoundtripDiagnostic@v1", "fixture_bytes": len(FIXTURE),
        "fixture_sha256": hashlib.sha256(FIXTURE).hexdigest(), "code_input_equal": True,
        "scope": "engineering_only_no_scientific_result",
    }}}
    output = Path(os.environ["EXPERIMENT_FOUNDATION_OUTPUT_DIR"])
    output.mkdir(parents=True, exist_ok=True)
    (output / "result.json").write_text(json.dumps(envelope, sort_keys=True, separators=(",", ":"), allow_nan=False), encoding="utf-8")


if __name__ == "__main__":
    main()
