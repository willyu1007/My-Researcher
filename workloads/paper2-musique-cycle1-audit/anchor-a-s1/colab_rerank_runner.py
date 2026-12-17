#!/usr/bin/env python3
"""Standalone Google Colab L4 GPU runner for Paper 2 Anchor-A Stage 1 cross-encoder ladder.

Strictly double-blind clean: zero personal paths, zero labels/grades, zero credentials.
Runs 3 predeclared zero-shot reranker passes over the sealed label-free TREC-CT 2021 top-M pool:
  1. qwen3_rerank_4b_full:     Qwen/Qwen3-Reranker-4B (content + eligibility, official yes/no template)
  2. qwen3_rerank_4b_ablation: Qwen/Qwen3-Reranker-4B (content only, same loaded model instance)
  3. bge_reranker_v2_m3_full:  BAAI/bge-reranker-v2-m3 (content + eligibility, raw sequence-cls logit)

Numerical & memory discipline:
  - TF32 disabled; BF16 backbone (GPU) or FP32 (CPU smoke test); final yes/no linear projection
    computed strictly in float32 using ONLY the 2 lm_head rows ("no", "yes") at each sequence's
    exact final non-pad token position (right-padding avoids left-padding SDPA/RoPE drift and
    avoids allocating [B, L, V] full-vocabulary logits).
  - Automatic parity check on 4 pairs comparing batched right-padded logit_diff vs batch_size=1
    unpadded full-model logits.
  - Length-bucketed dynamic token batching with automatic OOM halving down to batch_size=1.
  - Stores exact float32 `logit_diff = logit_yes - logit_no` (avoiding sigmoid float32 saturation)
    plus `p_yes` inside a base64-embedded compressed `.npz` with SHA-256 verification.
  - Per-run atomic checkpointing inside --checkpoint-dir for safe resume.
"""
from __future__ import annotations

import argparse
import base64
import gc
import hashlib
import io
import json
import math
import os
import platform
import time
from pathlib import Path
from typing import Any

import numpy as np

QWEN_MODEL_ID = "Qwen/Qwen3-Reranker-4B"
BGE_MODEL_ID = "BAAI/bge-reranker-v2-m3"

QWEN_PREFIX = (
    "<|im_start|>system\n"
    'Judge whether the Document meets the requirements based on the Query and the Instruct provided. '
    'Note that the answer can only be "yes" or "no".'
    "<|im_end|>\n"
    "<|im_start|>user\n"
)
QWEN_SUFFIX = "<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n"


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def compose_full_text(content_text: str, elig_text: str) -> str:
    return f"{content_text}\n\n{elig_text}".strip()


def format_qwen_instruction(instruction: str, query: str, doc: str) -> str:
    return f"<Instruct>: {instruction}\n<Query>: {query}\n<Document>: {doc}"


def build_length_buckets(lengths: list[int], max_tokens_per_batch: int, max_batch_size: int) -> list[list[int]]:
    """Sort indices by descending length and pack into padded-token-bounded batches."""
    order = sorted(range(len(lengths)), key=lambda i: (-lengths[i], i))
    batches: list[list[int]] = []
    cur: list[int] = []
    cur_max = 0
    for idx in order:
        ln = max(1, lengths[idx])
        if not cur:
            cur = [idx]
            cur_max = ln
        elif len(cur) < max_batch_size and max(cur_max, ln) * (len(cur) + 1) <= max_tokens_per_batch:
            cur.append(idx)
            cur_max = max(cur_max, ln)
        else:
            batches.append(cur)
            cur = [idx]
            cur_max = ln
    if cur:
        batches.append(cur)
    return batches


def resolve_hf_commit_sha(repo_id: str, model: Any = None) -> str:
    cfg_sha = getattr(getattr(model, "config", None), "_commit_hash", None) if model is not None else None
    if isinstance(cfg_sha, str) and len(cfg_sha) == 40:
        return cfg_sha
    cache_dir = Path(os.environ.get("HF_HOME", Path.home() / ".cache" / "huggingface")) / "hub"
    snap_dir = cache_dir / ("models--" + repo_id.replace("/", "--")) / "snapshots"
    if snap_dir.is_dir():
        snaps = sorted(p.name for p in snap_dir.iterdir() if p.is_dir() and len(p.name) == 40)
        if snaps:
            return snaps[-1]
    try:
        from huggingface_hub import HfApi  # type: ignore

        info = HfApi().model_info(repo_id)
        if isinstance(info.sha, str) and len(info.sha) == 40:
            return info.sha
    except Exception:
        pass
    raise RuntimeError(f"Could not resolve 40-char HF commit SHA for {repo_id}")


