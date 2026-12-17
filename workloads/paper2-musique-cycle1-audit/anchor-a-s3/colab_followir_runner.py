#!/usr/bin/env python3
"""Standalone Colab GPU runner for Paper 2 Anchor-A Stage 3 (FollowIR cross-domain transfer).

Strictly double-blind clean: zero personal paths, zero labels/qrels, zero credentials.
Supports two compact --mode values (for clean per-session checkpoints on L4/A100):
  1. --mode llm (default, Qwen/Qwen3-4B BF16, enable_thinking=False):
     - Step A: Deterministic query-side decomposition of (og alone, changed alone, delta) into
       polarity-neutral typed clauses [{"section": "INC"|"EXC", "statement": "..."}].
       Note: `og` and `changed` are decomposed INDEPENDENTLY (never seeing each other),
       strictly respecting official FollowIR single-instruction evaluation; `delta` is logged
       separately as the explicit narrowing-update mode (S3-Delta).
     - Step B: Shared document-KV 3-way D3 verification {A: True, B: False, C: Unknown} across
       all unique clauses for each (qid, pid) pair (FP32 3-row lm_head, TF32 off).
     - Step C: Shared document-KV holistic H2 {A: Relevant, B: Not Relevant} scoring both
       `og` and `changed` in a single batch=2 pass per (qid, pid) pair.
  2. --mode reranker (Qwen/Qwen3-Reranker-4B BF16, official yes/no template):
     - Scores (query, instruction_og, doc) and (query, instruction_changed, doc) for all pairs.
"""
from __future__ import annotations

import argparse
import base64
import copy
import gc
import hashlib
import io
import json
import os
import platform
import re
import time
from pathlib import Path
from typing import Any

import numpy as np

ASSISTANT_SUFFIX = "<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n"

SYS_DECOMP_FULL = (
    "You are an information-retrieval requirement parser. Given a search query and a relevance "
    "instruction, extract 1 to 6 concise, atomic, polarity-neutral factual statements specifying "
    "what a relevant document must include (INC) or must exclude (EXC).\n"
    "Rules:\n"
    "- Output STRICTLY a JSON array of objects: [{\"section\": \"INC\" or \"EXC\", \"statement\": \"The document ...\"}, ...].\n"
    "- For EXC items (words like ignore, exclude, disqualified, not relevant, irrelevant), write a "
    "POSITIVE factual statement describing the disqualifying property (e.g., for 'ignore recall articles', "
    "write {\"section\": \"EXC\", \"statement\": \"The document discusses recall-related articles\"}).\n"
    "- Split compound exclusions connected by 'and'/'or' into separate atomic items.\n"
    "- Capture every location, entity, scope, date, or topic restriction faithfully. Output JSON ONLY."
)

SYS_DECOMP_DELTA = (
    "You are an information-retrieval requirement parser. Given a search query, a newly added/changed "
    "constraint snippet, and the full revised instruction for context, extract 1 to 4 concise atomic "
    "clauses capturing ONLY the NEW or TIGHTENED constraint introduced by the snippet.\n"
    "Rules:\n"
    "- Output STRICTLY a JSON array: [{\"section\": \"INC\" or \"EXC\", \"statement\": \"The document ...\"}, ...].\n"
    "- For EXC items (ignore, exclude, disqualified, irrelevant, not relevant), write a POSITIVE factual "
    "statement describing the disqualifying content.\n"
    "- Split compound conditions into separate atomic items. Output JSON ONLY."
)

SYS_D3_IR = (
    "You are a factual document verifier. Given a document and ONE atomic statement about the document, "
    "decide strictly whether the statement is TRUE of the document, FALSE of the document, or UNKNOWN "
    "(cannot be determined / ambiguous).\n"
    "Rules:\n"
    "- Answer A if the document clearly satisfies or contains what the statement describes (even if the "
    "statement describes an excluded topic such as 'The document mentions hip implants': if it mentions "
    "hip implants, answer A because the statement is TRUE of the document).\n"
    "- Answer B if the document clearly does NOT satisfy or does not discuss/contain what the statement describes.\n"
    "- Answer C ONLY if the document is genuinely ambiguous or unclear on the statement.\n"
    "Output ONLY a single uppercase letter: A, B, or C."
)

