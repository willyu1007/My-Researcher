#!/usr/bin/env python3
"""Standalone Colab GPU runner for Paper 2 Anchor-A Stage 4a (TREC-CT 2022 bi-encoder).

Matches Paper 1 `run_trec_ct_remote.py` verbatim:
  - Model: Qwen/Qwen3-Embedding-4B@5cf2132abc99cad020ac570b19d031efec650f2b
  - Query format: `f"Instruct: {inst}\\nQuery:{qtxt}"` (no space after `Query:`)
  - Doc views:
      * `cd`: `content_text` (produces `c = vc @ u_topic` and `m_ablation = vc @ u_elig`)
      * `fd`: `f"{content_text}\\n\\n{elig_text}".strip()` (produces `m = vf @ u_elig`)
  - Tokenization & pooling: `padding_side="left"`, `max_length=8192`, last-token pool,
    L2-normalized in float32, raw cosine inner products in float32.
  - Supports interleaved length-sorted sharding (`--shard-idx`, `--num-shards`) so each
    L4 session stays compact (~20-25 min) and immune to long-session websocket drops.
Strictly double-blind clean: zero personal paths, zero labels/grades.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import io
import json
import os
import platform
import time
from contextlib import nullcontext
from pathlib import Path
from typing import Any

import numpy as np

MODEL_ID = "Qwen/Qwen3-Embedding-4B"
MODEL_REVISION = "5cf2132abc99cad020ac570b19d031efec650f2b"
EXPECTED_HIDDEN_SIZE = 2560
MAX_SEQ_LENGTH = 8192


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def format_query(instruct: str, query_text: str) -> str:
    return f"Instruct: {instruct}\nQuery:{query_text}"


def compose_full_text(content_text: str, elig_text: str) -> str:
    return f"{content_text}\n\n{elig_text}".strip()


def select_interleaved_shard(dids: list[str], char_lens: dict[str, int], shard_idx: int, num_shards: int) -> list[str]:
    """Sort by (char_len, did) and pick `rank % num_shards == shard_idx` for exact balanced load."""
    if not (0 <= shard_idx < num_shards):
        raise ValueError(f"Invalid shard {shard_idx}/{num_shards}")
    ordered = sorted(dids, key=lambda d: (char_lens[d], d))
    return [d for r, d in enumerate(ordered) if r % num_shards == shard_idx]


def last_token_pool(last_hidden_states: Any, attention_mask: Any | None) -> Any:
    if attention_mask is None:
        return last_hidden_states[:, -1]
    left_padding = bool((attention_mask[:, -1].sum() == attention_mask.shape[0]).item())
    if left_padding:
        return last_hidden_states[:, -1]
    seq_len = attention_mask.sum(dim=1) - 1
    bsz = last_hidden_states.shape[0]
    import torch

    return last_hidden_states[torch.arange(bsz, device=last_hidden_states.device), seq_len]


def _load_model(model_id: str, revision: str, dtype: Any, attn_impl: str) -> Any:
    from transformers import AutoModel  # type: ignore

    try:
        return AutoModel.from_pretrained(model_id, revision=revision, attn_implementation=attn_impl, dtype=dtype)
    except TypeError:
        return AutoModel.from_pretrained(model_id, revision=revision, attn_implementation=attn_impl, torch_dtype=dtype)


def encode_texts(
    model: Any,
    tok: Any,
    texts: list[str],
    *,
    tag: str,
    device: str,
    dtype: Any,
    max_tokens_per_batch: int = 10240,
    max_batch_size: int = 64,
    hidden_size: int = EXPECTED_HIDDEN_SIZE,
) -> tuple[np.ndarray, dict[str, Any], int]:
    import torch
    import torch.nn.functional as F

    n = len(texts)
    raw_lens: list[int] = []
    for i in range(0, n, 4096):
        chunk = texts[i : i + 4096]
        enc = tok(chunk, add_special_tokens=True, truncation=False, padding=False)
        raw_lens.extend(len(x) for x in enc["input_ids"])
    eff_lens = [min(x, MAX_SEQ_LENGTH) for x in raw_lens]
    arr_r = np.array(raw_lens, dtype=np.int64)
    stats = {
        "n": int(n),
        "truncated_gt_8192": int((arr_r > MAX_SEQ_LENGTH).sum()),
        "median_raw_len": int(np.median(arr_r)) if n else 0,
        "p95_raw_len": int(np.percentile(arr_r, 95)) if n else 0,
        "max_raw_len": int(arr_r.max()) if n else 0,
        "total_eff_tokens": int(sum(eff_lens)),
    }
    print(f"[{tag}] length stats: {stats}", flush=True)

    paired = sorted(((i, eff_lens[i]) for i in range(n)), key=lambda kv: kv[1])
    batches: list[list[int]] = []
    cur: list[int] = []
    cur_max = 0
    for idx, tlen in paired:
        cmax = max(cur_max, tlen)
        if cur and (len(cur) >= max_batch_size or (len(cur) + 1) * cmax > max_tokens_per_batch):
            batches.append(cur)
            cur = [idx]
            cur_max = tlen
        else:
            cur.append(idx)
            cur_max = cmax
    if cur:
        batches.append(cur)

    out = np.zeros((n, hidden_size), dtype=np.float32)
    queue = list(batches)
    oom_splits = 0
    done = 0
    tok_done = 0
    tot_tok = max(1, stats["total_eff_tokens"])
    t0 = time.monotonic()
    last_log = t0

    while queue:
        b = queue.pop(0)
        b_texts = [texts[i] for i in b]
        omit_mask = len(b) == 1
        try:
            with torch.inference_mode():
                enc = tok(
                    b_texts,
                    padding=not omit_mask,
                    truncation=True,
                    max_length=MAX_SEQ_LENGTH,
                    return_tensors="pt",
                )
                inp = enc["input_ids"].to(device, non_blocking=True)
                am = None if omit_mask else enc["attention_mask"].to(device, non_blocking=True)
                kwargs: dict[str, Any] = {"input_ids": inp, "use_cache": False}
                if am is not None:
                    kwargs["attention_mask"] = am
                res = model(**kwargs)
                pooled = last_token_pool(res.last_hidden_state, am)
                normed = F.normalize(pooled.float(), p=2, dim=1).cpu().numpy().astype(np.float32, copy=False)
                for bi, idx in enumerate(b):
                    out[idx] = normed[bi]
                del enc, inp, am, kwargs, res, pooled, normed
        except RuntimeError as exc:
            if "out of memory" in str(exc).lower() and len(b) > 1:
                oom_splits += 1
                if device == "cuda":
                    torch.cuda.empty_cache()
                mid = len(b) // 2
                queue.insert(0, b[mid:])
                queue.insert(0, b[:mid])
                continue
            raise
        done += len(b)
        tok_done += sum(eff_lens[i] for i in b)
        now = time.monotonic()
        if done == n or (now - last_log) >= 30.0:
            el = max(1e-3, now - t0)
            rate = tok_done / el
            eta = (tot_tok - tok_done) / max(1.0, rate)
            print(f"[{tag}] {done}/{n} docs ({rate:,.0f} eff_tok/s, elapsed={el:.0f}s, ETA={eta:.0f}s, oom={oom_splits})", flush=True)
            last_log = now

    if not np.isfinite(out).all():
        raise RuntimeError(f"[{tag}] Non-finite embeddings produced!")
    return out, stats, oom_splits


def main() -> None:
    os.environ.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bundle-dir", type=Path, required=True)
    parser.add_argument("--bundle-sha256", type=str, required=True)
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--checkpoint-dir", type=Path, default=Path("./ckpt"))
    parser.add_argument("--result-filename", type=str, required=True)
    parser.add_argument("--view", choices=["cd", "fd"], required=True)
    parser.add_argument("--shard-idx", type=int, default=0)
    parser.add_argument("--num-shards", type=int, default=1)
    parser.add_argument("--max-tokens-per-batch", type=int, default=10240)
    parser.add_argument("--max-batch-size", type=int, default=64)
    args = parser.parse_args()

    import torch
    import transformers  # type: ignore
    from transformers import AutoTokenizer  # type: ignore

    torch.backends.cuda.matmul.allow_tf32 = False
    torch.backends.cudnn.allow_tf32 = False
    if not torch.cuda.is_available():
        raise RuntimeError("CUDA GPU required for Stage 4a embedding runner")
    cc_major, _ = torch.cuda.get_device_capability(0)
    if cc_major < 8:
        raise RuntimeError(f"Native BF16 GPU required (cc_major={cc_major} < 8; T4 forbidden)")
    device = "cuda"
    dtype = torch.bfloat16
    gpu_name = torch.cuda.get_device_name(0)
    vram_gb = round(torch.cuda.get_device_properties(0).total_memory / (1024**3), 2)

    blind_bytes = (args.bundle_dir / "blind_s4a_input.json").read_bytes()
    blind_sha = sha256_bytes(blind_bytes)
    payload = json.loads(blind_bytes.decode("utf-8"))
    qids = [int(q) for q in payload["qids"]]
    queries = payload["queries"]
    dids_all = payload["dids"]
    docs = payload["docs"]
    pairs = payload["pairs"]
    top_inst = payload["topical_instruct"]
    elig_inst = payload["elig_instruct"]

    # Build view texts for balanced sharding
    char_lens: dict[str, int] = {}
    for d in dids_all:
        rec = docs[d]
        if args.view == "cd":
            char_lens[d] = len(rec["content_text"])
        else:
            char_lens[d] = len(compose_full_text(rec["content_text"], rec["elig_text"]))
    shard_dids = select_interleaved_shard(dids_all, char_lens, args.shard_idx, args.num_shards)
    shard_set = set(shard_dids)
    did_to_loc = {d: i for i, d in enumerate(shard_dids)}

    print(
        f"[INIT] {MODEL_ID}@{MODEL_REVISION[:12]} | view={args.view} shard={args.shard_idx}/{args.num_shards} "
        f"| docs={len(shard_dids)}/{len(dids_all)} | {gpu_name} ({vram_gb} GiB) | torch={torch.__version__} transformers={transformers.__version__}",
        flush=True,
    )

    t_all = time.monotonic()
    tok = AutoTokenizer.from_pretrained(MODEL_ID, revision=MODEL_REVISION, padding_side="left")
    model = _load_model(MODEL_ID, MODEL_REVISION, dtype, "sdpa").to(device)
    model.eval()
    if int(model.config.hidden_size) != EXPECTED_HIDDEN_SIZE:
        raise RuntimeError(f"Unexpected hidden_size={model.config.hidden_size}")

    # Encode 50 queries * 2 instructions (or 1 for fd)
    q_texts: list[str] = []
    q_keys: list[tuple[str, int]] = []
    for q in qids:
        qt = queries[str(q)]
        if args.view == "cd":
            q_keys.append(("topic", q))
            q_texts.append(format_query(top_inst, qt))
        q_keys.append(("elig", q))
        q_texts.append(format_query(elig_inst, qt))
    q_emb, q_stats, q_oom = encode_texts(
        model, tok, q_texts, tag="queries", device=device, dtype=dtype,
        max_tokens_per_batch=args.max_tokens_per_batch, max_batch_size=args.max_batch_size,
    )
    u_topic: dict[int, np.ndarray] = {}
    u_elig: dict[int, np.ndarray] = {}
    for i, (kind, q) in enumerate(q_keys):
        if kind == "topic":
            u_topic[q] = q_emb[i]
        else:
            u_elig[q] = q_emb[i]

    doc_texts = [
        docs[d]["content_text"] if args.view == "cd" else compose_full_text(docs[d]["content_text"], docs[d]["elig_text"])
        for d in shard_dids
    ]
    v_doc, d_stats, d_oom = encode_texts(
        model, tok, doc_texts, tag=f"2022_{args.view}_s{args.shard_idx}", device=device, dtype=dtype,
        max_tokens_per_batch=args.max_tokens_per_batch, max_batch_size=args.max_batch_size,
    )

    # Compute exact float32 cosine dot products for all pairs landing in this shard
    sel_pidx: list[int] = []
    sel_c: list[float] = []
    sel_m_abl: list[float] = []
    sel_m: list[float] = []
    for pidx, qid, did in pairs:
        if did not in shard_set:
            continue
        vec = v_doc[did_to_loc[did]]
        sel_pidx.append(int(pidx))
        if args.view == "cd":
            sel_c.append(float(np.dot(vec, u_topic[int(qid)])))
            sel_m_abl.append(float(np.dot(vec, u_elig[int(qid)])))
        else:
            sel_m.append(float(np.dot(vec, u_elig[int(qid)])))

    npz_buf = io.BytesIO()
    if args.view == "cd":
        np.savez_compressed(
            npz_buf,
            pair_idx=np.array(sel_pidx, dtype=np.int32),
            c=np.array(sel_c, dtype=np.float32),
            m_ablation=np.array(sel_m_abl, dtype=np.float32),
        )
    else:
        np.savez_compressed(
            npz_buf,
            pair_idx=np.array(sel_pidx, dtype=np.int32),
            m=np.array(sel_m, dtype=np.float32),
        )
    npz_bytes = npz_buf.getvalue()
    npz_sha = sha256_bytes(npz_bytes)

    result = {
        "schema_version": "AnchorAS4AEmbedShardResult@v1",
        "view": args.view,
        "shard_idx": args.shard_idx,
        "num_shards": args.num_shards,
        "n_docs_shard": len(shard_dids),
        "n_pairs_shard": len(sel_pidx),
        "input_bundle_sha256": args.bundle_sha256,
        "blind_input_sha256": blind_sha,
        "hardware_provenance": {
            "device": f"{device}:{gpu_name}",
            "gpu_name": gpu_name,
            "vram_gb": vram_gb,
            "dtype": str(dtype),
            "tf32_enabled": False,
            "torch_version": torch.__version__,
            "transformers_version": transformers.__version__,
            "python_version": platform.python_version(),
        },
        "model_revisions": {MODEL_ID: MODEL_REVISION},
        "token_length_stats": {"queries": q_stats, "docs": d_stats},
        "oom_splits": {"queries": q_oom, "docs": d_oom},
        "scores_npz_sha256": npz_sha,
        "scores_npz_bytes": len(npz_bytes),
        "scores_npz_b64": base64.b64encode(npz_bytes).decode("ascii"),
        "total_wall_sec": round(time.monotonic() - t_all, 2),
    }
    args.out_dir.mkdir(parents=True, exist_ok=True)
    out_path = args.out_dir / args.result_filename
    out_path.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(f"[DONE] {args.view} shard {args.shard_idx}/{args.num_shards}: {len(sel_pidx)} pairs in {result['total_wall_sec']}s -> {out_path}", flush=True)


if __name__ == "__main__":
    main()
