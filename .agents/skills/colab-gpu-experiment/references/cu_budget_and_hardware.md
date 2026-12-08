# Colab GPU Selection, CU Budget, and Memory Reference

## 1. GPU Tier Selection Matrix (Google AI Ultra / Pro)

| Workload Profile | Recommended Colab Tier | Typical Settings | Empirical Notes |
|---|---|---|---|
| Bi-encoder encoding (`<= 20k` abstracts) | **L4 (22 GB)** or **T4 (16 GB)** | `bf16` (L4) / `fp16` (T4), `batch_size=128`, length-sorted | `MedCPT` encodes ~7.4k abstracts in seconds on L4. |
| Large Cross-Encoder (`50k–200k` pairs, e.g. `bge-reranker-large` 560M) | **A100 (40/80 GB)**, fallback **L4 (22 GB)** | `bf16`, `max_length=384`, `batch_size=128` on L4 (`256` on A100), `PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True` | Observed on L4: `~125 pairs/s` (`~10 min` per `75k` pairs); `batch_size=256` triggers OOM auto-halving to `128` on 22 GB L4. |
| 100k-scale corpus encoding + fixed 7B–14B LLM batch inference (`vLLM`) | **A100 (40/80 GB) + `--high-mem`** | `vLLM` BF16 (7B/14B) or AWQ (32B), `float16` `memmap` | Avoids CPU RAM OOM; use Drive checkpoints for >2h jobs. |

## 2. Split-Stage Compute Rule (Observed Live Lesson)

- **Never run heavy CPU nested-LOO loops on a rented Colab GPU VM.**
  - On our Paper 1 live L4 run, GPU `MedCPT` encoding took seconds, while `sklearn` nested 23-fold inner LOO (`1,104` fits) took several minutes on Colab's Xeon vCPUs (vs ~15s on local Apple Silicon).
  - **Standard pattern**: Let Colab run **GPU forward passes only**, save compact `.npz` embeddings/logits (`2–10 MB`), download via `colab download`, call `colab stop`, and run all CPU calibration/metrics/bootstraps locally!

## 3. Compute Unit (CU) & Allocator Hygiene

- **Idle sessions burn CUs continuously.** Always verify `colab usage` prints `Active assignments: 0` and `Usage rate: 0.00/hr` after every run.
- **Empirical CU benchmark (Paper 1 Sprint on NVIDIA L4)**: `37.9 min` total wall time (`MedCPT` + `176,827` `bge-reranker-large` pairs + CPU LOO) consumed only **`1.36 CU`** (`~2.15 CU/hr` on L4).
- **Load each heavy model ONCE per session** and pass it into all scoring splits (avoid reloading 560M weights 5× across CLEF/TREC sub-tasks).
- **Record exact HuggingFace commit SHAs**: Under `transformers >= 5.x`, `model.config._commit_hash` may be `None`; resolve exact 40-char commit hashes from the cached snapshot path (`snapshots/<sha>/`) or `huggingface_hub.model_info(repo_id).sha`.
- **`gdrive` plugin rate-limit note**: Antigravity's shared Google Drive OAuth project can return transient `403 RATE_LIMIT_EXCEEDED` on `quota`/`ls`; wait a few seconds and retry, and always transfer single `.tar.gz` bundles rather than loose small files.
- **Set `PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True`** before importing `torch` to avoid CUDA caching allocator fragmentation OOMs on 22 GB L4 GPUs.
- **Avoid reinstalling `torch`/`transformers`** when Colab's base image already ships compatible versions (observed base image: Python `3.13.16`, CUDA `13.0`, PyTorch `2.14.1+cu130`, Transformers `5.24.1`); install only missing lightweight deps (e.g., `sentencepiece`) via `colab install` (`uv`).
- **A100 HTTP 503 fallback**: Always pass `--gpu A100 --fallback-gpu L4`; if A100 returns 503 on a newly entitled account, open `https://colab.research.google.com/` once in a browser to accept ToS.
- **Pass `--timeout 0`** to `colab exec` (default `30.0s` without stdout aborts silent model loading or CPU stages).

## 4. Hardware-Separated Reporting Discipline

- Never place Colab GPU wall-clock latencies into a table reporting local CPU retrieval latencies.
- Record GPU inference wall time strictly as **reproduction runtime / hardware provenance**.