SYS_H2_IR = (
    "You are a strict relevance judge. Given a document, a search query, and a detailed relevance instruction, "
    "decide whether the document is RELEVANT (satisfies the query AND all inclusion requirements AND does NOT "
    "violate any exclusion/ignore/disqualification rule in the instruction) or NOT RELEVANT.\n"
    "Output ONLY a single uppercase letter: A (Relevant) or B (Not Relevant)."
)

QWEN_RERANK_PREFIX = (
    "<|im_start|>system\n"
    'Judge whether the Document meets the requirements based on the Query and the Instruct provided. '
    'Note that the answer can only be "yes" or "no".'
    "<|im_end|>\n"
    "<|im_start|>user\n"
)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _load_pretrained_with_dtype(cls: Any, model_id: str, dtype: Any, **kwargs: Any) -> Any:
    try:
        return cls.from_pretrained(model_id, dtype=dtype, **kwargs)
    except TypeError:
        return cls.from_pretrained(model_id, torch_dtype=dtype, **kwargs)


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
    from huggingface_hub import HfApi  # type: ignore

    return str(HfApi().model_info(repo_id).sha)


def _repeat_kv(kv: Any, batch_size: int) -> Any:
    if batch_size == 1:
        return copy.deepcopy(kv)
    if hasattr(kv, "batch_repeat_interleave"):
        out = copy.deepcopy(kv)
        out.batch_repeat_interleave(batch_size)
        return out
    if hasattr(kv, "key_cache") and hasattr(kv, "value_cache"):
        out = type(kv)()
        out.key_cache = [k.repeat(batch_size, *([1] * (k.ndim - 1))).contiguous() for k in kv.key_cache]
        out.value_cache = [v.repeat(batch_size, *([1] * (v.ndim - 1))).contiguous() for v in kv.value_cache]
        if hasattr(kv, "_seen_tokens"):
            out._seen_tokens = kv._seen_tokens
        return out
    if isinstance(kv, tuple):
        return tuple(_repeat_kv(x, batch_size) for x in kv)
    if hasattr(kv, "repeat"):
        return kv.repeat(batch_size, *([1] * (kv.ndim - 1))).contiguous()
    raise RuntimeError(f"Unsupported KV cache type: {type(kv)}")


def parse_clause_json(raw_text: str, fallback_text: str, *, default_exc_hint: bool = False) -> tuple[list[dict[str, str]], bool]:
    """Parse LLM JSON array of {section, statement}; falls back cleanly if malformed."""
    s = (raw_text or "").strip()
    m = re.search(r"\[[\s\S]*\]", s)
    if m:
        try:
            arr = json.loads(m.group(0))
            if isinstance(arr, list):
                cleaned: list[dict[str, str]] = []
                for item in arr:
                    if not isinstance(item, dict):
                        continue
                    sec = str(item.get("section", "INC")).strip().upper()
                    if sec not in ("INC", "EXC"):
                        sec = "EXC" if "EXC" in sec else "INC"
                    stmt = re.sub(r"\s+", " ", str(item.get("statement", "")).strip())
                    if len(stmt) >= 5:
                        cleaned.append({"section": sec, "statement": stmt[:300]})
                if cleaned:
                    return cleaned[:6], False
        except Exception:
            pass
    sec_fb = "EXC" if (default_exc_hint and re.search(r"\b(ignore|exclude|disqualif|irrelevant|not relevant|avoid|omit)\b", fallback_text, re.I)) else "INC"
    return [{"section": sec_fb, "statement": f"The document matches: {fallback_text[:240]}"}], True


