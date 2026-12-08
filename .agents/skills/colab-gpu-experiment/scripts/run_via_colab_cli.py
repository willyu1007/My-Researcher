#!/usr/bin/env python3
"""
End-to-end automated Google Colab GPU experiment orchestrator using official `colab` CLI.

Workflow:
  1. Pre-flight check local manifest, .tar.gz bundle, and experiment script (zero CU spent on bad paths).
  2. Provision named GPU session (`colab new -s <name> --gpu <GPU>`), with optional fallback GPU.
  3. Upload single-file .tar.gz bundle + experiment script to /content/.
  4. Install lightweight deps (`colab install` -> uv pip install --system).
  5. Execute remote verification + extract + script (`colab exec --timeout 0`), streaming stdout live.
  6. Download returned result JSON(s) + log back to local staging dir.
  7. ALWAYS release VM in `finally:` (`colab stop -s <name>`) and print `colab usage` to prove 0 idle burn.
  8. Run local `verify_return_bundle.py` fail-closed integrity verification.
"""

from __future__ import annotations

import argparse
import json
import shlex
import subprocess
import sys
import tempfile
import time
from pathlib import Path


def run_cmd(cmd: list[str], *, check: bool = True, stream: bool = True) -> subprocess.CompletedProcess[str]:
    print(f"$ {' '.join(shlex.quote(c) for c in cmd)}", flush=True)
    if stream:
        proc = subprocess.run(cmd, text=True)
        if check and proc.returncode != 0:
            raise subprocess.CalledProcessError(proc.returncode, cmd)
        return proc
    return subprocess.run(cmd, text=True, capture_output=True, check=check)


