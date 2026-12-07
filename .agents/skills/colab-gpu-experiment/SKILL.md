---
name: colab-gpu-experiment
description: >-
  Offload heavy GPU or High-RAM research workloads (dense/biomedical encoding, cross-encoder
  reranking, 100k-scale vector indexing, fixed-LLM batch inference) to Google Colab while
  preserving local single-source-of-truth governance, SHA-256 input/output sealing, resumable
  checkpointing, and zero Compute Unit (CU) idle waste. Use when local Mac memory or CPU speed
  bottlenecks an experiment and the user wants to execute compute on Google Colab (including
  AI Ultra A100/L4/High-RAM runtimes).
---

# Colab GPU Experiment Skill

Use Google Colab strictly as a **stateless, hash-verified compute node**. The local repository remains the sole authority for frozen datasets, statistical verification, figures, LaTeX manuscripts, governance lint, and Git commits.

## Non-Negotiable Invariants

1. **Zero bug-hunting on paid GPU**: Write standalone CLI Python scripts locally and pass a `--smoke-test` locally before generating the Colab notebook.
2. **Single-file frozen bundle + SHA-256**: Never read hundreds of loose files directly from mounted Google Drive. Pack frozen inputs into one `.tar.gz` + `bundle_manifest.json` via [pack_bundle.py](./scripts/pack_bundle.py); on Colab, copy the archive to fast local SSD (`/content/work/`) and verify its SHA-256 fail-closed before compute.
3. **Resumable checkpointing (`--resume`)**: Long jobs must flush per-topic / per-chunk checkpoints (`.jsonl` or `.npz`) to persistent Drive storage so session resets waste zero work.
4. **Zero idle CU burn**: Right-size the GPU tier (see [cu_budget_and_hardware.md](./references/cu_budget_and_hardware.md)), wrap execution in `try ... finally` to always sync outputs/logs back to Drive, and call `google.colab.runtime.unassign()` on exit when `AUTO_DISCONNECT = True`.
5. **Hardware provenance & separation**: Every returned result JSON must embed `input_bundle_sha256`, `hardware_provenance` (`gpu_name`, `vram_gb`, `system_ram_gb`, `cuda_version`, `torch_version`, `transformers_version`), `model_revisions` (exact HuggingFace repo + resolved commit/revision), and `seed`. Never mix Colab GPU timings with local CPU latency tables.
6. **Double-blind & secret hygiene**: Scripts and notebooks committed to the repo must contain zero `/Users/...` absolute paths, zero API keys, and zero personal identifiers.

## Standard 5-Step Workflow

### Step 1 — Write & Locally Smoke-Test the Standalone Experiment Script
Place the experiment script inside its workload directory (e.g., `workloads/<task>/colab/run_<exp>.py`). It must accept:
- `--bundle-dir <dir>` (extracted frozen inputs)
- `--out-dir <dir>` (where final JSON and incremental checkpoints live)
- `--checkpoint-dir <dir>` (optional persistent Drive dir for `--resume`)
- `--smoke-test` (fast deterministic CPU self-test exercising scoring, calibration, metrics, `--resume`, and output schema without downloading multi-GB weights)

Run locally:
```bash
python3 workloads/<task>/colab/run_<exp>.py --bundle-dir <tmp_extracted> --out-dir <tmp_out> --smoke-test
```

### Step 2 — Pack the Frozen Single-File Input Bundle
Run [pack_bundle.py](./scripts/pack_bundle.py) to create `<out>/<slug>_bundle.tar.gz` and `<out>/<slug>_bundle_manifest.json` (kept out of Git if inputs are non-redistributable corpus caches):
```bash
python3 .agents/skills/colab-gpu-experiment/scripts/pack_bundle.py \
  --name <slug> \
  --out-dir <local_staging_dir> \
  --file <rel_name>=<local_abs_path> [...]
```

### Step 3 — Generate the One-Click `Run All` Colab Notebook
Run [make_colab_notebook.py](./scripts/make_colab_notebook.py) to emit a ready-to-upload `.ipynb` embedding:
- exact `EXPECTED_BUNDLE_SHA256`,
- GPU/RAM check + pip install cell (pinned compatible deps),
- Drive mount with automatic direct-upload fallback for small bundles (`< 25 MB`),
- fail-closed SHA-256 verification + copy to `/content/work/`,
- resumable script execution (`--resume`),
- `try ... finally` result sync to Drive (plus browser download fallback) and `runtime.unassign()`.

```bash
python3 .agents/skills/colab-gpu-experiment/scripts/make_colab_notebook.py \
  --title "<Experiment Title>" \
  --drive-subdir "MyResearcher-Colab/<slug>" \
  --bundle-manifest <local_staging_dir>/<slug>_bundle_manifest.json \
  --script <path/to/run_<exp>.py> \
  --pip-packages "torch transformers sentence-transformers scikit-learn scipy rank-bm25" \
  --recommended-gpu "L4 or A100" \
  --out-ipynb <local_staging_dir>/<slug>_colab.ipynb
```

### Step 4 — User Executes on Colab (Zero Editing Required)
Hand the user:
1. the single `.tar.gz` bundle (and script, if not inlined in the notebook — `make_colab_notebook.py` inlines the script cleanly into the notebook so the user only uploads **2 files**: `.ipynb` + `.tar.gz`!),
2. the recommended GPU tier (`T4`, `L4`, or `A100`),
3. expected runtime & approximate CU cost, and
4. the exact returned result filename (`<slug>_result.json`) to place back locally.

### Step 5 — Verify & Seal Returned Results Locally
Before citing any number in a paper or report, run [verify_return_bundle.py](./scripts/verify_return_bundle.py):
```bash
python3 .agents/skills/colab-gpu-experiment/scripts/verify_return_bundle.py \
  --manifest <local_staging_dir>/<slug>_bundle_manifest.json \
  --result <local_returned_result.json>
```
Confirm:
- `input_bundle_sha256` matches the frozen local manifest identically,
- `hardware_provenance` and `model_revisions` are non-empty,
- `0` `NaN`/`Inf` values anywhere in the JSON tree,
- all expected benchmark keys and topic counts are present.

## Feedback Loop — Optimizing This Skill After Each Run
After every real Colab run, review friction points with the user (e.g., pip install speed, HuggingFace cache reuse on Drive, batch-size OOM margins, Drive sync latency, auto-disconnect timing) and fold improvements directly back into this `SKILL.md`, `scripts/`, or `references/cu_budget_and_hardware.md`.