def extract_head_rows(model: Any, token_ids: list[int], device: str) -> tuple[Any, Any]:
    import torch

    lm_head = model.get_output_embeddings()
    idx_t = torch.tensor(token_ids, dtype=torch.long, device=lm_head.weight.device)
    w = lm_head.weight.index_select(0, idx_t).detach().to(device=device, dtype=torch.float32)
    b = (
        lm_head.bias.index_select(0, idx_t).detach().to(device=device, dtype=torch.float32)
        if getattr(lm_head, "bias", None) is not None
        else None
    )
    return w, b


def decompose_queries(model: Any, tok: Any, queries: dict[str, Any], device: str) -> tuple[dict[str, Any], int]:
    import torch

    t0 = time.monotonic()
    decomposed: dict[str, Any] = {}
    fallbacks = 0

    def _gen(sys_p: str, user_p: str) -> str:
        prompt = f"<|im_start|>system\n{sys_p}<|im_end|>\n<|im_start|>user\n{user_p}{ASSISTANT_SUFFIX}"
        ids = tok.encode(prompt, add_special_tokens=False)
        inp = torch.tensor([ids], dtype=torch.long, device=device)
        with torch.inference_mode():
            out = model.generate(
                inp,
                max_new_tokens=256,
                do_sample=False,
                temperature=None,
                top_p=None,
                top_k=None,
                pad_token_id=tok.pad_token_id or tok.eos_token_id,
            )
        gen_ids = out[0, len(ids) :].tolist()
        return tok.decode(gen_ids, skip_special_tokens=True)

    qids = sorted(queries)
    for i, qid in enumerate(qids):
        q = queries[qid]
        qtxt = q["query_text"]
        i_og = q["instruction_og"]
        i_ch = q["instruction_changed"]
        delta = q["delta_added_text"]

        raw_og = _gen(SYS_DECOMP_FULL, f"Query: {qtxt}\n\nInstruction:\n{i_og}\n\nJSON:")
        og_c, fb1 = parse_clause_json(raw_og, i_og)
        raw_ch = _gen(SYS_DECOMP_FULL, f"Query: {qtxt}\n\nInstruction:\n{i_ch}\n\nJSON:")
        ch_c, fb2 = parse_clause_json(raw_ch, i_ch)
        raw_dl = _gen(SYS_DECOMP_DELTA, f"Query: {qtxt}\n\nAdded/Changed Constraint Snippet:\n{delta}\n\nFull Revised Instruction:\n{i_ch}\n\nJSON:")
        dl_c, fb3 = parse_clause_json(raw_dl, delta, default_exc_hint=True)
        fallbacks += int(fb1) + int(fb2) + int(fb3)

        # Build deduplicated unique-statement table per query (preserving order)
        stmt_to_idx: dict[str, int] = {}
        unique_stmts: list[str] = []

        def _reg(stmt: str) -> int:
            key = stmt.strip().lower()
            if key not in stmt_to_idx:
                stmt_to_idx[key] = len(unique_stmts)
                unique_stmts.append(stmt.strip())
            return stmt_to_idx[key]

        topic_idx = _reg(f"The document is relevant to the core search topic: {qtxt}")
        og_refs = [{"section": c["section"], "u_idx": _reg(c["statement"])} for c in og_c]
        ch_refs = [{"section": c["section"], "u_idx": _reg(c["statement"])} for c in ch_c]
        dl_refs = [{"section": c["section"], "u_idx": _reg(c["statement"])} for c in dl_c]
        decomposed[qid] = {
            "unique_statements": unique_stmts,
            "topic_u_idx": topic_idx,
            "og_clauses": og_c,
            "chg_clauses": ch_c,
            "delta_clauses": dl_c,
            "og_refs": og_refs,
            "chg_refs": ch_refs,
            "delta_refs": dl_refs,
        }
        if (i + 1) % 25 == 0 or (i + 1) == len(qids):
            print(f"[DECOMP] {i+1}/{len(qids)} queries in {time.monotonic()-t0:.1f}s (fallbacks={fallbacks})", flush=True)
    return decomposed, fallbacks


