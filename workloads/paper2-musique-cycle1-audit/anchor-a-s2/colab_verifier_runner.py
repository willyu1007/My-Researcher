#!/usr/bin/env python3
"""Standalone Google Colab L4 GPU runner for Paper 2 Anchor-A Stage 2 (same-4B-scale verifier).

Strictly double-blind clean: zero personal paths, zero labels/grades, zero credentials.
Runs 4 exact single-token logit passes on ONE loaded `Qwen/Qwen3-4B` (BF16, TF32 off,
`enable_thinking=False` / `<think>\n\n</think>\n\n`, FP32 3-row lm_head):
  1. D3: Decomposed clause-anchored 3-way {A: True, B: False, C: Unknown} (shared prefix KV)
  2. D2: Decomposed clause-anchored forced-binary {A: True, B: False} (shared prefix KV)
  3. H3: Holistic trial-level 3-way {A: Eligible, B: Ineligible, C: Unknown}
  4. H2: Holistic trial-level forced-binary {A: Eligible, B: Ineligible}

Also records content-free calibration logits ("N/A" inputs) for all 4 passes (0 labels),
and runs an early + final parity check against exact batch_size=1 unpadded full-sequence
(no-cache) forward passes.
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
import time
from pathlib import Path
from typing import Any

import numpy as np

DEFAULT_MODEL_ID = "Qwen/Qwen3-4B"

SYS_D3 = (
    "You are a clinical trial eligibility verifier. Given a patient note, a brief trial "
    "title/condition header, and ONE single criterion statement, determine strictly whether "
    "the statement is TRUE for the patient, FALSE for the patient, or UNKNOWN (not mentioned / "
    "insufficient information).\n"
    "Rules:\n"
    "- Answer A if the patient clearly satisfies or has the condition/attribute stated "
    "(even for a disqualifying condition such as \"History of diabetes\": if the patient has "
    "diabetes, answer A because the statement is TRUE of the patient).\n"
    "- Answer B if the patient clearly does NOT satisfy or explicitly contradicts the statement "
    "(e.g., wrong age/sex, or \"No prior chemotherapy\" when the patient had chemotherapy).\n"
    "- Answer C if the patient note does not state enough information to tell (do not guess "
    "unmentioned lab values, allergies, imaging, or consent).\n"
    "Output ONLY a single uppercase letter: A, B, or C."
)

SYS_D3_V2 = (
    "You are a clinical trial eligibility verifier. Given a patient note, a brief trial "
    "title/condition header, and ONE single criterion statement, determine strictly whether "
    "the statement is TRUE for the patient, FALSE for the patient, or UNKNOWN (not mentioned / "
    "insufficient information).\n"
    "Rules:\n"
    "- Answer A if the patient clearly satisfies or has the condition/attribute stated "
    "(even for a disqualifying condition such as \"History of diabetes\": if the patient has "
    "diabetes, answer A because the statement is TRUE of the patient).\n"
    "- Answer B if the patient clearly does NOT satisfy or explicitly contradicts the statement "
    "(e.g., wrong age or sex).\n"
    "- Answer C if the patient note does not state enough information to tell (do not guess "
    "unmentioned lab values, allergies, imaging, or consent).\n"
    "- Negation & exceptions: For negated statements (\"No X\", \"Not Y\", \"Without Z\"), "
    "answer A if the patient does NOT have X, B ONLY if the patient clearly HAS X, and C if unstated. "
    "Respect explicit exceptions (\"except ...\", \"other than ...\", \"... are allowed\").\n"
    "- Temporal tense: Strictly distinguish PRIOR/COMPLETED treatment (e.g., \"s/p\", \"history of\") "
    "from CURRENT/CONCURRENT ongoing treatment.\n"
    "- Target-disease guard: Do NOT count the trial's own primary target disease (shown in Trial Context) "
    "as matching a generic catch-all phrase like \"serious/severe/uncontrolled medical illness\"; "
    "only count a separate comorbid illness.\n"
    "Output ONLY a single uppercase letter: A, B, or C."
)

SYS_D2 = (
    "You are a clinical trial eligibility verifier. Given a patient note, a brief trial "
    "title/condition header, and ONE single criterion statement, determine whether the "
    "statement is TRUE for the patient or FALSE for the patient.\n"
    "Rules:\n"
    "- Answer A if the patient satisfies or has the condition/attribute stated "
    "(even for a disqualifying condition such as \"History of diabetes\": if the patient has "
    "diabetes, answer A because the statement is TRUE of the patient).\n"
    "- Answer B if the patient does NOT satisfy or contradicts the statement.\n"
    "Output ONLY a single uppercase letter: A or B."
)

SYS_H3 = (
    "You are a clinical trial eligibility verifier. Given a patient note and a clinical trial "
    "description with its full eligibility criteria, decide whether the patient is ELIGIBLE "
    "(matches the target condition and satisfies criteria without violating any exclusion), "
    "INELIGIBLE (wrong condition or violates any inclusion/exclusion criterion), or UNKNOWN "
    "(insufficient information to determine eligibility).\n"
    "Output ONLY a single uppercase letter: A (Eligible), B (Ineligible), or C (Unknown)."
)

SYS_H2 = (
    "You are a clinical trial eligibility verifier. Given a patient note and a clinical trial "
    "description with its full eligibility criteria, decide whether the patient is ELIGIBLE "
    "(matches the target condition and satisfies criteria without violating any exclusion) or "
    "INELIGIBLE (wrong condition or violates any inclusion/exclusion criterion).\n"
    "Output ONLY a single uppercase letter: A (Eligible) or B (Ineligible)."
)

ASSISTANT_SUFFIX = "<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n"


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
    try:
        from huggingface_hub import HfApi  # type: ignore

        info = HfApi().model_info(repo_id)
        if isinstance(info.sha, str) and len(info.sha) == 40:
            return info.sha
    except Exception:
        pass
    raise RuntimeError(f"Could not resolve 40-char HF commit SHA for {repo_id}")


def resolve_single_token_ids(tokenizer: Any, letters: tuple[str, ...]) -> list[int]:
    ids: list[int] = []
    for ch in letters:
        enc = tokenizer.encode(ch, add_special_tokens=False)
        if len(enc) != 1 or tokenizer.decode(enc) != ch:
            raise RuntimeError(f"Letter {ch!r} is not a single reversible token: enc={enc}")
        ids.append(int(enc[0]))
    return ids


def extract_head_rows(model: Any, token_ids: list[int], device: str) -> tuple[Any, Any]:
    import torch

    lm_head = model.get_output_embeddings()
    if lm_head is None:
        raise RuntimeError("Model missing output embeddings / lm_head")
    idx_t = torch.tensor(token_ids, dtype=torch.long, device=lm_head.weight.device)
    w = lm_head.weight.index_select(0, idx_t).detach().to(device=device, dtype=torch.float32)
    b = (
        lm_head.bias.index_select(0, idx_t).detach().to(device=device, dtype=torch.float32)
        if getattr(lm_head, "bias", None) is not None
        else None
    )
    return w, b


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


def build_length_buckets(lengths: list[int], max_tokens: int, max_bs: int, prefix_len: int = 0) -> list[list[int]]:
    order = sorted(range(len(lengths)), key=lambda i: (-lengths[i], i))
    batches: list[list[int]] = []
    cur: list[int] = []
    cur_max = 0
    for idx in order:
        ln = max(1, lengths[idx])
        if not cur:
            cur = [idx]
            cur_max = ln
        elif len(cur) < max_bs and (prefix_len + max(cur_max, ln)) * (len(cur) + 1) <= max_tokens:
            cur.append(idx)
            cur_max = max(cur_max, ln)
        else:
            batches.append(cur)
            cur = [idx]
            cur_max = ln
    if cur:
        batches.append(cur)
    return batches


def format_holistic_prompt(sys_prompt: str, query: str, content_text: str, elig_text: str) -> tuple[str, str]:
    head = f"<|im_start|>system\n{sys_prompt}<|im_end|>\n<|im_start|>user\n"
    full_doc = f"{content_text}\n\n{elig_text}".strip()
    body = f"Patient Note:\n{query}\n\nClinical Trial:\n{full_doc}\n\nAnswer:"
    return head, body


def format_decomposed_prefix(sys_prompt: str, query: str, brief_header: str) -> str:
    return (
        f"<|im_start|>system\n{sys_prompt}<|im_end|>\n<|im_start|>user\n"
        f"Patient Note:\n{query}\n\n"
        f"Trial Context:\n{brief_header}\n\n"
    )


def format_decomposed_suffix(clause_text: str) -> str:
    return f"Criterion Statement:\n{clause_text}\n\nAnswer:{ASSISTANT_SUFFIX}"


def score_decomposed_pass(
    model: Any,
    tokenizer: Any,
    sys_prompt: str,
    letters: tuple[str, ...],
    queries: dict[str, str],
    docs: dict[str, dict[str, Any]],
    pairs: list[dict[str, Any]],
    *,
    max_seq_len: int,
    max_tokens_per_batch: int,
    max_batch_size: int,
    device: str,
    run_label: str,
) -> tuple[np.ndarray, np.ndarray, list[float], dict[str, Any]]:
    import torch
    import torch.nn.functional as F

    t0 = time.monotonic()
    tok_ids = resolve_single_token_ids(tokenizer, letters)
    w_rows, b_rows = extract_head_rows(model, tok_ids, device)
    backbone = getattr(model, "model", None) or getattr(model, "transformer", None)
    if backbone is None:
        raise RuntimeError("Decomposed shared-KV pass requires model.model / model.transformer backbone")
    pad_id = tokenizer.pad_token_id if tokenizer.pad_token_id is not None else (tokenizer.eos_token_id or 0)

    # Pre-tokenize clause suffixes once per unique doc
    doc_suffix_cache: dict[str, list[list[int]]] = {}
    for nid, d in docs.items():
        doc_suffix_cache[nid] = [
            tokenizer.encode(format_decomposed_suffix(cl["text"]), add_special_tokens=False)
            for cl in d["clauses"]
        ]

    # Content-free calibration probe
    cal_ids = tokenizer.encode(
        format_decomposed_prefix(sys_prompt, "N/A", "N/A") + format_decomposed_suffix("N/A"),
        add_special_tokens=False,
    )
    with torch.inference_mode():
        ct = torch.tensor([cal_ids], dtype=torch.long, device=device)
        ch = backbone(input_ids=ct, use_cache=False).last_hidden_state[:, -1, :]
        cal_logits = F.linear(ch.to(dtype=torch.float32), w_rows, b_rows)[0].cpu().tolist()

    total_clauses = sum(int(p["n_clauses"]) for p in pairs)
    k_cls = len(letters)
    logits_out = np.empty((total_clauses, k_cls), dtype=np.float32)
    offsets = np.zeros((len(pairs) + 1,), dtype=np.int32)

    oom_splits = 0
    n_truncated = 0
    total_prefill_toks = 0
    total_suffix_toks = 0
    max_parity_diff = 0.0
    parity_checks_done = 0
    cursor = 0

    for pi, p in enumerate(pairs):
        qtxt = queries[str(p["qid"])]
        nid = p["nct_id"]
        d = docs[nid]
        pref_ids = tokenizer.encode(format_decomposed_prefix(sys_prompt, qtxt, d["brief_header"]), add_special_tokens=False)
        if len(pref_ids) > max_seq_len - 128:
            pref_ids = pref_ids[: max_seq_len - 128]
            n_truncated += 1
        p_len = len(pref_ids)
        total_prefill_toks += p_len

        raw_sufs = doc_suffix_cache[nid]
        s_budget = max_seq_len - p_len
        sufs: list[list[int]] = []
        for s in raw_sufs:
            if len(s) > s_budget:
                n_truncated += 1
                sufs.append(s[: max(16, s_budget - 12)] + s[-12:])
            else:
                sufs.append(s)
        s_lens = [len(s) for s in sufs]
        total_suffix_toks += sum(s_lens)
        n_cl = len(sufs)

        with torch.inference_mode():
            pref_t = torch.tensor([pref_ids], dtype=torch.long, device=device)
            pref_out = backbone(input_ids=pref_t, use_cache=True)
            root_kv = pref_out.past_key_values

        def _run_suf_batch(idxs: list[int]) -> np.ndarray:
            bsz = len(idxs)
            s_max = max(s_lens[i] for i in idxs)
            inp = torch.full((bsz, s_max), pad_id, dtype=torch.long)
            mask = torch.zeros((bsz, p_len + s_max), dtype=torch.long)
            mask[:, :p_len] = 1
            last_pos = torch.empty((bsz,), dtype=torch.long)
            for bi, ci in enumerate(idxs):
                seq = sufs[ci]
                ln = len(seq)
                inp[bi, :ln] = torch.tensor(seq, dtype=torch.long)
                mask[bi, p_len : p_len + ln] = 1
                last_pos[bi] = ln - 1
            inp_d = inp.to(device, non_blocking=True)
            mask_d = mask.to(device, non_blocking=True)
            last_d = last_pos.to(device, non_blocking=True)
            cache_pos = torch.arange(p_len, p_len + s_max, dtype=torch.long, device=device)
            pos_ids = cache_pos.unsqueeze(0).expand(bsz, -1)
            b_kv = _repeat_kv(root_kv, bsz)
            with torch.inference_mode():
                try:
                    out = backbone(
                        input_ids=inp_d,
                        attention_mask=mask_d,
                        position_ids=pos_ids,
                        cache_position=cache_pos,
                        past_key_values=b_kv,
                        use_cache=True,
                    )
                except TypeError:
                    # Fallback for custom/older backbones without cache_position kwarg
                    out = backbone(
                        input_ids=inp_d,
                        attention_mask=mask_d,
                        past_key_values=b_kv,
                        use_cache=True,
                    )
                h_last = out.last_hidden_state[torch.arange(bsz, device=device), last_d, :]
                l_out = F.linear(h_last.to(dtype=torch.float32), w_rows, b_rows).cpu().numpy().astype(np.float32)
            del b_kv, out
            return l_out

        batches = build_length_buckets(s_lens, max_tokens_per_batch, max_batch_size, prefix_len=p_len)
        queue: list[list[int]] = list(batches)
        pair_logits = np.empty((n_cl, k_cls), dtype=np.float32)
        while queue:
            b = queue.pop(0)
            try:
                vals = _run_suf_batch(b)
            except RuntimeError as exc:
                if "out of memory" in str(exc).lower() and len(b) > 1:
                    if torch.cuda.is_available():
                        torch.cuda.empty_cache()
                    mid = len(b) // 2
                    queue.insert(0, b[mid:])
                    queue.insert(0, b[:mid])
                    oom_splits += 1
                    continue
                raise
            for bi, ci in enumerate(b):
                pair_logits[ci] = vals[bi]

        del root_kv

        # Early parity check against exact bs=1 full-sequence no-cache forward on first 2 multi-clause trials
        if parity_checks_done < 4 and n_cl >= 2:
            for ci in (0, n_cl - 1):
                if parity_checks_done >= 4:
                    break
                full_t = torch.tensor([pref_ids + sufs[ci]], dtype=torch.long, device=device)
                with torch.inference_mode():
                    fh = backbone(input_ids=full_t, use_cache=False).last_hidden_state[:, -1, :]
                    ref = F.linear(fh.to(dtype=torch.float32), w_rows, b_rows)[0].cpu().numpy()
                diff = float(np.max(np.abs(ref - pair_logits[ci])))
                max_parity_diff = max(max_parity_diff, diff)
                parity_checks_done += 1
            if parity_checks_done >= 4:
                print(f"[{run_label}] Early shared-KV parity_diff={max_parity_diff:.6f} (n={parity_checks_done})", flush=True)
                tol = 1.0 if device == "cuda" else 1e-4
                if max_parity_diff > tol:
                    raise RuntimeError(f"[{run_label}] Shared-KV parity FAILED: {max_parity_diff} > {tol}")

        logits_out[cursor : cursor + n_cl] = pair_logits
        cursor += n_cl
        offsets[pi + 1] = cursor

        if (pi + 1) == len(pairs) or (pi + 1) % 200 == 0:
            el = time.monotonic() - t0
            rate = (pi + 1) / max(el, 1e-6)
            eta = (len(pairs) - (pi + 1)) / max(rate, 1e-6)
            print(f"[{run_label}] {pi+1}/{len(pairs)} pairs | {cursor}/{total_clauses} clauses ({rate:.1f} pairs/s, ETA {eta:.0f}s, oom={oom_splits})", flush=True)

    if cursor != total_clauses or not np.all(np.isfinite(logits_out)):
        raise RuntimeError(f"[{run_label}] Output mismatch or non-finite values!")

    wall = time.monotonic() - t0
    meta = {
        "run_label": run_label,
        "letters": list(letters),
        "token_ids": tok_ids,
        "n_pairs": len(pairs),
        "total_clauses": total_clauses,
        "n_truncated": n_truncated,
        "total_prefill_tokens": total_prefill_toks,
        "total_suffix_tokens": total_suffix_toks,
        "oom_split_events": oom_splits,
        "parity_max_abs_diff_vs_bs1_nocache": round(max_parity_diff, 6),
        "calibration_logits_na": [round(float(x), 6) for x in cal_logits],
        "wall_sec": round(wall, 2),
    }
    print(f"[{run_label}] DONE in {wall:.1f}s | parity={max_parity_diff:.6f} | trunc={n_truncated} | cal={meta['calibration_logits_na']}", flush=True)
    return logits_out, offsets, cal_logits, meta


def score_holistic_pass(
    model: Any,
    tokenizer: Any,
    sys_prompt: str,
    letters: tuple[str, ...],
    queries: dict[str, str],
    docs: dict[str, dict[str, Any]],
    pairs: list[dict[str, Any]],
    *,
    max_seq_len: int,
    max_tokens_per_batch: int,
    max_batch_size: int,
    device: str,
    run_label: str,
) -> tuple[np.ndarray, list[float], dict[str, Any]]:
    import torch
    import torch.nn.functional as F

    t0 = time.monotonic()
    tok_ids = resolve_single_token_ids(tokenizer, letters)
    w_rows, b_rows = extract_head_rows(model, tok_ids, device)
    backbone = getattr(model, "model", None) or getattr(model, "transformer", None)
    if backbone is None:
        raise RuntimeError("Holistic pass requires model.model / model.transformer backbone")
    pad_id = tokenizer.pad_token_id if tokenizer.pad_token_id is not None else (tokenizer.eos_token_id or 0)
    suf_ids = tokenizer.encode(ASSISTANT_SUFFIX, add_special_tokens=False)

    # Content-free calibration
    ch_head, ch_body = format_holistic_prompt(sys_prompt, "N/A", "N/A", "N/A")
    cal_ids = tokenizer.encode(ch_head + ch_body, add_special_tokens=False) + suf_ids
    with torch.inference_mode():
        ct = torch.tensor([cal_ids], dtype=torch.long, device=device)
        ch = backbone(input_ids=ct, use_cache=False).last_hidden_state[:, -1, :]
        cal_logits = F.linear(ch.to(dtype=torch.float32), w_rows, b_rows)[0].cpu().tolist()

    encoded: list[list[int]] = []
    n_truncated = 0
    total_toks = 0
    body_budget = max_seq_len - len(suf_ids)
    for p in pairs:
        qtxt = queries[str(p["qid"])]
        d = docs[p["nct_id"]]
        hd, bd = format_holistic_prompt(sys_prompt, qtxt, d["content_text"], d["elig_text"])
        ids = tokenizer.encode(hd + bd, add_special_tokens=False)
        if len(ids) > body_budget:
            n_truncated += 1
            ids = ids[: body_budget]
        seq = ids + suf_ids
        encoded.append(seq)
        total_toks += len(seq)

    lens = [len(s) for s in encoded]
    logits_out = np.empty((len(pairs), len(letters)), dtype=np.float32)

    def _run_batch(idxs: list[int]) -> np.ndarray:
        bsz = len(idxs)
        l_max = max(lens[i] for i in idxs)
        inp = torch.full((bsz, l_max), pad_id, dtype=torch.long)
        mask = torch.zeros((bsz, l_max), dtype=torch.long)
        last_pos = torch.empty((bsz,), dtype=torch.long)
        for bi, pi in enumerate(idxs):
            seq = encoded[pi]
            ln = len(seq)
            inp[bi, :ln] = torch.tensor(seq, dtype=torch.long)
            mask[bi, :ln] = 1
            last_pos[bi] = ln - 1
        with torch.inference_mode():
            h = backbone(input_ids=inp.to(device, non_blocking=True), attention_mask=mask.to(device, non_blocking=True), use_cache=False).last_hidden_state
            h_last = h[torch.arange(bsz, device=device), last_pos.to(device, non_blocking=True), :]
            return F.linear(h_last.to(dtype=torch.float32), w_rows, b_rows).cpu().numpy().astype(np.float32)

    batches = build_length_buckets(lens, max_tokens_per_batch, max_batch_size)
    queue: list[list[int]] = list(batches)
    oom_splits = 0
    done = 0
    t_inf = time.monotonic()
    while queue:
        b = queue.pop(0)
        try:
            vals = _run_batch(b)
        except RuntimeError as exc:
            if "out of memory" in str(exc).lower() and len(b) > 1:
                if torch.cuda.is_available():
                    torch.cuda.empty_cache()
                mid = len(b) // 2
                queue.insert(0, b[mid:])
                queue.insert(0, b[:mid])
                oom_splits += 1
                continue
            raise
        for bi, pi in enumerate(b):
            logits_out[pi] = vals[bi]
        done += len(b)
        if done == len(pairs) or done % 300 < len(b):
            el = time.monotonic() - t_inf
            rate = done / max(el, 1e-6)
            eta = (len(pairs) - done) / max(rate, 1e-6)
            print(f"[{run_label}] {done}/{len(pairs)} ({rate:.1f} pairs/s, ETA {eta:.0f}s, oom={oom_splits})", flush=True)

    check_idxs = sorted(set([0, len(pairs) // 2, len(pairs) - 1]))
    max_parity = 0.0
    for pi in check_idxs:
        with torch.inference_mode():
            ft = torch.tensor([encoded[pi]], dtype=torch.long, device=device)
            fh = backbone(input_ids=ft, use_cache=False).last_hidden_state[:, -1, :]
            ref = F.linear(fh.to(dtype=torch.float32), w_rows, b_rows)[0].cpu().numpy()
        max_parity = max(max_parity, float(np.max(np.abs(ref - logits_out[pi]))))

    if not np.all(np.isfinite(logits_out)):
        raise RuntimeError(f"[{run_label}] Non-finite output!")

    wall = time.monotonic() - t0
    meta = {
        "run_label": run_label,
        "letters": list(letters),
        "token_ids": tok_ids,
        "n_pairs": len(pairs),
        "n_truncated": n_truncated,
        "total_tokens": total_toks,
        "max_raw_len": int(max(lens)),
        "median_raw_len": int(np.median(lens)),
        "oom_split_events": oom_splits,
        "parity_max_abs_diff_vs_bs1": round(max_parity, 6),
        "calibration_logits_na": [round(float(x), 6) for x in cal_logits],
        "wall_sec": round(wall, 2),
    }
    print(f"[{run_label}] DONE in {wall:.1f}s | parity={max_parity:.6f} | trunc={n_truncated} | cal={meta['calibration_logits_na']}", flush=True)
    return logits_out, cal_logits, meta


def save_ckpt(path: Path, arrays: dict[str, np.ndarray], meta: dict[str, Any]) -> None:
    tmp = path.with_suffix(".tmp.npz")
    np.savez_compressed(tmp, **arrays)
    tmp.replace(path)
    path.with_suffix(".meta.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")


def load_ckpt(path: Path) -> tuple[dict[str, np.ndarray], dict[str, Any]] | None:
    mp = path.with_suffix(".meta.json")
    if not path.is_file() or not mp.is_file():
        return None
    npz = np.load(path, allow_pickle=False)
    return {k: npz[k] for k in npz.files}, json.loads(mp.read_text(encoding="utf-8"))


def run_gpu_stage2(args: argparse.Namespace) -> None:
    os.environ.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")
    import torch
    import transformers  # type: ignore
    from transformers import AutoModelForCausalLM, AutoTokenizer  # type: ignore

    torch.backends.cuda.matmul.allow_tf32 = False
    torch.backends.cudnn.allow_tf32 = False

    device = "cuda" if torch.cuda.is_available() else "cpu"
    dtype = torch.bfloat16 if device == "cuda" else torch.float32
    gpu_name = torch.cuda.get_device_name(0) if device == "cuda" else "cpu"
    vram_gb = round(torch.cuda.get_device_properties(0).total_memory / (1024**3), 2) if device == "cuda" else 0.0
    print(
        f"[INIT] model={args.model_id} device={device}:{gpu_name} vram={vram_gb}GiB dtype={dtype} "
        f"torch={torch.__version__} transformers={transformers.__version__}",
        flush=True,
    )

    blind_bytes = (args.bundle_dir / "blind_s2_input.json").read_bytes()
    blind_sha = sha256_bytes(blind_bytes)
    payload = json.loads(blind_bytes.decode("utf-8"))
    queries = payload["queries"]
    docs = payload["docs"]
    pairs = payload["pairs"][: args.max_pairs] if args.max_pairs > 0 else payload["pairs"]

    args.out_dir.mkdir(parents=True, exist_ok=True)
    args.checkpoint_dir.mkdir(parents=True, exist_ok=True)

    t_all = time.monotonic()
    tok = AutoTokenizer.from_pretrained(args.model_id, padding_side="right")
    try:
        tpl_check = tok.apply_chat_template(
            [{"role": "system", "content": "S"}, {"role": "user", "content": "U"}],
            tokenize=False,
            add_generation_prompt=True,
            enable_thinking=False,
        )
        expected_tpl = f"<|im_start|>system\nS<|im_end|>\n<|im_start|>user\nU{ASSISTANT_SUFFIX}"
        print(f"[TEMPLATE] exact_match={tpl_check == expected_tpl} | repr={tpl_check!r}", flush=True)
    except Exception as exc:
        print(f"[TEMPLATE] check note: {exc}", flush=True)

    t_ld = time.monotonic()
    model = _load_pretrained_with_dtype(
        AutoModelForCausalLM,
        args.model_id,
        dtype,
        attn_implementation="sdpa" if device == "cuda" else "eager",
    ).to(device)
    model.eval()
    rev = resolve_hf_commit_sha(args.model_id, model)
    print(f"[LOAD] {args.model_id}@{rev[:12]} loaded in {time.monotonic()-t_ld:.1f}s", flush=True)

    all_arrays: dict[str, np.ndarray] = {"s2_idx": np.array([int(p["s2_idx"]) for p in pairs], dtype=np.int32)}
    runs_meta: dict[str, Any] = {}
    selected_passes = [x.strip() for x in args.passes.split(",") if x.strip()]

    pass_specs = {
        "D3": ("decomposed", SYS_D3, ("A", "B", "C")),
        "D3_V2": ("decomposed", SYS_D3_V2, ("A", "B", "C")),
        "D2": ("decomposed", SYS_D2, ("A", "B")),
        "H3": ("holistic", SYS_H3, ("A", "B", "C")),
        "H2": ("holistic", SYS_H2, ("A", "B")),
    }

    for pname in selected_passes:
        kind, sys_p, letters = pass_specs[pname]
        ck = args.checkpoint_dir / f"{pname}.npz"
        loaded = load_ckpt(ck)
        if loaded is not None:
            print(f"[RESUME] Loaded checkpoint for {pname}", flush=True)
            all_arrays.update(loaded[0])
            runs_meta[pname] = loaded[1]
            continue
        if kind == "decomposed":
            l_arr, offs, cal, meta = score_decomposed_pass(
                model, tok, sys_p, letters, queries, docs, pairs,
                max_seq_len=args.max_seq_len,
                max_tokens_per_batch=args.decomp_max_tokens,
                max_batch_size=args.decomp_max_bs,
                device=device,
                run_label=pname,
            )
            arrs = {f"{pname}_logits": l_arr, f"{pname}_offsets": offs}
        else:
            l_arr, cal, meta = score_holistic_pass(
                model, tok, sys_p, letters, queries, docs, pairs,
                max_seq_len=args.max_seq_len,
                max_tokens_per_batch=args.holistic_max_tokens,
                max_batch_size=args.holistic_max_bs,
                device=device,
                run_label=pname,
            )
            arrs = {f"{pname}_logits": l_arr}
        meta["model_id"] = args.model_id
        meta["model_revision"] = rev
        save_ckpt(ck, arrs, meta)
        all_arrays.update(arrs)
        runs_meta[pname] = meta

    del model, tok
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()

    npz_buf = io.BytesIO()
    np.savez_compressed(npz_buf, **all_arrays)
    npz_bytes = npz_buf.getvalue()
    npz_sha = sha256_bytes(npz_bytes)
    (args.out_dir / "scores_s2.npz").write_bytes(npz_bytes)

    result = {
        "schema_version": "AnchorAS2ColabRunResult@v1",
        "input_bundle_sha256": args.bundle_sha256,
        "blind_input_sha256": blind_sha,
        "n_pairs": len(pairs),
        "passes": selected_passes,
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
        "model_revisions": {args.model_id: rev},
        "runs": runs_meta,
        "scores_npz_sha256": npz_sha,
        "scores_npz_bytes": len(npz_bytes),
        "scores_npz_b64": base64.b64encode(npz_bytes).decode("ascii"),
        "total_wall_sec": round(time.monotonic() - t_all, 2),
    }
    res_path = args.out_dir / args.result_filename
    res_path.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(f"[DONE] Passes {selected_passes} finished in {result['total_wall_sec']}s -> {res_path} (npz={len(npz_bytes)}B)", flush=True)


def run_local_smoke_test(out_dir: Path) -> None:
    """Zero-download FP32 CPU test verifying exact shared-KV right-padded parity (<1e-5)."""
    import torch
    import torch.nn as nn

    torch.manual_seed(42)

    class TinyCausalAttnBackbone(nn.Module):
        def __init__(self, vocab: int = 40, dim: int = 16):
            super().__init__()
            self.emb = nn.Embedding(vocab, dim)
            self.q_proj = nn.Linear(dim, dim, bias=False)
            self.k_proj = nn.Linear(dim, dim, bias=False)
            self.v_proj = nn.Linear(dim, dim, bias=False)
            self.o_proj = nn.Linear(dim, dim, bias=False)

        def forward(self, input_ids, attention_mask=None, past_key_values=None, use_cache=False, **kwargs):
            x = self.emb(input_ids)
            q, k, v = self.q_proj(x), self.k_proj(x), self.v_proj(x)
            if past_key_values is not None:
                pk, pv = past_key_values
                k = torch.cat([pk, k], dim=1)
                v = torch.cat([pv, v], dim=1)
            scores = torch.matmul(q, k.transpose(-2, -1)) / (q.shape[-1] ** 0.5)
            lq, lk = q.shape[1], k.shape[1]
            past_len = lk - lq
            q_pos = torch.arange(past_len, lk, device=x.device).unsqueeze(1)
            k_pos = torch.arange(lk, device=x.device).unsqueeze(0)
            causal = k_pos <= q_pos
            if attention_mask is not None:
                causal = causal.unsqueeze(0) & (attention_mask.unsqueeze(1) > 0)
            scores = scores.masked_fill(~causal, float("-inf"))
            attn = torch.softmax(scores, dim=-1)
            h = self.o_proj(torch.matmul(attn, v))
            return type("BOut", (), {"last_hidden_state": h, "past_key_values": (k, v) if use_cache else None})()

    class TinyLM(nn.Module):
        def __init__(self):
            super().__init__()
            self.model = TinyCausalAttnBackbone()
            self.lm_head = nn.Linear(16, 40, bias=False)

        def get_output_embeddings(self):
            return self.lm_head

    class TinyTok:
        pad_token_id = 0
        eos_token_id = 1
        _v = {"A": 2, "B": 3, "C": 4}

        def encode(self, text: str, add_special_tokens: bool = False) -> list[int]:
            if text in self._v:
                return [self._v[text]]
            return [5 + (ord(c) % 34) for c in text[:250]] or [5]

        def decode(self, ids: list[int]) -> str:
            return {2: "A", 3: "B", 4: "C"}.get(ids[0], "?")

    mod = TinyLM().eval()
    tok = TinyTok()
    queries = {"1": "45M patient with headache"}
    docs = {
        "D1": {
            "brief_header": "Title: Test",
            "content_text": "Title: Test\nSummary: A study.",
            "elig_text": "Age >= 18",
            "clauses": [
                {"clause_id": 0, "section": "META", "text": "Age >= 18"},
                {"clause_id": 1, "section": "INC", "text": "Severe headache lasting more than two weeks"},
                {"clause_id": 2, "section": "EXC", "text": "Pregnant"},
                {"clause_id": 3, "section": "EXC", "text": "History of uncontrolled diabetes mellitus requiring insulin"},
            ],
        },
        "D2": {
            "brief_header": "Title: Test 2",
            "content_text": "Title: Test 2",
            "elig_text": "Female only",
            "clauses": [
                {"clause_id": 0, "section": "META", "text": "Female"},
                {"clause_id": 1, "section": "INC", "text": "Adult"},
            ],
        },
    }
    pairs = [
        {"s2_idx": 0, "qid": 1, "nct_id": "D1", "n_clauses": 4},
        {"s2_idx": 1, "qid": 1, "nct_id": "D2", "n_clauses": 2},
    ]
    dl, offs, _, dm = score_decomposed_pass(
        mod, tok, SYS_D3, ("A", "B", "C"), queries, docs, pairs,
        max_seq_len=512, max_tokens_per_batch=1024, max_batch_size=3,
        device="cpu", run_label="smoke_D3",
    )
    assert dl.shape == (6, 3) and offs.tolist() == [0, 4, 6]
    assert dm["parity_max_abs_diff_vs_bs1_nocache"] < 1e-5
    hl, _, hm = score_holistic_pass(
        mod, tok, SYS_H3, ("A", "B", "C"), queries, docs, pairs,
        max_seq_len=512, max_tokens_per_batch=1024, max_batch_size=2,
        device="cpu", run_label="smoke_H3",
    )
    assert hl.shape == (2, 3) and hm["parity_max_abs_diff_vs_bs1"] < 1e-5
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "smoke_s2_ok.json").write_text(json.dumps({"d3": dm, "h3": hm}, indent=2) + "\n", encoding="utf-8")
    print("[SMOKE S2 PASS] D3 parity=", dm["parity_max_abs_diff_vs_bs1_nocache"], "H3 parity=", hm["parity_max_abs_diff_vs_bs1"])


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bundle-dir", type=Path, default=Path("."))
    parser.add_argument("--bundle-sha256", type=str, default="smoke")
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--checkpoint-dir", type=Path, default=Path("./ckpt"))
    parser.add_argument("--result-filename", type=str, default="anchor_a_s2_result.json")
    parser.add_argument("--model-id", type=str, default=DEFAULT_MODEL_ID)
    parser.add_argument("--passes", type=str, default="D3,D2,H3,H2")
    parser.add_argument("--max-seq-len", type=int, default=8192)
    parser.add_argument("--decomp-max-tokens", type=int, default=8192)
    parser.add_argument("--decomp-max-bs", type=int, default=16)
    parser.add_argument("--holistic-max-tokens", type=int, default=8192)
    parser.add_argument("--holistic-max-bs", type=int, default=16)
    parser.add_argument("--max-pairs", type=int, default=0)
    parser.add_argument("--smoke-test", action="store_true")
    args = parser.parse_args()

    if args.smoke_test:
        run_local_smoke_test(args.out_dir)
        return
    run_gpu_stage2(args)


if __name__ == "__main__":
    main()