def main() -> None:
    parser = argparse.ArgumentParser(description="Run a sealed GPU experiment end-to-end via official `colab` CLI.")
    parser.add_argument("--session", required=True, help="Explicit Colab session name (e.g. paper1-sprint)")
    parser.add_argument("--gpu", default="A100", choices=["T4", "L4", "G4", "A100", "H100"])
    parser.add_argument("--fallback-gpu", default="L4", help="Fallback GPU if primary fails to allocate (or 'none')")
    parser.add_argument("--high-mem", action="store_true", help="Request high-RAM machine shape")
    parser.add_argument("--bundle-manifest", required=True, help="Local <slug>_bundle_manifest.json")
    parser.add_argument("--script", required=True, help="Local standalone experiment .py script")
    parser.add_argument("--pip-packages", default="transformers accelerate scikit-learn scipy")
    parser.add_argument("--extra-args", default="", help="Extra CLI args passed to remote experiment script")
    parser.add_argument("--result-filename", required=True, help="Expected output JSON filename in remote out dir")
    parser.add_argument("--local-out-dir", required=True, help="Local directory to save downloaded result JSON + log")
    parser.add_argument("--require-key", action="append", default=[], help="Required top-level JSON key for verification")
    args = parser.parse_args()

    manifest_path = Path(args.bundle_manifest).expanduser().resolve()
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    bundle_path = manifest_path.parent / manifest["bundle_filename"]
    script_path = Path(args.script).expanduser().resolve()
    local_out_dir = Path(args.local_out_dir).expanduser().resolve()
    local_out_dir.mkdir(parents=True, exist_ok=True)

    for req in (manifest_path, bundle_path, script_path):
        if not req.is_file():
            raise SystemExit(f"[PRE-FLIGHT FAIL] Missing required local file: {req}")

    bundle_name = manifest["bundle_name"]
    bundle_sha = manifest["bundle_sha256"]
    bundle_filename = manifest["bundle_filename"]
    script_filename = script_path.name
    session = args.session

    print("=== Pre-Flight Usage Check ===", flush=True)
    run_cmd(["colab", "usage"], check=True)

    # Provision session with fallback
    allocated = False
    gpus_to_try = [args.gpu]
    if args.fallback_gpu and args.fallback_gpu.lower() != "none" and args.fallback_gpu != args.gpu:
        gpus_to_try.append(args.fallback_gpu)

    t0 = time.time()
    for gpu in gpus_to_try:
        cmd = ["colab", "new", "-s", session, "--gpu", gpu]
        if args.high_mem and gpu not in ("L4",):
            cmd.append("--high-mem")
        try:
            run_cmd(cmd, check=True)
            allocated = True
            print(f"[OK] Provisioned Colab session '{session}' with GPU={gpu}", flush=True)
            break
        except subprocess.CalledProcessError:
            print(f"[WARN] Failed to allocate GPU={gpu}; trying fallback if configured...", flush=True)

    if not allocated:
        raise SystemExit(f"[FAIL] Could not provision any GPU from {gpus_to_try}")

    remote_bundle = f"/content/{bundle_filename}"
    remote_script = f"/content/{script_filename}"
    remote_work = f"/content/work/{bundle_name}"
    remote_result = f"{remote_work}/out/{args.result_filename}"
    remote_log = f"{remote_work}/out/remote_run.log"
    local_result = local_out_dir / args.result_filename
    local_log = local_out_dir / f"{session}_remote_run.log"

    exec_ok = False
    try:
        print("=== Uploading Frozen Bundle & Script ===", flush=True)
        run_cmd(["colab", "upload", "-s", session, str(bundle_path), remote_bundle], check=True)
        run_cmd(["colab", "upload", "-s", session, str(script_path), remote_script], check=True)

        pkgs = shlex.split(args.pip_packages)
        if pkgs:
            print("=== Installing Dependencies on Remote VM ===", flush=True)
            run_cmd(["colab", "install", "-s", session, *pkgs], check=True)

        # Build remote bootstrapper executed via `colab exec --timeout 0 -f`
        extra_list = shlex.split(args.extra_args) if args.extra_args.strip() else []
        bootstrap_code = f"""
import hashlib, os, subprocess, sys, tarfile
from pathlib import Path

bundle = Path({remote_bundle!r})
script = Path({remote_script!r})
work = Path({remote_work!r})
bdir = work / "bundle"
odir = work / "out"
cdir = work / "ckpt"
for d in (bdir, odir, cdir):
    d.mkdir(parents=True, exist_ok=True)

h = hashlib.sha256()
with bundle.open("rb") as f:
    for chunk in iter(lambda: f.read(1 << 20), b""):
        h.update(chunk)
actual_sha = h.hexdigest()
expected_sha = {bundle_sha!r}
assert actual_sha == expected_sha, f"SHA-256 mismatch: expected={{expected_sha}}, actual={{actual_sha}}"
print(f"[REMOTE OK] Verified bundle SHA-256: {{actual_sha}}", flush=True)

with tarfile.open(bundle, "r:gz") as tf:
    tf.extractall(bdir, filter="data")
print("[REMOTE OK] Extracted:", sorted(p.name for p in bdir.rglob("*") if p.is_file()), flush=True)

env = os.environ.copy()
env.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")
cmd = [
    sys.executable, "-u", str(script),
    "--bundle-dir", str(bdir),
    "--bundle-sha256", expected_sha,
    "--out-dir", str(odir),
    "--checkpoint-dir", str(cdir),
    *{extra_list!r},
]
print("[REMOTE RUN]", " ".join(cmd), flush=True)
log_path = odir / "remote_run.log"
with log_path.open("w", encoding="utf-8") as lf:
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1, env=env)
    assert proc.stdout is not None
    for line in proc.stdout:
        print(line, end="", flush=True)
        lf.write(line)
    rc = proc.wait()
if rc != 0:
    sys.exit(rc)
print("[REMOTE DONE] Exit code 0", flush=True)
"""
        with tempfile.NamedTemporaryFile("w", suffix=".py", delete=False, encoding="utf-8") as tf:
            tf.write(bootstrap_code)
            bootstrap_file = Path(tf.name)

        try:
            print("=== Executing Experiment on Remote GPU (streaming live) ===", flush=True)
            run_cmd(["colab", "exec", "-s", session, "--timeout", "0", "-f", str(bootstrap_file)], check=True)
            exec_ok = True
        finally:
            bootstrap_file.unlink(missing_ok=True)

        print("=== Downloading Sealed Result & Log ===", flush=True)
        run_cmd(["colab", "download", "-s", session, remote_result, str(local_result)], check=True)
        run_cmd(["colab", "download", "-s", session, remote_log, str(local_log)], check=False)

    finally:
        print(f"=== Stopping Colab Session '{session}' (Prevent Idle CU Burn) ===", flush=True)
        run_cmd(["colab", "stop", "-s", session], check=False)
        print("=== Post-Run Usage Check ===", flush=True)
        run_cmd(["colab", "usage"], check=False)
        print(f"Total wall time (provision -> teardown): {time.time() - t0:.1f}s", flush=True)

    if not exec_ok:
        raise SystemExit(1)

    # Local fail-closed verification
    verify_script = Path(__file__).resolve().parent / "verify_return_bundle.py"
    v_cmd = [
        sys.executable,
        str(verify_script),
        "--manifest",
        str(manifest_path),
        "--result",
        str(local_result),
    ]
    for rk in args.require_key:
        v_cmd.extend(["--require-key", rk])
    print("=== Running Local SHA-256 & Schema Verification ===", flush=True)
    run_cmd(v_cmd, check=True)


if __name__ == "__main__":
    main()