def run_shared_doc_kv_llm(args: argparse.Namespace) -> None:
    os.environ.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")
    import torch
    import torch.nn.functional as F
    import transformers  # type: ignore
    from transformers import AutoModelForCausalLM, AutoTokenizer  # type: ignore

    torch.backends.cuda.matmul.allow_tf32 = False
    torch.backends.cudnn.allow_tf32 = False
    device = "cuda" if torch.cuda.is_available() else "cpu"
    dtype = torch.bfloat16 if device == "cuda" else torch.float32
    gpu_name = torch.cuda.get_device_name(0) if device == "cuda" else "cpu"
    vram_gb = round(torch.cuda.get_device_properties(0).total_memory / (1024**3), 2) if device == "cuda" else 0.0

    blind_bytes = (args.bundle_dir / "blind_s3_input.json").read_bytes()
    blind_sha = sha256_bytes(blind_bytes)
    payload = json.loads(blind_bytes.decode("utf-8"))
    queries = payload["queries"]
    docs = payload["docs"]
    pairs = payload["pairs"][: args.max_pairs] if args.max_pairs > 0 else payload["pairs"]

    args.out_dir.mkdir(parents=True, exist_ok=True)
    args.checkpoint_dir.mkdir(parents=True, exist_ok=True)

    t_all = time.monotonic()
    tok = AutoTokenizer.from_pretrained(args.model_id, padding_side="right")
    model = _load_pretrained_with_dtype(
        AutoModelForCausalLM, args.model_id, dtype, attn_implementation="sdpa" if device == "cuda" else "eager"
    ).to(device)
    model.eval()
    rev = resolve_hf_commit_sha(args.model_id, model)
    backbone = getattr(model, "model", None) or getattr(model, "transformer", None)
    pad_id = tok.pad_token_id if tok.pad_token_id is not None else (tok.eos_token_id or 0)
    print(f"[INIT] {args.model_id}@{rev[:12]} on {gpu_name} ({vram_gb}GiB) | pairs={len(pairs)}", flush=True)

    # Step A: Query decomposition
    decomp_path = args.checkpoint_dir / "decomposed_queries.json"
    if decomp_path.is_file():
        d_wrap = json.loads(decomp_path.read_text(encoding="utf-8"))
        decomposed, fallbacks = d_wrap["decomposed"], d_wrap["fallbacks"]
        print(f"[RESUME] Loaded decomposed_queries ({len(decomposed)} q, fallbacks={fallbacks})", flush=True)
    else:
        decomposed, fallbacks = decompose_queries(model, tok, queries, device)
        decomp_path.write_text(json.dumps({"decomposed": decomposed, "fallbacks": fallbacks}, indent=2) + "\n", encoding="utf-8")

    # Helper for shared-doc-KV batch scoring
    def _prefill_and_score(pref_ids: list[int], sufs: list[list[int]], w_r: Any, b_r: Any, max_bs: int) -> np.ndarray:
        p_len = len(pref_ids)
        with torch.inference_mode():
            pt = torch.tensor([pref_ids], dtype=torch.long, device=device)
            root_kv = backbone(input_ids=pt, use_cache=True).past_key_values
        n_s = len(sufs)
        out_arr = np.empty((n_s, w_r.shape[0]), dtype=np.float32)
        queue = [list(range(i, min(i + max_bs, n_s))) for i in range(0, n_s, max_bs)]
        while queue:
            b = queue.pop(0)
            bsz = len(b)
            s_max = max(len(sufs[i]) for i in b)
            inp = torch.full((bsz, s_max), pad_id, dtype=torch.long)
            mask = torch.zeros((bsz, p_len + s_max), dtype=torch.long)
            mask[:, :p_len] = 1
            last_p = torch.empty((bsz,), dtype=torch.long)
            for bi, ci in enumerate(b):
                sq = sufs[ci]
                ln = len(sq)
                inp[bi, :ln] = torch.tensor(sq, dtype=torch.long)
                mask[bi, p_len : p_len + ln] = 1
                last_p[bi] = ln - 1
            cpos = torch.arange(p_len, p_len + s_max, dtype=torch.long, device=device)
            pids = cpos.unsqueeze(0).expand(bsz, -1)
            b_kv = _repeat_kv(root_kv, bsz)
            try:
                with torch.inference_mode():
                    o = backbone(
                        input_ids=inp.to(device, non_blocking=True),
                        attention_mask=mask.to(device, non_blocking=True),
                        position_ids=pids,
                        cache_position=cpos,
                        past_key_values=b_kv,
                        use_cache=True,
                    )
                    hl = o.last_hidden_state[torch.arange(bsz, device=device), last_p.to(device, non_blocking=True), :]
                    vals = F.linear(hl.to(dtype=torch.float32), w_r, b_r).cpu().numpy().astype(np.float32)
                for bi, ci in enumerate(b):
                    out_arr[ci] = vals[bi]
                del o, b_kv
            except RuntimeError as exc:
                del b_kv
                if "out of memory" in str(exc).lower() and bsz > 1:
                    torch.cuda.empty_cache()
                    mid = bsz // 2
                    queue.insert(0, b[mid:])
                    queue.insert(0, b[:mid])
                    continue
                raise
        del root_kv
        return out_arr

    ids_abc = [tok.encode(ch, add_special_tokens=False)[0] for ch in ("A", "B", "C")]
    w_abc, b_abc = extract_head_rows(model, ids_abc, device)
    w_ab, b_ab = extract_head_rows(model, ids_abc[:2], device)

    # Step B: D3 shared-doc-KV
    d3_ckpt = args.checkpoint_dir / "d3.npz"
    if d3_ckpt.is_file():
        z = np.load(d3_ckpt, allow_pickle=False)
        d3_logits, d3_offsets = z["d3_logits"], z["d3_offsets"]
        d3_wall = 0.0
        print("[RESUME] Loaded D3 checkpoint", flush=True)
    else:
        t0 = time.monotonic()
        q_suf_cache = {
            qid: [tok.encode(f"Statement:\n{st}\n\nAnswer:{ASSISTANT_SUFFIX}", add_special_tokens=False) for st in dec["unique_statements"]]
            for qid, dec in decomposed.items()
        }
        total_cl = sum(len(decomposed[p["qid"]]["unique_statements"]) for p in pairs)
        d3_logits = np.empty((total_cl, 3), dtype=np.float32)
        d3_offsets = np.zeros((len(pairs) + 1,), dtype=np.int32)
        cur = 0
        trunc_d3 = 0
        parity_d3 = 0.0
        for pi, p in enumerate(pairs):
            pref = f"<|im_start|>system\n{SYS_D3_IR}<|im_end|>\n<|im_start|>user\nDocument:\n{docs[p['pid']]}\n\n"
            p_ids = tok.encode(pref, add_special_tokens=False)
            if len(p_ids) > args.max_seq_len - 256:
                p_ids = p_ids[: args.max_seq_len - 256]
                trunc_d3 += 1
            sufs = q_suf_cache[p["qid"]]
            vals = _prefill_and_score(p_ids, sufs, w_abc, b_abc, args.decomp_max_bs)
            if pi < 2 and len(sufs) >= 2:
                for ci in (0, len(sufs) - 1):
                    with torch.inference_mode():
                        ft = torch.tensor([p_ids + sufs[ci]], dtype=torch.long, device=device)
                        fh = backbone(input_ids=ft, use_cache=False).last_hidden_state[:, -1, :]
                        ref = F.linear(fh.to(dtype=torch.float32), w_abc, b_abc)[0].cpu().numpy()
                    parity_d3 = max(parity_d3, float(np.max(np.abs(ref - vals[ci]))))
            d3_logits[cur : cur + len(sufs)] = vals
            cur += len(sufs)
            d3_offsets[pi + 1] = cur
            if (pi + 1) % 400 == 0 or (pi + 1) == len(pairs):
                el = time.monotonic() - t0
                print(f"[D3] {pi+1}/{len(pairs)} ({(pi+1)/el:.1f} pairs/s, ETA {(len(pairs)-pi-1)/((pi+1)/el):.0f}s)", flush=True)
        d3_wall = round(time.monotonic() - t0, 2)
        np.savez_compressed(d3_ckpt, d3_logits=d3_logits, d3_offsets=d3_offsets)
        print(f"[D3] DONE in {d3_wall}s | clauses={total_cl} | trunc={trunc_d3} | parity={parity_d3:.4f}", flush=True)

    # Step C: H2 shared-doc-KV (og + changed in B=2)
    h2_ckpt = args.checkpoint_dir / "h2.npz"
    if h2_ckpt.is_file():
        h2_logits = np.load(h2_ckpt, allow_pickle=False)["h2_logits"]
        h2_wall = 0.0
        print("[RESUME] Loaded H2 checkpoint", flush=True)
    else:
        t0 = time.monotonic()
        q_h2_cache = {
            qid: [
                tok.encode(f"Query: {q['query_text']}\n\nRelevance Instruction:\n{q['instruction_og']}\n\nAnswer:{ASSISTANT_SUFFIX}", add_special_tokens=False),
                tok.encode(f"Query: {q['query_text']}\n\nRelevance Instruction:\n{q['instruction_changed']}\n\nAnswer:{ASSISTANT_SUFFIX}", add_special_tokens=False),
            ]
            for qid, q in queries.items()
        }
        h2_logits = np.empty((len(pairs), 2, 2), dtype=np.float32)  # [N, (og=0, ch=1), (A=0, B=1)]
        trunc_h2 = 0
        for pi, p in enumerate(pairs):
            pref = f"<|im_start|>system\n{SYS_H2_IR}<|im_end|>\n<|im_start|>user\nDocument:\n{docs[p['pid']]}\n\n"
            p_ids = tok.encode(pref, add_special_tokens=False)
            if len(p_ids) > args.max_seq_len - 512:
                p_ids = p_ids[: args.max_seq_len - 512]
                trunc_h2 += 1
            h2_logits[pi] = _prefill_and_score(p_ids, q_h2_cache[p["qid"]], w_ab, b_ab, 2)
            if (pi + 1) % 400 == 0 or (pi + 1) == len(pairs):
                el = time.monotonic() - t0
                print(f"[H2] {pi+1}/{len(pairs)} ({(pi+1)/el:.1f} pairs/s, ETA {(len(pairs)-pi-1)/((pi+1)/el):.0f}s)", flush=True)
        h2_wall = round(time.monotonic() - t0, 2)
        np.savez_compressed(h2_ckpt, h2_logits=h2_logits)
        print(f"[H2] DONE in {h2_wall}s | trunc={trunc_h2}", flush=True)

    npz_buf = io.BytesIO()
    np.savez_compressed(
        npz_buf,
        s3_idx=np.array([int(p["s3_idx"]) for p in pairs], dtype=np.int32),
        d3_logits=d3_logits,
        d3_offsets=d3_offsets,
        h2_logits=h2_logits,
    )
    npz_bytes = npz_buf.getvalue()
    npz_sha = sha256_bytes(npz_bytes)
    result = {
        "schema_version": "AnchorAS3FollowIRLLMResult@v1",
        "mode": "llm",
        "input_bundle_sha256": args.bundle_sha256,
        "blind_input_sha256": blind_sha,
        "n_pairs": len(pairs),
        "hardware_provenance": {"device": f"{device}:{gpu_name}", "gpu_name": gpu_name, "vram_gb": vram_gb, "dtype": str(dtype), "tf32_enabled": False},
        "model_revisions": {args.model_id: rev},
        "decomp_fallbacks": fallbacks,
        "decomposed_queries": decomposed,
        "runs": {"D3_wall_sec": d3_wall, "H2_wall_sec": h2_wall, "total_clauses": int(d3_logits.shape[0])},
        "scores_npz_sha256": npz_sha,
        "scores_npz_b64": base64.b64encode(npz_bytes).decode("ascii"),
        "total_wall_sec": round(time.monotonic() - t_all, 2),
    }
    res_path = args.out_dir / args.result_filename
    res_path.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(f"[DONE] LLM mode finished in {result['total_wall_sec']}s -> {res_path}", flush=True)


