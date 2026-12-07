#!/usr/bin/env python3
"""Verify a returned Colab GPU experiment result JSON against its local input manifest."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
from pathlib import Path
from typing import Any


def find_non_finite(obj: Any, path: str = "$") -> list[str]:
    bad: list[str] = []
    if isinstance(obj, float) and (math.isnan(obj) or math.isinf(obj)):
        bad.append(f"{path}={obj}")
    elif isinstance(obj, dict):
        for k, v in obj.items():
            bad.extend(find_non_finite(v, f"{path}.{k}"))
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            bad.extend(find_non_finite(v, f"{path}[{i}]"))
    return bad


def main() -> None:
    parser = argparse.ArgumentParser(description="Validate a sealed result JSON returned from Google Colab.")
    parser.add_argument("--manifest", required=True, help="Local <slug>_bundle_manifest.json")
    parser.add_argument("--result", required=True, help="Returned result JSON file")
    parser.add_argument(
        "--require-key",
        action="append",
        default=[],
        help="Optional top-level key that must exist in result JSON",
    )
    args = parser.parse_args()

    manifest = json.loads(Path(args.manifest).read_text(encoding="utf-8"))
    result_path = Path(args.result).expanduser().resolve()
    raw = result_path.read_bytes()
    result = json.loads(raw.decode("utf-8"))

    errors: list[str] = []
    expected_sha = manifest["bundle_sha256"]
    actual_sha = result.get("input_bundle_sha256")
    if actual_sha != expected_sha:
        errors.append(f"input_bundle_sha256 mismatch: expected={expected_sha}, got={actual_sha}")

    hw = result.get("hardware_provenance")
    if not isinstance(hw, dict) or not hw.get("device"):
        errors.append("Missing or incomplete hardware_provenance.device")

    revs = result.get("model_revisions")
    if not isinstance(revs, dict) or len(revs) == 0:
        errors.append("Missing or empty model_revisions")

    bad_floats = find_non_finite(result)
    if bad_floats:
        errors.append(f"Found {len(bad_floats)} NaN/Inf values: {bad_floats[:5]}")

    for key in args.require_key:
        if key not in result:
            errors.append(f"Missing required top-level key: {key}")

    if errors:
        print("VERIFICATION FAILED:")
        for e in errors:
            print("  -", e)
        raise SystemExit(1)

    res_sha = hashlib.sha256(raw).hexdigest()
    print("[PASS] Returned Colab result verified cleanly!")
    print(f"  Result file:   {result_path.name} ({len(raw)} bytes)")
    print(f"  Result SHA256: {res_sha}")
    print(f"  Input SHA256:  {actual_sha} (EXACT MATCH)")
    print(f"  Device:        {hw.get('device')} | GPU: {hw.get('gpu_name')}")
    print(f"  Models:        {list(revs.keys())}")


if __name__ == "__main__":
    main()
