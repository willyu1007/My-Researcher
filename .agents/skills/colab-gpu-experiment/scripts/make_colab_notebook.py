#!/usr/bin/env python3
"""Generate a self-contained, zero-edit 'Run All' Google Colab notebook (.ipynb)."""

from __future__ import annotations

import argparse
import base64
import json
from pathlib import Path


def md_cell(source: str) -> dict[str, object]:
    return {
        "cell_type": "markdown",
        "metadata": {},
        "source": [line + "\n" for line in source.rstrip("\n").splitlines()],
    }


def code_cell(source: str) -> dict[str, object]:
    return {
        "cell_type": "code",
        "execution_count": None,
        "metadata": {},
        "outputs": [],
        "source": [line + "\n" for line in source.rstrip("\n").splitlines()],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate a Run-All Google Colab .ipynb for a sealed experiment.")
    parser.add_argument("--title", required=True)
    parser.add_argument("--drive-subdir", required=True, help="Relative path under MyDrive, e.g. MyResearcher-Colab/paper1_sprint")
    parser.add_argument("--bundle-manifest", required=True, help="Path to <slug>_bundle_manifest.json")
    parser.add_argument("--script", required=True, help="Path to standalone Python experiment script to inline")
    parser.add_argument("--pip-packages", default="transformers accelerate scikit-learn scipy rank-bm25")
    parser.add_argument("--extra-args", default="", help="Extra CLI args passed to the experiment script")
    parser.add_argument("--recommended-gpu", default="L4 or A100")
    parser.add_argument("--out-ipynb", required=True)
    args = parser.parse_args()

    manifest = json.loads(Path(args.bundle_manifest).read_text(encoding="utf-8"))
    script_path = Path(args.script).resolve()
    script_bytes = script_path.read_bytes()
    script_b64 = base64.b64encode(script_bytes).decode("ascii")
    script_name = script_path.name

    bundle_name = manifest["bundle_name"]
    bundle_filename = manifest["bundle_filename"]
    bundle_sha = manifest["bundle_sha256"]
    bundle_mb = manifest["bundle_size_bytes"] / (1024 * 1024)

    cells = [
        md_cell(f"""# {args.title}

- **Recommended Runtime**: `Runtime -> Change runtime type -> GPU ({args.recommended_gpu})`
- **Frozen Input Bundle**: `{bundle_filename}` (`{bundle_mb:.2f} MB`, SHA-256 `{bundle_sha[:16]}...`)
- **How to run**:
  1. Either put `{bundle_filename}` in `Google Drive/{args.drive_subdir}/` (recommended for persistent checkpoints & background execution), **OR** leave `USE_DRIVE = False` to upload `{bundle_filename}` directly in your browser.
  2. Click **`Runtime -> Run all`**.
  3. By default `AUTO_DISCONNECT = True` syncs outputs back to Drive and calls `runtime.unassign()` so zero Compute Units are wasted idle.
"""),
        code_cell(f"""#@title 1. Configuration & Hardware Check
USE_DRIVE = True          #@param {{type:"boolean"}}
AUTO_DISCONNECT = True    #@param {{type:"boolean"}}
DRIVE_SUBDIR = "{args.drive_subdir}" #@param {{type:"string"}}

BUNDLE_FILENAME = "{bundle_filename}"
EXPECTED_BUNDLE_SHA256 = "{bundle_sha}"
SCRIPT_NAME = "{script_name}"
EXTRA_ARGS = "{args.extra_args}"

import os, subprocess, psutil
print("=== GPU Status ===")
subprocess.run(["nvidia-smi"], check=False)
ram_gb = psutil.virtual_memory().total / (1024**3)
print(f"System RAM: {{ram_gb:.1f}} GB")
"""),
        code_cell(f"""#@title 2. Install Lightweight Pinned Dependencies (Colab already ships PyTorch+CUDA)
!pip -q install -U {args.pip_packages}
import torch, transformers
print("PyTorch:", torch.__version__, "CUDA available:", torch.cuda.is_available(),
      "Device:", torch.cuda.get_device_name(0) if torch.cuda.is_available() else "CPU")
print("Transformers:", transformers.__version__)
"""),
        code_cell(f"""#@title 3. Stage Frozen Input Bundle (Fail-Closed SHA-256 Check) & Materialize Script
import base64, hashlib, shutil, tarfile
from pathlib import Path

WORK_DIR = Path("/content/work/{bundle_name}")
BUNDLE_DIR = WORK_DIR / "bundle"
OUT_DIR = WORK_DIR / "out"
WORK_DIR.mkdir(parents=True, exist_ok=True)
BUNDLE_DIR.mkdir(parents=True, exist_ok=True)
OUT_DIR.mkdir(parents=True, exist_ok=True)

DRIVE_ROOT = None
if USE_DRIVE:
    from google.colab import drive
    drive.mount("/content/drive")
    DRIVE_ROOT = Path("/content/drive/MyDrive") / DRIVE_SUBDIR
    DRIVE_ROOT.mkdir(parents=True, exist_ok=True)
    src_bundle = DRIVE_ROOT / BUNDLE_FILENAME
    if not src_bundle.exists():
        print(f"Bundle not found at {{src_bundle}}. Prompting direct upload -> saving to Drive...")
        from google.colab import files
        uploaded = files.upload()
        assert BUNDLE_FILENAME in uploaded, f"Expected {{BUNDLE_FILENAME}}, got {{list(uploaded.keys())}}"
        src_bundle.write_bytes(uploaded[BUNDLE_FILENAME])
    local_bundle = WORK_DIR / BUNDLE_FILENAME
    shutil.copy2(src_bundle, local_bundle)
    CKPT_DIR = DRIVE_ROOT / "checkpoints"
    CKPT_DIR.mkdir(parents=True, exist_ok=True)
else:
    from google.colab import files
    uploaded = files.upload()
    assert BUNDLE_FILENAME in uploaded, f"Expected {{BUNDLE_FILENAME}}, got {{list(uploaded.keys())}}"
    local_bundle = WORK_DIR / BUNDLE_FILENAME
    local_bundle.write_bytes(uploaded[BUNDLE_FILENAME])
    CKPT_DIR = WORK_DIR / "checkpoints"
    CKPT_DIR.mkdir(parents=True, exist_ok=True)

# Fail-closed SHA-256 integrity verification
h = hashlib.sha256()
with local_bundle.open("rb") as f:
    for chunk in iter(lambda: f.read(1 << 20), b""):
        h.update(chunk)
actual_sha = h.hexdigest()
assert actual_sha == EXPECTED_BUNDLE_SHA256, (
    f"SHA-256 mismatch! expected={{EXPECTED_BUNDLE_SHA256}}, actual={{actual_sha}}"
)
print(f"[OK] Verified bundle SHA-256: {{actual_sha}}")

# Extract into fast local SSD /content/work
with tarfile.open(local_bundle, "r:gz") as tf:
    tf.extractall(BUNDLE_DIR, filter="data")
print("[OK] Extracted files:", sorted(p.name for p in BUNDLE_DIR.rglob("*") if p.is_file()))

# Materialize exact inlined experiment script (no external sync drift)
SCRIPT_B64 = "{script_b64}"
script_file = WORK_DIR / SCRIPT_NAME
script_file.write_bytes(base64.b64decode(SCRIPT_B64))
print(f"[OK] Materialized script: {{script_file}} ({{script_file.stat().st_size}} bytes)")
"""),
        code_cell("""#@title 4. Run Experiment (Resumable + Always Sync Outputs + Auto-Release GPU)
import shlex, shutil, subprocess, sys, time
from pathlib import Path

log_file = OUT_DIR / "colab_run.log"
cmd = [
    sys.executable, str(WORK_DIR / SCRIPT_NAME),
    "--bundle-dir", str(BUNDLE_DIR),
    "--bundle-sha256", EXPECTED_BUNDLE_SHA256,
    "--out-dir", str(OUT_DIR),
    "--checkpoint-dir", str(CKPT_DIR),
]
if EXTRA_ARGS.strip():
    cmd.extend(shlex.split(EXTRA_ARGS))

print("Running:", " ".join(cmd))
t0 = time.time()
rc = -1
try:
    with log_file.open("w", encoding="utf-8") as lf:
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
        assert proc.stdout is not None
        for line in proc.stdout:
            print(line, end="")
            lf.write(line)
        rc = proc.wait()
    print(f"\\nFinished with exit code {rc} in {time.time()-t0:.1f}s")
finally:
    # Always sync outputs & logs to persistent Drive before releasing runtime
    if USE_DRIVE and DRIVE_ROOT is not None:
        drive_out = DRIVE_ROOT / "results"
        drive_out.mkdir(parents=True, exist_ok=True)
        for p in OUT_DIR.iterdir():
            if p.is_file():
                shutil.copy2(p, drive_out / p.name)
        print(f"[OK] Synced outputs to Google Drive: {drive_out}")
    else:
        from google.colab import files
        for p in sorted(OUT_DIR.glob("*.json")):
            files.download(str(p))

    if rc == 0 and AUTO_DISCONNECT:
        print("[OK] Experiment succeeded. Disconnecting Colab runtime to conserve Compute Units...")
        time.sleep(3)
        try:
            from google.colab import runtime
            runtime.unassign()
        except Exception as e:
            print("runtime.unassign() skipped:", e)
    elif rc != 0:
        raise RuntimeError(f"Experiment exited with non-zero code {rc} — keeping session open for inspection.")
"""),
    ]

    nb = {
        "nbformat": 4,
        "nbformat_minor": 5,
        "metadata": {
            "colab": {
                "provenance": [],
                "gpuType": "A100" if "A100" in args.recommended_gpu else "T4",
            },
            "kernelspec": {
                "name": "python3",
                "display_name": "Python 3",
            },
            "accelerator": "GPU",
        },
        "cells": cells,
    }

    out_path = Path(args.out_ipynb).expanduser().resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(nb, indent=2) + "\n", encoding="utf-8")
    print(f"Generated Colab notebook -> {out_path} ({out_path.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
