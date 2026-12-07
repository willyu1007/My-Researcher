# Colab GPU Selection, CU Budget, and Memory Reference

## 1. GPU Tier Selection Matrix (Google AI Ultra / Pro)

| Workload Profile | Recommended Colab Tier | Typical Settings | Why |
|---|---|---|---|
| Bi-encoder corpus encoding (`<= 20k` abstracts) + small cross-encoder (`<= 20k` pairs) | **T4 (16 GB)** or **L4 (24 GB)** | `fp16` / `bf16`, `batch_size=128–256` | Lowest CU burn; finishes in 2–6 minutes. |
| Large Cross-Encoder (`50k–200k` pairs, e.g. `bge-reranker-large` on CLEF TAR) | **L4 (24 GB)** or **A100 (40 GB)** | `bf16` (A100/L4) or `fp16` (T4), `batch_size=256–512`, `max_length=384–512`, length-sorted batching | Length-sorted dynamic padding cuts compute by ~2× vs fixed padding. |
| 100k-scale corpus encoding + fixed 7B–14B LLM batch inference (`vLLM`) | **A100 (40 GB / 80 GB) + High-RAM** | `vLLM` BF16 (7B/14B) or AWQ (32B), chunked `float16` `memmap` for 100k vectors | Avoids CPU RAM OOM; sustains high token throughput with 24h background execution. |

## 2. Compute Unit (CU) Conservation Rules

- **Idle sessions burn CUs continuously.** Always keep `AUTO_DISCONNECT = True` in the generated notebook so `google.colab.runtime.unassign()` fires inside `finally:` right after flushing results to Drive.
- **Keep HuggingFace model cache on fast `/content/hf_cache`** for short single runs (downloading a 1–2 GB checkpoint over Google's backbone takes ~10–20 seconds and avoids Drive I/O stalls). Only mirror cache to Drive for multi-session >15 GB LLM weights.
- **Sort texts by token length before batching** for both bi-encoders and cross-encoders, then unsort back to canonical indices. This eliminates padding waste and cuts GPU wall time by 35–55% with zero numerical drift (within fp16/bf16 tolerance).

## 3. Memory Ceilings & Anti-OOM Patterns

- Never hold >50k embeddings in Python `list[list[float]]`; allocate `np.empty((N, D), dtype=np.float32)` (or `np.memmap` for `N >= 100k`) upfront.
- Wrap every PyTorch forward pass in `torch.inference_mode()` + `torch.amp.autocast(device_type="cuda", dtype=...)` and call `del model; gc.collect(); torch.cuda.empty_cache()` between sequential models (e.g., between `MedCPT` and `bge-reranker-large`).
- Catch `torch.cuda.OutOfMemoryError` inside the scoring loop to halve `batch_size` gracefully rather than crashing mid-run.

## 4. Hardware-Separated Reporting Discipline

- Never place Colab GPU wall-clock latencies into a table reporting local CPU latencies.
- Record GPU inference wall time strictly as **reproduction runtime / hardware provenance**, keeping retrieval latency benchmarks measured on one declared host configuration.