def length_stats(raw_lens: list[int], max_seq_len: int) -> dict[str, Any]:
    arr = np.array(raw_lens, dtype=np.int64)
    return {
        "n_pairs": int(len(arr)),
        "max_seq_len": int(max_seq_len),
        "n_truncated": int((arr > max_seq_len).sum()),
        "min_raw_len": int(arr.min()) if len(arr) else 0,
        "median_raw_len": int(np.median(arr)) if len(arr) else 0,
        "p90_raw_len": int(np.percentile(arr, 90)) if len(arr) else 0,
        "max_raw_len": int(arr.max()) if len(arr) else 0,
        "total_raw_tokens": int(arr.sum()),
    }


def score_qwen_pass(
    model: Any,
    tokenizer: Any,
    instruction: str,
    queries: dict[str, str],
    docs: dict[str, dict[str, str]],
    pairs: list[dict[str, Any]],
    *,
    include_elig: bool,
    max_seq_len: int,
    max_tokens_per_batch: int,
    max_batch_size: int,
    device: str,
    run_label: str,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, dict[str, Any]]:
    import torch
    import torch.nn.functional as F

    t0 = time.monotonic()
    token_false_id = tokenizer.convert_tokens_to_ids("no")
    token_true_id = tokenizer.convert_tokens_to_ids("yes")
    if not isinstance(token_false_id, int) or not isinstance(token_true_id, int):
        raise RuntimeError(f"Invalid yes/no token IDs: no={token_false_id}, yes={token_true_id}")
    if tokenizer.decode([token_false_id]) != "no" or tokenizer.decode([token_true_id]) != "yes":
        raise RuntimeError(
            f"Token round-trip mismatch: no->{tokenizer.decode([token_false_id])!r}, "
            f"yes->{tokenizer.decode([token_true_id])!r}"
        )

    prefix_ids = tokenizer.encode(QWEN_PREFIX, add_special_tokens=False)
    suffix_ids = tokenizer.encode(QWEN_SUFFIX, add_special_tokens=False)
    body_budget = max_seq_len - len(prefix_ids) - len(suffix_ids)
    if body_budget <= 16:
        raise ValueError(f"max_seq_len={max_seq_len} too small for prefix+suffix ({len(prefix_ids)+len(suffix_ids)})")

    pad_id = tokenizer.pad_token_id if tokenizer.pad_token_id is not None else tokenizer.eos_token_id
    if pad_id is None:
        pad_id = 0

    encoded_seqs: list[list[int]] = []
    raw_lens: list[int] = []
    for p in pairs:
        qtxt = queries[str(p["qid"])]
        drec = docs[p["nct_id"]]
        dtxt = compose_full_text(drec["content_text"], drec["elig_text"]) if include_elig else drec["content_text"]
        body_ids = tokenizer.encode(format_qwen_instruction(instruction, qtxt, dtxt), add_special_tokens=False)
        raw_len = len(prefix_ids) + len(body_ids) + len(suffix_ids)
        raw_lens.append(raw_len)
        if len(body_ids) > body_budget:
            body_ids = body_ids[:body_budget]
        encoded_seqs.append(prefix_ids + body_ids + suffix_ids)

    eff_lens = [len(s) for s in encoded_seqs]
    lstats = length_stats(raw_lens, max_seq_len)
    print(
        f"[{run_label}] Tokenized {len(pairs)} pairs in {time.monotonic()-t0:.1f}s | "
        f"med={lstats['median_raw_len']} p90={lstats['p90_raw_len']} max={lstats['max_raw_len']} "
        f"trunc={lstats['n_truncated']}",
        flush=True,
    )

    backbone = getattr(model, "model", None) or getattr(model, "transformer", None)
    lm_head = model.get_output_embeddings()
    if lm_head is None:
        raise RuntimeError("Qwen model missing output embeddings / lm_head")
    pair_ids = torch.tensor([token_false_id, token_true_id], dtype=torch.long, device=lm_head.weight.device)
    w_two = lm_head.weight.index_select(0, pair_ids).detach().to(device=device, dtype=torch.float32)
    b_two = (
        lm_head.bias.index_select(0, pair_ids).detach().to(device=device, dtype=torch.float32)
        if getattr(lm_head, "bias", None) is not None
        else None
    )

    def _forward_batch(idxs: list[int]) -> tuple[np.ndarray, np.ndarray]:
        bsz = len(idxs)
        maxlen = max(eff_lens[i] for i in idxs)
        inp = torch.full((bsz, maxlen), pad_id, dtype=torch.long)
        mask = torch.zeros((bsz, maxlen), dtype=torch.long)
        last_pos = torch.empty((bsz,), dtype=torch.long)
        for bi, pi in enumerate(idxs):
            seq = encoded_seqs[pi]
            ln = len(seq)
            inp[bi, :ln] = torch.tensor(seq, dtype=torch.long)
            mask[bi, :ln] = 1
            last_pos[bi] = ln - 1
        inp = inp.to(device, non_blocking=True)
        mask = mask.to(device, non_blocking=True)
        last_pos = last_pos.to(device, non_blocking=True)
        with torch.inference_mode():
            if backbone is not None:
                hidden = backbone(input_ids=inp, attention_mask=mask, use_cache=False).last_hidden_state
                h_last = hidden[torch.arange(bsz, device=device), last_pos, :]
                logits2 = F.linear(h_last.to(dtype=torch.float32), w_two, b_two)
            else:
                out_l = model(input_ids=inp, attention_mask=mask, use_cache=False).logits
                l_last = out_l[torch.arange(bsz, device=device), last_pos, :]
                logits2 = l_last.index_select(-1, pair_ids.to(device)).to(dtype=torch.float32)
            diff = logits2[:, 1] - logits2[:, 0]
            p_yes = torch.sigmoid(diff)
            return diff.cpu().numpy().astype(np.float32), p_yes.cpu().numpy().astype(np.float32)

    n = len(pairs)
    logit_diff_out = np.empty((n,), dtype=np.float32)
    p_yes_out = np.empty((n,), dtype=np.float32)
    raw_len_out = np.array(raw_lens, dtype=np.int32)

    batches = build_length_buckets(eff_lens, max_tokens_per_batch, max_batch_size)
    oom_splits = 0
    done = 0
    t_inf = time.monotonic()

    queue: list[list[int]] = list(batches)
    while queue:
        b = queue.pop(0)
        try:
            diffs, probs = _forward_batch(b)
        except RuntimeError as exc:
            if "out of memory" in str(exc).lower() and len(b) > 1:
                if torch.cuda.is_available():
                    torch.cuda.empty_cache()
                mid = len(b) // 2
                queue.insert(0, b[mid:])
                queue.insert(0, b[:mid])
                oom_splits += 1
                print(f"[{run_label}] OOM split batch {len(b)} -> {mid}+{len(b)-mid}", flush=True)
                continue
            raise
        for bi, pi in enumerate(b):
            logit_diff_out[pi] = diffs[bi]
            p_yes_out[pi] = probs[bi]
        done += len(b)
        if done == n or done % 400 < len(b):
            el = time.monotonic() - t_inf
            rate = done / max(el, 1e-6)
            eta = (n - done) / max(rate, 1e-6)
            print(f"[{run_label}] {done}/{n} ({rate:.1f} pairs/s, ETA {eta:.0f}s, oom_splits={oom_splits})", flush=True)

    # Parity check on up to 4 varied-length items vs exact batch_size=1 unpadded forward
    check_idxs = sorted(set([0, n // 3, (2 * n) // 3, n - 1]))[:4]
    max_parity_diff = 0.0
    for pi in check_idxs:
        seq_t = torch.tensor([encoded_seqs[pi]], dtype=torch.long, device=device)
        with torch.inference_mode():
            if backbone is not None and lm_head is not None:
                h = backbone(input_ids=seq_t, use_cache=False).last_hidden_state[:, -1, :]
                l2 = F.linear(h.to(dtype=torch.float32), w_two, b_two)[0]
                ref_diff = float((l2[1] - l2[0]).item())
            else:
                l = model(input_ids=seq_t, use_cache=False).logits[0, -1, :].to(dtype=torch.float32)
                ref_diff = float((l[token_true_id] - l[token_false_id]).item())
        max_parity_diff = max(max_parity_diff, abs(ref_diff - float(logit_diff_out[pi])))

    if not np.all(np.isfinite(logit_diff_out)) or not np.all(np.isfinite(p_yes_out)):
        raise RuntimeError(f"[{run_label}] Non-finite output detected!")

    wall = time.monotonic() - t0
    meta = {
        "run_label": run_label,
        "include_eligibility": include_elig,
        "token_false_id": token_false_id,
        "token_true_id": token_true_id,
        "prefix_len": len(prefix_ids),
        "suffix_len": len(suffix_ids),
        "length_stats": lstats,
        "n_initial_batches": len(batches),
        "oom_split_events": oom_splits,
        "parity_max_abs_diff_vs_bs1": round(max_parity_diff, 6),
        "wall_sec": round(wall, 2),
        "score_min": float(logit_diff_out.min()),
        "score_median": float(np.median(logit_diff_out)),
        "score_max": float(logit_diff_out.max()),
    }
    print(f"[{run_label}] DONE in {wall:.1f}s | parity_diff={max_parity_diff:.6f} | range=[{meta['score_min']:.3f}, {meta['score_max']:.3f}]", flush=True)
    return logit_diff_out, p_yes_out, raw_len_out, meta


def score_bge_pass(
    model: Any,
    tokenizer: Any,
    queries: dict[str, str],
    docs: dict[str, dict[str, str]],
    pairs: list[dict[str, Any]],
    *,
    max_seq_len: int,
    max_tokens_per_batch: int,
    max_batch_size: int,
    device: str,
    run_label: str,
) -> tuple[np.ndarray, np.ndarray, dict[str, Any]]:
    import torch

    t0 = time.monotonic()
    encoded_inputs: list[tuple[list[int], list[int] | None]] = []
    raw_lens: list[int] = []
    for p in pairs:
        qtxt = queries[str(p["qid"])]
        drec = docs[p["nct_id"]]
        dtxt = compose_full_text(drec["content_text"], drec["elig_text"])
        raw_q = tokenizer.encode(qtxt, add_special_tokens=False)
        raw_d = tokenizer.encode(dtxt, add_special_tokens=False)
        raw_lens.append(len(raw_q) + len(raw_d) + 4)  # XLM-R special tokens: <s> q </s></s> d </s>
        enc = tokenizer(
            qtxt,
            dtxt,
            truncation="only_second",
            max_length=max_seq_len,
            padding=False,
            return_token_type_ids=True,
        )
        encoded_inputs.append((enc["input_ids"], enc.get("token_type_ids")))

    eff_lens = [len(x[0]) for x in encoded_inputs]
    lstats = length_stats(raw_lens, max_seq_len)
    print(
        f"[{run_label}] Tokenized {len(pairs)} pairs in {time.monotonic()-t0:.1f}s | "
        f"med={lstats['median_raw_len']} p90={lstats['p90_raw_len']} max={lstats['max_raw_len']} "
        f"trunc={lstats['n_truncated']}",
        flush=True,
    )

    pad_id = tokenizer.pad_token_id if tokenizer.pad_token_id is not None else 1

    def _forward_batch(idxs: list[int]) -> np.ndarray:
        bsz = len(idxs)
        maxlen = max(eff_lens[i] for i in idxs)
        inp = torch.full((bsz, maxlen), pad_id, dtype=torch.long)
        mask = torch.zeros((bsz, maxlen), dtype=torch.long)
        has_tti = encoded_inputs[idxs[0]][1] is not None
        tti = torch.zeros((bsz, maxlen), dtype=torch.long) if has_tti else None
        for bi, pi in enumerate(idxs):
            ids, t = encoded_inputs[pi]
            ln = len(ids)
            inp[bi, :ln] = torch.tensor(ids, dtype=torch.long)
            mask[bi, :ln] = 1
            if tti is not None and t is not None:
                tti[bi, :ln] = torch.tensor(t, dtype=torch.long)
        kwargs: dict[str, Any] = {
            "input_ids": inp.to(device, non_blocking=True),
            "attention_mask": mask.to(device, non_blocking=True),
        }
        if tti is not None:
            kwargs["token_type_ids"] = tti.to(device, non_blocking=True)
        with torch.inference_mode():
            logits = model(**kwargs).logits.view(-1).to(dtype=torch.float32)
            return logits.cpu().numpy().astype(np.float32)

    n = len(pairs)
    logits_out = np.empty((n,), dtype=np.float32)
    raw_len_out = np.array(raw_lens, dtype=np.int32)
    batches = build_length_buckets(eff_lens, max_tokens_per_batch, max_batch_size)
    oom_splits = 0
    done = 0
    t_inf = time.monotonic()

    queue: list[list[int]] = list(batches)
    while queue:
        b = queue.pop(0)
        try:
            vals = _forward_batch(b)
        except RuntimeError as exc:
            if "out of memory" in str(exc).lower() and len(b) > 1:
                if torch.cuda.is_available():
                    torch.cuda.empty_cache()
                mid = len(b) // 2
                queue.insert(0, b[mid:])
                queue.insert(0, b[:mid])
                oom_splits += 1
                print(f"[{run_label}] OOM split batch {len(b)} -> {mid}+{len(b)-mid}", flush=True)
                continue
            raise
        for bi, pi in enumerate(b):
            logits_out[pi] = vals[bi]
        done += len(b)
        if done == n or done % 400 < len(b):
            el = time.monotonic() - t_inf
            rate = done / max(el, 1e-6)
            eta = (n - done) / max(rate, 1e-6)
            print(f"[{run_label}] {done}/{n} ({rate:.1f} pairs/s, ETA {eta:.0f}s, oom_splits={oom_splits})", flush=True)

    # Parity check on up to 4 varied-length items vs bs=1
    check_idxs = sorted(set([0, n // 3, (2 * n) // 3, n - 1]))[:4]
    max_parity_diff = 0.0
    for pi in check_idxs:
        ref = float(_forward_batch([pi])[0])
        max_parity_diff = max(max_parity_diff, abs(ref - float(logits_out[pi])))

    if not np.all(np.isfinite(logits_out)):
        raise RuntimeError(f"[{run_label}] Non-finite output detected!")

    wall = time.monotonic() - t0
    meta = {
        "run_label": run_label,
        "include_eligibility": True,
        "length_stats": lstats,
        "n_initial_batches": len(batches),
        "oom_split_events": oom_splits,
        "parity_max_abs_diff_vs_bs1": round(max_parity_diff, 6),
        "wall_sec": round(wall, 2),
        "score_min": float(logits_out.min()),
        "score_median": float(np.median(logits_out)),
        "score_max": float(logits_out.max()),
    }
    print(f"[{run_label}] DONE in {wall:.1f}s | parity_diff={max_parity_diff:.6f} | range=[{meta['score_min']:.3f}, {meta['score_max']:.3f}]", flush=True)
    return logits_out, raw_len_out, meta


def save_ckpt(path: Path, arrays: dict[str, np.ndarray], meta: dict[str, Any]) -> None:
    tmp_npz = path.with_suffix(".tmp.npz")
    np.savez_compressed(tmp_npz, **arrays)
    tmp_npz.replace(path)
    meta_path = path.with_suffix(".meta.json")
    meta_path.write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")


def load_ckpt(path: Path) -> tuple[dict[str, np.ndarray], dict[str, Any]] | None:
    meta_path = path.with_suffix(".meta.json")
    if not path.is_file() or not meta_path.is_file():
        return None
    npz = np.load(path, allow_pickle=False)
    return {k: npz[k] for k in npz.files}, json.loads(meta_path.read_text(encoding="utf-8"))


def _load_pretrained_with_dtype(cls: Any, model_id: str, dtype: Any, **kwargs: Any) -> Any:
    try:
        return cls.from_pretrained(model_id, dtype=dtype, **kwargs)
    except TypeError:
        return cls.from_pretrained(model_id, torch_dtype=dtype, **kwargs)


def run_gpu_ladder(args: argparse.Namespace) -> None:
    os.environ.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")
    import torch
    import transformers  # type: ignore
    from transformers import AutoModelForCausalLM, AutoModelForSequenceClassification, AutoTokenizer  # type: ignore

    torch.backends.cuda.matmul.allow_tf32 = False
    torch.backends.cudnn.allow_tf32 = False

    device = "cuda" if torch.cuda.is_available() else "cpu"
    dtype = torch.bfloat16 if device == "cuda" else torch.float32
    gpu_name = torch.cuda.get_device_name(0) if device == "cuda" else "cpu"
    vram_gb = round(torch.cuda.get_device_properties(0).total_memory / (1024**3), 2) if device == "cuda" else 0.0
    print(
        f"[INIT] device={device} gpu={gpu_name} vram_gb={vram_gb} dtype={dtype} "
        f"torch={torch.__version__} transformers={transformers.__version__}",
        flush=True,
    )

    blind_path = args.bundle_dir / "blind_input.json"
    blind_bytes = blind_path.read_bytes()
    blind_sha = sha256_bytes(blind_bytes)
    payload = json.loads(blind_bytes.decode("utf-8"))
    queries: dict[str, str] = payload["queries"]
    docs: dict[str, dict[str, str]] = payload["docs"]
    pairs: list[dict[str, Any]] = payload["pairs"]
    instruction: str = payload["eligibility_instruction"]
    if args.max_pairs > 0:
        pairs = pairs[: args.max_pairs]

    args.out_dir.mkdir(parents=True, exist_ok=True)
    args.checkpoint_dir.mkdir(parents=True, exist_ok=True)

    t_all = time.monotonic()
    model_revisions: dict[str, str] = {}
    runs_meta: dict[str, Any] = {}
    all_arrays: dict[str, np.ndarray] = {}

    # --- Qwen3-Reranker-4B (full + ablation, loaded ONCE) ---
    ckpt_qf = args.checkpoint_dir / "qwen3_rerank_4b_full.npz"
    ckpt_qa = args.checkpoint_dir / "qwen3_rerank_4b_ablation.npz"
    loaded_qf = load_ckpt(ckpt_qf)
    loaded_qa = load_ckpt(ckpt_qa)

    if loaded_qf is not None and loaded_qa is not None:
        print("[RESUME] Loaded both Qwen3-Reranker-4B checkpoints.", flush=True)
        all_arrays.update(loaded_qf[0])
        all_arrays.update(loaded_qa[0])
        runs_meta["qwen3_rerank_4b_full"] = loaded_qf[1]
        runs_meta["qwen3_rerank_4b_ablation"] = loaded_qa[1]
        model_revisions[QWEN_MODEL_ID] = loaded_qf[1]["model_revision"]
    else:
        print(f"[LOAD] Loading {QWEN_MODEL_ID} ({dtype}, sdpa)...", flush=True)
        t_ld = time.monotonic()
        q_tok = AutoTokenizer.from_pretrained(QWEN_MODEL_ID, padding_side="right")
        q_mod = _load_pretrained_with_dtype(
            AutoModelForCausalLM,
            QWEN_MODEL_ID,
            dtype,
            attn_implementation="sdpa" if device == "cuda" else "eager",
        ).to(device)
        q_mod.eval()
        q_rev = resolve_hf_commit_sha(QWEN_MODEL_ID, q_mod)
        model_revisions[QWEN_MODEL_ID] = q_rev
        print(f"[LOAD] {QWEN_MODEL_ID}@{q_rev[:12]} loaded in {time.monotonic()-t_ld:.1f}s", flush=True)

        if loaded_qf is not None:
            all_arrays.update(loaded_qf[0])
            runs_meta["qwen3_rerank_4b_full"] = loaded_qf[1]
        else:
            qd, qp, ql, qm = score_qwen_pass(
                q_mod, q_tok, instruction, queries, docs, pairs,
                include_elig=True,
                max_seq_len=args.max_seq_len,
                max_tokens_per_batch=args.qwen_max_tokens,
                max_batch_size=args.max_batch_size,
                device=device,
                run_label="qwen3_rerank_4b_full",
            )
            qm["model_id"] = QWEN_MODEL_ID
            qm["model_revision"] = q_rev
            arrs = {
                "qwen3_full_logit_diff": qd,
                "qwen3_full_p_yes": qp,
                "qwen3_full_raw_len": ql,
            }
            save_ckpt(ckpt_qf, arrs, qm)
            all_arrays.update(arrs)
            runs_meta["qwen3_rerank_4b_full"] = qm

        if loaded_qa is not None:
            all_arrays.update(loaded_qa[0])
            runs_meta["qwen3_rerank_4b_ablation"] = loaded_qa[1]
        else:
            ad, ap, al, am = score_qwen_pass(
                q_mod, q_tok, instruction, queries, docs, pairs,
                include_elig=False,
                max_seq_len=args.max_seq_len,
                max_tokens_per_batch=args.qwen_max_tokens,
                max_batch_size=args.max_batch_size,
                device=device,
                run_label="qwen3_rerank_4b_ablation",
            )
            am["model_id"] = QWEN_MODEL_ID
            am["model_revision"] = q_rev
            arrs = {
                "qwen3_ablation_logit_diff": ad,
                "qwen3_ablation_p_yes": ap,
                "qwen3_ablation_raw_len": al,
            }
            save_ckpt(ckpt_qa, arrs, am)
            all_arrays.update(arrs)
            runs_meta["qwen3_rerank_4b_ablation"] = am

        del q_mod, q_tok
        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()

    # --- BAAI/bge-reranker-v2-m3 (full) ---
    ckpt_bf = args.checkpoint_dir / "bge_reranker_v2_m3_full.npz"
    loaded_bf = load_ckpt(ckpt_bf)
    if loaded_bf is not None:
        print("[RESUME] Loaded BGE-Reranker-v2-m3 checkpoint.", flush=True)
        all_arrays.update(loaded_bf[0])
        runs_meta["bge_reranker_v2_m3_full"] = loaded_bf[1]
        model_revisions[BGE_MODEL_ID] = loaded_bf[1]["model_revision"]
    else:
        print(f"[LOAD] Loading {BGE_MODEL_ID} ({dtype})...", flush=True)
        t_ld = time.monotonic()
        b_tok = AutoTokenizer.from_pretrained(BGE_MODEL_ID)
        b_mod = _load_pretrained_with_dtype(
            AutoModelForSequenceClassification,
            BGE_MODEL_ID,
            dtype,
        ).to(device)
        b_mod.eval()
        b_rev = resolve_hf_commit_sha(BGE_MODEL_ID, b_mod)
        model_revisions[BGE_MODEL_ID] = b_rev
        print(f"[LOAD] {BGE_MODEL_ID}@{b_rev[:12]} loaded in {time.monotonic()-t_ld:.1f}s", flush=True)

        bd, bl, bm = score_bge_pass(
            b_mod, b_tok, queries, docs, pairs,
            max_seq_len=args.max_seq_len,
            max_tokens_per_batch=args.bge_max_tokens,
            max_batch_size=args.max_batch_size,
            device=device,
            run_label="bge_reranker_v2_m3_full",
        )
        bm["model_id"] = BGE_MODEL_ID
        bm["model_revision"] = b_rev
        arrs = {
            "bge_full_logit": bd,
            "bge_full_raw_len": bl,
        }
        save_ckpt(ckpt_bf, arrs, bm)
        all_arrays.update(arrs)
        runs_meta["bge_reranker_v2_m3_full"] = bm

        del b_mod, b_tok
        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()

    all_arrays["pair_idx"] = np.array([int(p["pair_idx"]) for p in pairs], dtype=np.int32)
    npz_buf = io.BytesIO()
    np.savez_compressed(npz_buf, **all_arrays)
    npz_bytes = npz_buf.getvalue()
    npz_sha = sha256_bytes(npz_bytes)
    (args.out_dir / "scores_s1.npz").write_bytes(npz_bytes)

    result = {
        "schema_version": "AnchorAS1ColabRunResult@v1",
        "input_bundle_sha256": args.bundle_sha256,
        "blind_input_sha256": blind_sha,
        "n_pairs": len(pairs),
        "max_seq_len": args.max_seq_len,
        "hardware_provenance": {
            "device": f"{device}:{gpu_name}",
            "gpu_name": gpu_name,
            "vram_gb": vram_gb,
            "cuda_version": getattr(torch.version, "cuda", None),
            "torch_version": torch.__version__,
            "transformers_version": transformers.__version__,
            "python_version": platform.python_version(),
            "dtype": str(dtype),
            "tf32_enabled": False,
        },
        "model_revisions": model_revisions,
        "runs": runs_meta,
        "scores_npz_sha256": npz_sha,
        "scores_npz_bytes": len(npz_bytes),
        "scores_npz_b64": base64.b64encode(npz_bytes).decode("ascii"),
        "total_wall_sec": round(time.monotonic() - t_all, 2),
    }
    res_path = args.out_dir / args.result_filename
    res_path.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(f"[DONE] All 3 runs completed in {result['total_wall_sec']}s -> {res_path} (npz_sha={npz_sha[:16]}...)", flush=True)


def run_local_smoke_test(out_dir: Path) -> None:
    """Zero-download deterministic CPU smoke test verifying right-pad causal parity & NPZ packaging."""
    import torch
    import torch.nn as nn

    torch.manual_seed(0)

    class TinyCausalLM(nn.Module):
        def __init__(self, vocab: int = 32, dim: int = 16):
            super().__init__()
            self.emb = nn.Embedding(vocab, dim)
            layer = nn.TransformerEncoderLayer(d_model=dim, nhead=2, dim_feedforward=32, batch_first=True)
            self.enc = nn.TransformerEncoder(layer, num_layers=1)
            self.lm_head = nn.Linear(dim, vocab, bias=False)
            outer = self

            class _Backbone(nn.Module):
                def forward(self, input_ids, attention_mask=None, use_cache=False):
                    L = input_ids.shape[1]
                    causal = torch.triu(torch.ones(L, L, dtype=torch.bool, device=input_ids.device), diagonal=1)
                    pad_mask = (attention_mask == 0) if attention_mask is not None else None
                    h = outer.enc(outer.emb(input_ids), mask=causal, src_key_padding_mask=pad_mask)
                    return type("BOut", (), {"last_hidden_state": h})()

            self.model = _Backbone()

        def get_output_embeddings(self):
            return self.lm_head

        def forward(self, input_ids, attention_mask=None, use_cache=False):
            h = self.model(input_ids=input_ids, attention_mask=attention_mask, use_cache=use_cache).last_hidden_state
            return type("Out", (), {"logits": self.lm_head(h)})()

    class TinyTok:
        pad_token_id = 0
        eos_token_id = 1
        _vocab = {"no": 2, "yes": 3}

        def convert_tokens_to_ids(self, tok: str) -> int:
            return self._vocab[tok]

        def decode(self, ids: list[int]) -> str:
            return {2: "no", 3: "yes"}[ids[0]]

        def encode(self, text: str, add_special_tokens: bool = False) -> list[int]:
            return [4 + (ord(ch) % 27) for ch in text[:180]] or [4]

    mod = TinyCausalLM().eval()
    tok = TinyTok()
    queries = {"1": "age 40"}
    docs = {
        f"D{i}": {"content_text": "trial " * (i + 1), "elig_text": "excl " * (i % 3 + 1)}
        for i in range(6)
    }
    pairs = [{"pair_idx": i, "qid": 1, "nct_id": f"D{i}"} for i in range(6)]
    diffs, probs, rlens, meta = score_qwen_pass(
        mod, tok, "elig", queries, docs, pairs,
        include_elig=True, max_seq_len=512, max_tokens_per_batch=1024, max_batch_size=3,
        device="cpu", run_label="smoke_qwen",
    )
    assert meta["parity_max_abs_diff_vs_bs1"] < 1e-5, f"Parity drift: {meta['parity_max_abs_diff_vs_bs1']}"
    assert np.all(np.isfinite(diffs)) and np.all((probs >= 0.0) & (probs <= 1.0))
    for i in range(6):
        assert math.isclose(float(probs[i]), 1.0 / (1.0 + math.exp(-float(diffs[i]))), rel_tol=1e-5)

    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "smoke_ok.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    print("[SMOKE PASS] TinyCausalLM right-pad parity:", meta["parity_max_abs_diff_vs_bs1"], flush=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bundle-dir", type=Path, default=Path("."))
    parser.add_argument("--bundle-sha256", type=str, default="smoke")
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--checkpoint-dir", type=Path, default=Path("./ckpt"))
    parser.add_argument("--result-filename", type=str, default="anchor_a_s1_result.json")
    parser.add_argument("--max-seq-len", type=int, default=8192)
    parser.add_argument("--qwen-max-tokens", type=int, default=8192)
    parser.add_argument("--bge-max-tokens", type=int, default=8192)
    parser.add_argument("--max-batch-size", type=int, default=16)
    parser.add_argument("--max-pairs", type=int, default=0)
    parser.add_argument("--smoke-test", action="store_true")
    args = parser.parse_args()

    if args.smoke_test:
        run_local_smoke_test(args.out_dir)
        return
    run_gpu_ladder(args)


if __name__ == "__main__":
    main()