def run_reranker(args: argparse.Namespace) -> None:
    os.environ.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")
    import torch
    import torch.nn.functional as F
    from transformers import AutoModelForCausalLM, AutoTokenizer  # type: ignore

    torch.backends.cuda.matmul.allow_tf32 = False
    torch.backends.cudnn.allow_tf32 = False
    device = "cuda" if torch.cuda.is_available() else "cpu"
    dtype = torch.bfloat16 if device == "cuda" else torch.float32
    gpu_name = torch.cuda.get_device_name(0) if device == "cuda" else "cpu"

    blind_bytes = (args.bundle_dir / "blind_s3_input.json").read_bytes()
    blind_sha = sha256_bytes(blind_bytes)
    payload = json.loads(blind_bytes.decode("utf-8"))
    queries, docs = payload["queries"], payload["docs"]
    pairs = payload["pairs"][: args.max_pairs] if args.max_pairs > 0 else payload["pairs"]
    args.out_dir.mkdir(parents=True, exist_ok=True)
    args.checkpoint_dir.mkdir(parents=True, exist_ok=True)

    t_all = time.monotonic()
    tok = AutoTokenizer.from_pretrained(args.model_id, padding_side="right")
    model = _load_pretrained_with_dtype(
        AutoModelForCausalLM, args.model_id, dtype, attn_implementation="sdpa" if device == "cuda" else "eager"
    ).to(device)
    model.eval()
    rev = resolve_hf_commit_sha(args.model_id, model)
    backbone = getattr(model, "model", None) or getattr(model, "transformer", None)
    id_no = tok.convert_tokens_to_ids("no")
    id_yes = tok.convert_tokens_to_ids("yes")
    w_two, b_two = extract_head_rows(model, [id_no, id_yes], device)
    pad_id = tok.pad_token_id if tok.pad_token_id is not None else (tok.eos_token_id or 0)
    suf_ids = tok.encode(ASSISTANT_SUFFIX, add_special_tokens=False)

    # Group pairs by qid and share [prefix + <Instruct> + <Query> + <Document>: ] KV cache across docs!
    by_q: dict[str, list[dict[str, Any]]] = {}
    for p in pairs:
        by_q.setdefault(p["qid"], []).append(p)
    doc_ids_cache = {pid: tok.encode(txt, add_special_tokens=False) for pid, txt in docs.items()}

    scores = np.empty((len(pairs), 2), dtype=np.float32)  # (og=0, ch=1)
    trunc = 0
    for cond_idx, field in ((0, "instruction_og"), (1, "instruction_changed")):
        t0 = time.monotonic()
        done_q = 0
        for qid in sorted(by_q):
            q = queries[qid]
            pref = f"{QWEN_RERANK_PREFIX}<Instruct>: {q[field]}\n<Query>: {q['query_text']}\n<Document>: "
            p_ids = tok.encode(pref, add_special_tokens=False)
            p_len = len(p_ids)
            qpairs = by_q[qid]
            d_budget = args.max_seq_len - p_len - len(suf_ids)
            sufs = []
            for p in qpairs:
                di = doc_ids_cache[p["pid"]]
                if len(di) > d_budget:
                    trunc += 1
                    di = di[:d_budget]
                sufs.append(di + suf_ids)
            # Sort docs by descending length inside topic and batch
            order = sorted(range(len(sufs)), key=lambda i: -len(sufs[i]))
            batches: list[list[int]] = []
            cur: list[int] = []; cmax = 0
            for i in order:
                ln = len(sufs[i])
                if not cur or (len(cur) < 8 and (p_len + max(cmax, ln)) * (len(cur) + 1) <= 8192):
                    cur.append(i); cmax = max(cmax, ln)
                else:
                    batches.append(cur); cur = [i]; cmax = ln
            if cur: batches.append(cur)

            with torch.inference_mode():
                root_kv = backbone(input_ids=torch.tensor([p_ids], dtype=torch.long, device=device), use_cache=True).past_key_values
            queue = list(batches)
            while queue:
                b = queue.pop(0)
                bsz = len(b)
                s_max = max(len(sufs[i]) for i in b)
                inp = torch.full((bsz, s_max), pad_id, dtype=torch.long)
                mask = torch.zeros((bsz, p_len + s_max), dtype=torch.long)
                mask[:, :p_len] = 1
                last_p = torch.empty((bsz,), dtype=torch.long)
                for bi, ci in enumerate(b):
                    sq = sufs[ci]; ln = len(sq)
                    inp[bi, :ln] = torch.tensor(sq, dtype=torch.long)
                    mask[bi, p_len : p_len + ln] = 1
                    last_p[bi] = ln - 1
                cpos = torch.arange(p_len, p_len + s_max, dtype=torch.long, device=device)
                pids = cpos.unsqueeze(0).expand(bsz, -1)
                b_kv = _repeat_kv(root_kv, bsz)
                try:
                    with torch.inference_mode():
                        o = backbone(input_ids=inp.to(device), attention_mask=mask.to(device), position_ids=pids, cache_position=cpos, past_key_values=b_kv, use_cache=True)
                        hl = o.last_hidden_state[torch.arange(bsz, device=device), last_p.to(device), :]
                        l2 = F.linear(hl.to(dtype=torch.float32), w_two, b_two)
                        diffs = (l2[:, 1] - l2[:, 0]).cpu().numpy().astype(np.float32)
                    for bi, ci in enumerate(b):
                        scores[qpairs[ci]["s3_idx"], cond_idx] = diffs[bi]
                    del o, b_kv
                except RuntimeError as exc:
                    del b_kv
                    if "out of memory" in str(exc).lower() and bsz > 1:
                        torch.cuda.empty_cache()
                        mid = bsz // 2
                        queue.insert(0, b[mid:]); queue.insert(0, b[:mid])
                        continue
                    raise
            del root_kv
            done_q += 1
            if done_q % 20 == 0 or done_q == len(by_q):
                el = time.monotonic() - t0
                print(f"[RERANK-{field}] {done_q}/{len(by_q)} topics ({el:.1f}s)", flush=True)

    npz_buf = io.BytesIO()
    np.savez_compressed(npz_buf, s3_idx=np.array([int(p["s3_idx"]) for p in pairs], dtype=np.int32), rerank_diff=scores)
    npz_bytes = npz_buf.getvalue()
    result = {
        "schema_version": "AnchorAS3FollowIRRerankResult@v1",
        "mode": "reranker",
        "input_bundle_sha256": args.bundle_sha256,
        "blind_input_sha256": blind_sha,
        "n_pairs": len(pairs),
        "n_truncated": trunc,
        "hardware_provenance": {"device": f"{device}:{gpu_name}", "gpu_name": gpu_name, "dtype": str(dtype), "tf32_enabled": False},
        "model_revisions": {args.model_id: rev},
        "scores_npz_sha256": sha256_bytes(npz_bytes),
        "scores_npz_b64": base64.b64encode(npz_bytes).decode("ascii"),
        "total_wall_sec": round(time.monotonic() - t_all, 2),
    }
    res_path = args.out_dir / args.result_filename
    res_path.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(f"[DONE] Reranker finished in {result['total_wall_sec']}s -> {res_path}", flush=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode", choices=["llm", "reranker"], default="llm")
    parser.add_argument("--bundle-dir", type=Path, required=True)
    parser.add_argument("--bundle-sha256", type=str, required=True)
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--checkpoint-dir", type=Path, default=Path("./ckpt"))
    parser.add_argument("--result-filename", type=str, default="anchor_a_s3_result.json")
    parser.add_argument("--model-id", type=str, default="Qwen/Qwen3-4B")
    parser.add_argument("--max-seq-len", type=int, default=8192)
    parser.add_argument("--decomp-max-bs", type=int, default=12)
    parser.add_argument("--max-pairs", type=int, default=0)
    args = parser.parse_args()
    if args.mode == "llm":
        run_shared_doc_kv_llm(args)
    else:
        run_reranker(args)


if __name__ == "__main__":
    main()
