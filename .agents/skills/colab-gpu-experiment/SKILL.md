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

Use Google Colab strictly as a **stateless, hash-verified GPU compute node**. The local repository remains the sole authority for frozen datasets, CPU statistical analysis, figures, LaTeX manuscripts, governance lint, and Git commits.

## Two Execution Modes (CLI-First)

1. **Primary — Automated Headless CLI (`google-colab-cli`, `colab`)**: Zero browser clicks after one-time OAuth2 sign-in. Driven end-to-end by [run_via_colab_cli.py](./scripts/run_via_colab_cli.py).
2. **Fallback — One-Click Browser Notebook (`.ipynb`)**: Use [make_colab_notebook.py](./scripts/make_colab_notebook.py) when interactive Drive mounting or Colab's 24h Background Execution UI is needed.

### CLI Authentication (Critical Pitfall)
- Install once locally: `uv tool install google-colab-cli`.
- Authenticate once in the user's own terminal with **`colab usage`** (opens Google's official OAuth2 consent page and caches the token in macOS Keychain via `keyring`). Verify with `colab usage` and `colab sessions`.
- **Never tell the user to run `colab auth` for CLI login** — `colab auth` injects VM-side GCP credentials for BigQuery/GCS and is unrelated to CLI authentication.
- If `A100` returns HTTP `503` on first use, either open `https://colab.research.google.com/` once to accept ToS or rely on `--fallback-gpu L4`.

## Non-Negotiable Invariants

1. **Split-Stage Compute ("GPU-Only on Colab, CPU-Eval Locally")**: Colab GPUs are 20–50× faster than local CPU, while Colab Xeon vCPUs are 3–5× slower than Apple Silicon. Whenever feasible, let the Colab script run **only GPU forward passes** (saving compact `float16`/`float32` `.npz` embeddings/logits + provenance metadata) and run nested LOO, bootstrap, Shan–Wang CI, and metric sweeps **locally** in seconds. This cuts CU burn by 3–5× and enables unlimited offline re-analysis.
2. **Zero bug-hunting on paid GPU**: Write standalone CLI scripts locally and pass `--smoke-test` locally before touching Colab.
3. **Single-file frozen bundle + SHA-256**: Pack frozen inputs via [pack_bundle.py](./scripts/pack_bundle.py) into one `.tar.gz` + `bundle_manifest.json`. Extract on Colab with `tarfile.extractall(dest, filter="data")` after fail-closed SHA-256 verification.
4. **Zero idle CU burn**:
   - Always pass `--timeout 0` to `colab exec` (default `30s` kills silent loads/evals).
   - Wrap every CLI session in `try ... finally: colab stop -s <name>` and check `colab usage` afterward (`Active assignments: 0`, `Usage rate: 0.00/hr`).
   - Load each heavy model **once** per GPU session (reusing it across all scoring splits), set `PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True`, use length-sorted dynamic batching + `bf16`/`fp16` autocast + OOM batch auto-halving (see [cu_budget_and_hardware.md](./references/cu_budget_and_hardware.md)).
5. **Hardware provenance & separation**: Every returned artifact must embed `input_bundle_sha256`, `hardware_provenance` (`gpu_name`, `vram_gb`, `cuda_version`, `torch_version`, `transformers_version`), `model_revisions`, and `seed`. Never mix Colab GPU timings into local CPU latency tables.
6. **Double-blind & secret hygiene**: Committed scripts must contain zero `/Users/...` paths, zero API keys, and zero personal identifiers.

## Standard 5-Step CLI Workflow

### Step 1 — Write & Locally Smoke-Test the Experiment Script
Place scripts inside `workloads/<task>/code-v3/` (or `colab/`), accepting `--bundle-dir`, `--bundle-sha256`, `--out-dir`, `--checkpoint-dir`, and `--smoke-test`. Verify fresh + resumed `--smoke-test` locally first.

### Step 2 — Pack Frozen Single-File Input Bundle
```bash
python3 .agents/skills/colab-gpu-experiment/scripts/pack_bundle.py \
  --name <slug> \
  --out-dir <local_staging_dir> \
  --file <rel_name>=<local_abs_path> [...]
```

### Step 3 — Run End-to-End via `run_via_colab_cli.py`
```bash
python3 .agents/skills/colab-gpu-experiment/scripts/run_via_colab_cli.py \
  --session <slug> \
  --gpu A100 \
  --fallback-gpu L4 \
  --bundle-manifest <local_staging_dir>/<slug>_bundle_manifest.json \
  --script <path/to/run_<exp>.py> \
  --pip-packages "sentencepiece" \
  --result-filename <slug>_result.json \
  --local-out-dir <local_staging_dir>
```
*(Tip: Colab's base image already ships `torch`, `transformers`, `scipy`, `scikit-learn`; only install missing lightweight packages like `sentencepiece` or `vllm` via `--pip-packages` so `colab install` finishes in seconds without perturbing CUDA PyTorch.)*

### Step 4 — Verify Returned Artifact Locally
`run_via_colab_cli.py` automatically runs [verify_return_bundle.py](./scripts/verify_return_bundle.py) fail-closed (`input_bundle_sha256` match, `hardware_provenance`, `model_revisions`, zero `NaN`/`Inf`). For large `.npz` score dumps or persistent >100 MB backups (e.g., Paper 3 100k corpora), pair with the `gdrive` plugin (`gdrive mutate upload` / `gdrive readonly download`).

### Step 5 — Post-Run Skill Feedback Loop
After every real Colab run, log runtime, GPU tier, OOM/fallback events, and CU spent; fold any new friction fixes back into this skill.
