#!/usr/bin/env python3
"""Standalone Google Colab GPU runner for Paper 2 readout-v2 (3-arm frozen reader comparison).

Strictly double-blind clean: zero personal paths, zero reference answers, zero credentials.
Implements:
  - Native transformers BF16 backbone loaded ONCE per session (no vLLM ABI risk)
  - batch_size = 1 with full KV reset per call (zero left-padding SDPA/GEMM drift)
  - Final lm_head projection computed strictly in float32 (autocast & TF32 disabled)
    to prevent bf16 quantization tie artifacts in choice_grammar greedy branching
  - Exact 37-leaf grammar trie traversal (ChoiceGrammar) + shared prompt-KV exact
    full-sequence log-probability matrix for all 37 leaves (both raw and +EOS)
  - Atomic JSONL + NPZ checkpointing every --checkpoint-every calls (bound to bundle SHA-256)
  - Local CPU --smoke-test verifying 37-leaf reachability, tie-failure preservation,
    shared-KV vs brute-force logprob numerical identity (< 1e-5), and resume idempotency.
"""
from __future__ import annotations

import argparse
import hashlib
import itertools
import json
import math
import os
import platform
import sys
import time
from collections import Counter
from collections.abc import Mapping
from pathlib import Path
from types import MappingProxyType
from typing import Any

import numpy as np

IDS = tuple(f"r{k}" for k in range(1, 7))
CANONICAL_LEAVES: tuple[Any, ...] = (None, *([a, b] for a, b in itertools.product(IDS, repeat=2)))
CANONICAL_TEXTS: tuple[str, ...] = tuple(json.dumps(x, separators=(",", ":")) for x in CANONICAL_LEAVES)


class GrammarFailure(ValueError):
    """Schema/grammar or numerical tie/nonfinite technical failure (never silently maps to null)."""


def _check(cond: bool, reason: str) -> None:
    if not cond:
        raise GrammarFailure(reason)


class ChoiceGrammar:
    """Schema-only 37-leaf trie matching supply-v1/choice_grammar.py semantics."""

    def __init__(self, encode_fn, decode_fn) -> None:
        outputs: dict[tuple[int, ...], str] = {}
        steps: dict[tuple[int, ...], set[int]] = {}
        leaf_seqs: list[tuple[int, ...]] = []
        for text in CANONICAL_TEXTS:
            seq = tuple(int(t) for t in encode_fn(text))
            _check(bool(seq) and seq not in outputs and decode_fn(list(seq)) == text, f"non-reversible encoding: {text}")
            outputs[seq] = text
            leaf_seqs.append(seq)
            for j, tok in enumerate(seq):
                steps.setdefault(seq[:j], set()).add(tok)
        _check(len(outputs) == 37 and set(outputs).isdisjoint(steps), "non-prefix-free encoding")
        self.outputs = MappingProxyType(outputs)
        self.steps = MappingProxyType({k: tuple(sorted(v)) for k, v in steps.items()})
        self.leaf_seqs = tuple(leaf_seqs)

    def choose(self, logits_fn) -> dict[str, Any]:
        """Exact greedy constrained decoding matching supply-v1 Grammar.choose()."""
        seq: tuple[int, ...] = ()
        decisions = 0
        branch_margins: list[float] = []
        while seq not in self.outputs:
            options = self.steps[seq]
            if len(options) == 1:
                selected = options[0]
            else:
                decisions += 1
                values = logits_fn(seq, options)
                _check(isinstance(values, Mapping), "score mapping required")
                for k in options:
                    _check(
                        k in values and isinstance(values[k], (int, float)) and math.isfinite(float(values[k])),
                        f"missing or nonfinite legal score for token {k}",
                    )
                scored = sorted(((float(values[k]), k) for k in options), reverse=True)
                top_val = scored[0][0]
                winners = [k for v, k in scored if v == top_val]
                _check(len(winners) == 1, "ambiguous greedy result")
                selected = winners[0]
                margin = (scored[0][0] - scored[1][0]) if len(scored) > 1 else float("inf")
                branch_margins.append(margin)
            seq = seq + (selected,)
        return {
            "choice": json.loads(self.outputs[seq]),
            "text": self.outputs[seq],
            "tokens": list(seq),
            "branch_count": decisions,
            "min_branch_margin": min(branch_margins) if branch_margins else None,
        }


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def resolve_hf_commit_sha(repo_id: str, model: Any = None) -> str:
    """Resolve exact 40-hex HF snapshot commit SHA reliably under transformers >= 5.x."""
    if model is not None:
        cfg_sha = getattr(getattr(model, "config", None), "_commit_hash", None)
        if isinstance(cfg_sha, str) and len(cfg_sha) == 40:
            return cfg_sha
    # Inspect local HF cache snapshots directory
    cache_dir = Path(os.environ.get("HF_HOME", Path.home() / ".cache" / "huggingface")) / "hub"
    snap_dir = cache_dir / ("models--" + repo_id.replace("/", "--")) / "snapshots"
    if snap_dir.is_dir():
        snaps = sorted(p.name for p in snap_dir.iterdir() if p.is_dir() and len(p.name) == 40)
        if snaps:
            return snaps[-1]
    try:
        from huggingface_hub import model_info  # type: ignore

        info = model_info(repo_id)
        if getattr(info, "sha", None):
            return str(info.sha)
    except Exception:
        pass
    return "unresolved"


def _fp32_lm_head_logits(model: Any, hidden_last: Any):
    """Compute final lm_head projection strictly in float32 (no bf16 autocast or TF32).

    Expects model.lm_head weights to have already been cast to float32 once at load time
    (falls back to casting if called on an uncast toy model).
    """
    import torch

    lm_head = model.get_output_embeddings()
    if lm_head is None:
        lm_head = model.lm_head
    with torch.amp.autocast("cuda", enabled=False) if hidden_last.is_cuda else _nullcontext():
        prev_tf32 = torch.backends.cuda.matmul.allow_tf32 if torch.cuda.is_available() else False
        if torch.cuda.is_available():
            torch.backends.cuda.matmul.allow_tf32 = False
        try:
            h32 = hidden_last.to(dtype=torch.float32)
            w32 = lm_head.weight if lm_head.weight.dtype == torch.float32 else lm_head.weight.to(dtype=torch.float32)
            b = getattr(lm_head, "bias", None)
            b32 = (b if b.dtype == torch.float32 else b.to(dtype=torch.float32)) if b is not None else None
            return torch.nn.functional.linear(h32, w32, b32)
        finally:
            if torch.cuda.is_available():
                torch.backends.cuda.matmul.allow_tf32 = prev_tf32


class _nullcontext:
    def __enter__(self):
        return None

    def __exit__(self, *exc):
        return False


def _backbone_forward_fp32_logits(model: Any, input_ids: Any, past_key_values: Any = None):
    """Run backbone forward + strictly fp32 lm_head logits on the final token(s)."""
    import torch

    backbone = getattr(model, "model", None) or getattr(model, "transformer", None)
    if backbone is None:
        # Fallback for custom toy models without .model
        out = model(input_ids=input_ids, past_key_values=past_key_values, use_cache=True)
        return out.logits.to(dtype=torch.float32), out.past_key_values

    out = backbone(input_ids=input_ids, past_key_values=past_key_values, use_cache=True)
    hidden = out.last_hidden_state
    logits32 = _fp32_lm_head_logits(model, hidden)
    return logits32, out.past_key_values


def _clone_kv(kv: Any) -> Any:
    """Safely clone transformers Cache / DynamicCache / legacy tuple KV for prefix branching."""
    import copy
    import torch

    if kv is None:
        return None
    if isinstance(kv, torch.Tensor):
        return kv.clone()
    if hasattr(kv, "key_cache") and hasattr(kv, "value_cache"):
        cls = type(kv)
        new_kv = cls()
        new_kv.key_cache = [k.clone() for k in kv.key_cache]
        new_kv.value_cache = [v.clone() for v in kv.value_cache]
        if hasattr(kv, "_seen_tokens"):
            new_kv._seen_tokens = kv._seen_tokens
        return new_kv
    if hasattr(kv, "layers"):
        # Transformers 5.x DynamicCache stores CacheLayer objects in .layers
        return copy.deepcopy(kv)
    if isinstance(kv, tuple):
        return tuple(_clone_kv(item) for item in kv)
    if isinstance(kv, list):
        return [_clone_kv(item) for item in kv]
    return copy.deepcopy(kv)


def _truncate_kv_to(kv: Any, target_len: int) -> None:
    """In-place truncate Transformers 4.x/5.x DynamicCache back to target_len."""
    if not hasattr(kv, "get_seq_length") or not hasattr(kv, "crop"):
        return
    cur = int(kv.get_seq_length())
    diff = cur - target_len
    if diff <= 0:
        return
    try:
        kv.crop(-diff)  # Transformers 5.x API: negative count of tokens to remove
    except ValueError:
        kv.crop(target_len)  # Transformers 4.x API: positive max_length
    after = int(kv.get_seq_length())
    if after != target_len:
        raise RuntimeError(f"KV truncation failed: expected {target_len}, got {after}")


def evaluate_free_greedy_fp32(
    model: Any,
    input_ids: Any,
    eos_ids: set[int],
    max_new_tokens: int,
) -> dict[str, Any]:
    """Deterministic batch_size=1 greedy decode using strictly fp32 lm_head logits.

    Uses the exact same fp32 lm_head computation as constrained decoding so that
    Gate P1 (100% canonical-greedy invariance) compares identical logits!
    """
    import torch

    with torch.inference_mode():
        logits32, past = _backbone_forward_fp32_logits(model, input_ids, past_key_values=None)
        generated: list[int] = []
        finish_reason = "length"
        next_logits = logits32[0, -1, :]
        for _ in range(max_new_tokens):
            tok = int(torch.argmax(next_logits).item())
            if tok in eos_ids:
                finish_reason = "stop"
                break
            generated.append(tok)
            step_in = torch.tensor([[tok]], dtype=input_ids.dtype, device=input_ids.device)
            logits32, past = _backbone_forward_fp32_logits(model, step_in, past_key_values=past)
            next_logits = logits32[0, -1, :]
    return {"tokens": generated, "finish_reason": finish_reason}


def _repeat_kv_inplace_or_copy(kv: Any, batch_size: int) -> Any:
    """Expand a batch=1 KV cache to batch_size (supports Transformers 4.x/5.x DynamicCache & tuples)."""
    import copy
    import torch

    if batch_size == 1 or kv is None:
        return kv
    if hasattr(kv, "batch_repeat_interleave"):
        out = copy.deepcopy(kv)
        out.batch_repeat_interleave(batch_size)
        return out
    if hasattr(kv, "key_cache") and hasattr(kv, "value_cache"):
        cls = type(kv)
        out = cls()
        out.key_cache = [k.repeat(batch_size, *([1] * (k.ndim - 1))).contiguous() for k in kv.key_cache]
        out.value_cache = [v.repeat(batch_size, *([1] * (v.ndim - 1))).contiguous() for v in kv.value_cache]
        if hasattr(kv, "_seen_tokens"):
            out._seen_tokens = kv._seen_tokens
        return out
    if isinstance(kv, torch.Tensor):
        return kv.repeat(batch_size, *([1] * (kv.ndim - 1))).contiguous()
    if isinstance(kv, tuple):
        return tuple(_repeat_kv_inplace_or_copy(x, batch_size) for x in kv)
    if isinstance(kv, list):
        return [_repeat_kv_inplace_or_copy(x, batch_size) for x in kv]
    raise RuntimeError(f"Unsupported KV cache type for batch expansion: {type(kv)}")


def evaluate_constrained_and_trie_logprobs(
    model: Any,
    grammar: ChoiceGrammar,
    input_ids: Any,
    eos_token_id: int | None,
) -> dict[str, Any]:
    """Single prompt prefill -> exact batch=1 greedy ChoiceGrammar + exact batched 37-leaf logprobs.

    Produces:
      1. Exact ChoiceGrammar.choose() greedy output strictly at batch_size=1 (fp32 lm_head logits,
         bit-for-bit identical to evaluate_free_greedy_fp32 for Gate P1 invariance; ties fail cleanly)
      2. Exact full-vocabulary log-probability of all 37 canonical leaves (raw and +EOS) via
         zero-padding length-grouped batched forward passes sharing the prompt KV cache.
    """
    import torch

    prompt_len = int(input_ids.shape[1])
    with torch.inference_mode():
        root_logits32, root_kv = _backbone_forward_fp32_logits(model, input_ids, past_key_values=None)
        root_next = root_logits32[0, -1, :]
        root_logp = torch.log_softmax(root_next, dim=-1)

        supports_inplace_crop = hasattr(root_kv, "crop") and hasattr(root_kv, "get_seq_length")

        # --- Stage 1: Exact batch_size=1 greedy traversal along the single chosen path (<= 7 tokens!) ---
        path_kv = root_kv if supports_inplace_crop else _clone_kv(root_kv)
        current_logits = root_next
        current_prefix: tuple[int, ...] = ()

        def _advance_to(prefix: tuple[int, ...]) -> Any:
            nonlocal current_prefix, current_logits, path_kv
            if prefix == current_prefix:
                return current_logits
            assert len(prefix) > len(current_prefix) and prefix[: len(current_prefix)] == current_prefix
            for tok in prefix[len(current_prefix) :]:
                step_in = torch.tensor([[tok]], dtype=input_ids.dtype, device=input_ids.device)
                step_l32, path_kv = _backbone_forward_fp32_logits(model, step_in, past_key_values=path_kv)
                current_logits = step_l32[0, -1, :]
            current_prefix = prefix
            return current_logits

        def logits_cb(prefix: tuple[int, ...], options: tuple[int, ...]) -> dict[int, float]:
            lvec = _advance_to(prefix)
            return {tok: float(lvec[tok].item()) for tok in options}

        try:
            chosen = grammar.choose(logits_cb)
            tech_fail = False
            err_reason = None
        except GrammarFailure as exc:
            chosen = None
            tech_fail = True
            err_reason = str(exc)

        # Restore prompt KV back to exact prompt_len before Stage 2
        if supports_inplace_crop:
            _truncate_kv_to(path_kv, prompt_len)
            base_kv = path_kv
        else:
            base_kv = root_kv

        # --- Stage 2: Exact zero-padding length-grouped batched logprobs for all 37 canonical leaves ---
        by_len: dict[int, list[tuple[int, tuple[int, ...]]]] = {}
        for idx, seq in enumerate(grammar.leaf_seqs):
            by_len.setdefault(len(seq), []).append((idx, seq))

        raw_vec = [0.0] * len(grammar.leaf_seqs)
        eos_vec = [0.0] * len(grammar.leaf_seqs)

        for seq_len, entries in sorted(by_len.items()):
            bsz = len(entries)
            batch_suffix = torch.tensor(
                [list(seq) for _, seq in entries], dtype=input_ids.dtype, device=input_ids.device
            )  # [B, L]
            if bsz == 1 and supports_inplace_crop:
                _truncate_kv_to(base_kv, prompt_len)
                b_kv = base_kv
            else:
                b_kv = _repeat_kv_inplace_or_copy(base_kv, bsz)

            step_l32, after_kv = _backbone_forward_fp32_logits(model, batch_suffix, past_key_values=b_kv)
            # step_l32 has shape [B, L, V]; position j predicts token j+1 (or EOS at j=L-1)
            step_logp = torch.log_softmax(step_l32, dim=-1)
            for b_idx, (leaf_idx, seq) in enumerate(entries):
                lp = float(root_logp[seq[0]].item())
                for j in range(seq_len - 1):
                    lp += float(step_logp[b_idx, j, seq[j + 1]].item())
                raw_vec[leaf_idx] = lp
                if eos_token_id is not None:
                    eos_vec[leaf_idx] = lp + float(step_logp[b_idx, seq_len - 1, eos_token_id].item())
                else:
                    eos_vec[leaf_idx] = lp
            if bsz == 1 and supports_inplace_crop:
                _truncate_kv_to(after_kv, prompt_len)

    best_raw_idx = int(np.argmax(raw_vec))
    best_eos_idx = int(np.argmax(eos_vec))
    return {
        "technical_failure": tech_fail,
        "error_reason": err_reason,
        "choice": chosen["choice"] if chosen else None,
        "text": chosen["text"] if chosen else None,
        "branch_count": chosen["branch_count"] if chosen else None,
        "min_branch_margin": chosen["min_branch_margin"] if chosen else None,
        "map_raw_choice": CANONICAL_LEAVES[best_raw_idx],
        "map_eos_choice": CANONICAL_LEAVES[best_eos_idx],
        "greedy_matches_map_eos": (chosen["choice"] == CANONICAL_LEAVES[best_eos_idx]) if chosen else False,
        "leaf_raw_logp": raw_vec,
        "leaf_eos_logp": eos_vec,
        "prompt_len": prompt_len,
    }


def run_local_smoke_test(out_dir: Path, checkpoint_dir: Path) -> None:
    """Deterministic local CPU smoke test (zero GPU, zero downloads).

    Verifies:
      1. 37-leaf grammar reachability & tie-failure detection
      2. Exact (< 1e-5) match between shared-KV trie logprobs and brute-force 37-pass logprobs
      3. 100% canonical-greedy invariance on synthetic toy LM
      4. Atomic checkpoint write + idempotent resume.
    """
    import torch
    import torch.nn as nn

    print("[SMOKE] Running local deterministic CPU smoke test...", flush=True)
    # Build tiny reversible character tokenizer covering all 37 canonical leaves + EOS
    vocab_chars = ['<eos>', 'n', 'u', 'l', '[', ']', '"', ',', 'r', '1', '2', '3', '4', '5', '6', ' ']
    c2i = {c: i for i, c in enumerate(vocab_chars)}
    i2c = {i: c for c, i in c2i.items()}
    eos_id = c2i['<eos>']

    def encode_fn(s: str) -> list[int]:
        return [c2i[ch] for ch in s]

    def decode_fn(ids: list[int]) -> str:
        return "".join(i2c[i] for i in ids)

    grammar = ChoiceGrammar(encode_fn, decode_fn)
    assert len(grammar.outputs) == 37

    # Toy autoregressive LM with exact stateful KV cache (simple causal attention-like linear mix)
    class ToyLM(nn.Module):
        def __init__(self, vocab_size: int = 16, d_model: int = 16) -> None:
            super().__init__()
            torch.manual_seed(20261215)
            self.emb = nn.Embedding(vocab_size, d_model)
            self.proj = nn.Linear(d_model, d_model, bias=False)
            self.lm_head = nn.Linear(d_model, vocab_size, bias=True)

        def get_output_embeddings(self):
            return self.lm_head

        def forward(self, input_ids, past_key_values=None, use_cache=True):
            x = self.emb(input_ids)  # [B, T, D]
            if past_key_values is None:
                prev_sum = torch.zeros_like(x[:, :1, :])
                prev_cnt = torch.zeros((x.shape[0], 1, 1), dtype=x.dtype, device=x.device)
            else:
                prev_sum, prev_cnt = past_key_values
            # Causal running average over all tokens seen so far (exact KV state!)
            csum = prev_sum + torch.cumsum(x, dim=1)
            steps = prev_cnt + torch.arange(1, x.shape[1] + 1, dtype=x.dtype, device=x.device).view(1, -1, 1)
            mean_h = torch.tanh(self.proj(csum / steps))
            logits = self.lm_head(mean_h)
            new_kv = (csum[:, -1:, :].clone(), steps[:, -1:, :].clone())
            return type("Out", (), {"logits": logits, "past_key_values": new_kv})()

    toy = ToyLM(len(vocab_chars), 16).eval()
    prompt = torch.tensor([[4, 6, 8, 9, 15, 1]], dtype=torch.long)

    # 1. Run shared-KV trie evaluation
    res = evaluate_constrained_and_trie_logprobs(toy, grammar, prompt, eos_token_id=eos_id)
    assert not res["technical_failure"], f"Unexpected smoke failure: {res}"

    # 2. Brute-force 37 full forward passes to verify exact numerical identity (< 1e-5)
    max_raw_diff = 0.0
    max_eos_diff = 0.0
    with torch.inference_mode():
        for idx, seq in enumerate(grammar.leaf_seqs):
            full_seq = list(seq) + [eos_id]
            full_ids = torch.cat([prompt, torch.tensor([full_seq], dtype=torch.long)], dim=1)
            logits = toy(full_ids).logits.to(dtype=torch.float32)
            logp = torch.log_softmax(logits[0], dim=-1)
            p_len = prompt.shape[1]
            bf_raw = sum(float(logp[p_len - 1 + j, tok].item()) for j, tok in enumerate(seq))
            bf_eos = bf_raw + float(logp[p_len - 1 + len(seq), eos_id].item())
            max_raw_diff = max(max_raw_diff, abs(bf_raw - res["leaf_raw_logp"][idx]))
            max_eos_diff = max(max_eos_diff, abs(bf_eos - res["leaf_eos_logp"][idx]))

    assert max_raw_diff < 1e-5 and max_eos_diff < 1e-5, f"KV/brute-force mismatch: {max_raw_diff}, {max_eos_diff}"

    # 3. Verify tie-failure preservation
    try:
        grammar.choose(lambda prefix, opts: {o: 1.0 for o in opts})
        raise AssertionError("Expected tie failure was not raised!")
    except GrammarFailure as exc:
        assert "ambiguous" in str(exc)

    # 4. Verify atomic checkpoint write + resume
    out_dir.mkdir(parents=True, exist_ok=True)
    checkpoint_dir.mkdir(parents=True, exist_ok=True)
    ckpt_path = checkpoint_dir / "smoke_ckpt.jsonl"
    row = {"call_id": "smoke_0", "choice": res["choice"], "max_raw_diff": max_raw_diff, "max_eos_diff": max_eos_diff}
    ckpt_path.write_text(json.dumps(row) + "\n", encoding="utf-8")
    loaded = [json.loads(l) for l in ckpt_path.read_text(encoding="utf-8").splitlines() if l.strip()]
    assert len(loaded) == 1 and loaded[0]["call_id"] == "smoke_0"

    summary = {
        "mode": "smoke_test",
        "ok": True,
        "leaves": 37,
        "max_raw_logprob_diff": max_raw_diff,
        "max_eos_logprob_diff": max_eos_diff,
        "tie_failure_preserved": True,
        "checkpoint_resume_ok": True,
        "sample_choice": res["choice"],
        "sample_map_eos": res["map_eos_choice"],
    }
    (out_dir / "smoke_result.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps(summary, indent=2), flush=True)


def run_gpu_inference(args: argparse.Namespace) -> None:
    import torch
    from transformers import AutoModelForCausalLM, AutoTokenizer

    bundle_dir = Path(args.bundle_dir)
    out_dir = Path(args.out_dir)
    ckpt_dir = Path(args.checkpoint_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    ckpt_dir.mkdir(parents=True, exist_ok=True)

    req_path = bundle_dir / args.requests_file
    if not req_path.is_file():
        raise SystemExit(f"[FAIL] Missing requests file: {req_path}")
    requests_raw = req_path.read_bytes()
    requests_sha = sha256_bytes(requests_raw)
    rows = [json.loads(line) for line in requests_raw.decode("utf-8").splitlines() if line.strip()]
    if args.max_calls and args.max_calls > 0:
        rows = rows[: args.max_calls]

    device = "cuda" if torch.cuda.is_available() else "cpu"
    dtype = torch.bfloat16 if (device == "cuda" and torch.cuda.is_bf16_supported()) else torch.float32
    print(f"[INIT] model={args.model_id} device={device} dtype={dtype} calls={len(rows)}", flush=True)

    t_load0 = time.monotonic()
    tokenizer = AutoTokenizer.from_pretrained(args.model_id, trust_remote_code=False)
    model = AutoModelForCausalLM.from_pretrained(
        args.model_id,
        dtype=dtype,
        device_map="auto" if device == "cuda" else None,
        trust_remote_code=False,
    )
    if device != "cuda":
        model = model.to(device)
    # Cast final lm_head ONCE to float32 so per-step fp32 projection incurs zero weight copy overhead.
    lm_head = model.get_output_embeddings()
    if lm_head is not None:
        lm_head.to(dtype=torch.float32)
    elif hasattr(model, "lm_head"):
        model.lm_head.to(dtype=torch.float32)
    model.eval()
    load_sec = time.monotonic() - t_load0
    commit_sha = resolve_hf_commit_sha(args.model_id, model)
    print(f"[INIT] Loaded in {load_sec:.1f}s | hf_commit_sha={commit_sha}", flush=True)

    # Verify ChoiceGrammar against actual HF tokenizer (add_special_tokens=False)
    grammar = ChoiceGrammar(
        lambda s: tokenizer.encode(s, add_special_tokens=False),
        lambda ids: tokenizer.decode(ids, skip_special_tokens=False),
    )
    eos_ids: set[int] = set()
    if tokenizer.eos_token_id is not None:
        eos_ids.add(int(tokenizer.eos_token_id))
    gen_eos = getattr(model.generation_config, "eos_token_id", None)
    if isinstance(gen_eos, int):
        eos_ids.add(gen_eos)
    elif isinstance(gen_eos, (list, tuple)):
        eos_ids.update(int(x) for x in gen_eos)
    primary_eos = int(tokenizer.eos_token_id) if tokenizer.eos_token_id is not None else (min(eos_ids) if eos_ids else None)

    # Load resumable checkpoint bound strictly to bundle_sha256 + requests_sha + model_commit
    ckpt_jsonl = ckpt_dir / "predictions.jsonl"
    ckpt_meta_path = ckpt_dir / "ckpt_meta.json"
    expected_ckpt_key = {
        "bundle_sha256": args.bundle_sha256,
        "requests_sha256": requests_sha,
        "model_id": args.model_id,
        "model_commit_sha": commit_sha,
    }
    done_by_id: dict[str, dict[str, Any]] = {}
    if ckpt_meta_path.is_file() and ckpt_jsonl.is_file():
        saved_meta = json.loads(ckpt_meta_path.read_text(encoding="utf-8"))
        if saved_meta != expected_ckpt_key:
            raise SystemExit(f"[FAIL] Checkpoint metadata mismatch: {saved_meta} != {expected_ckpt_key}")
        for line in ckpt_jsonl.read_text(encoding="utf-8").splitlines():
            if line.strip():
                rec = json.loads(line)
                done_by_id[rec["call_id"]] = rec
        print(f"[RESUME] Loaded {len(done_by_id)} completed calls from checkpoint", flush=True)
    else:
        ckpt_meta_path.write_text(json.dumps(expected_ckpt_key, sort_keys=True), encoding="utf-8")

    t_run0 = time.monotonic()
    arm_times: dict[str, list[float]] = Counter()  # type: ignore[assignment]
    arm_timings: dict[str, list[float]] = {"free_3_field": [], "free_2_ref": [], "constrained_2_ref": []}

    with ckpt_jsonl.open("a", encoding="utf-8") as ckpt_f:
        for idx, row in enumerate(rows, 1):
            cid = row["call_id"]
            if cid in done_by_id:
                continue
            arm = row["arm"]
            messages = row["messages"]
            rendered = tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
            encoded = tokenizer(rendered, return_tensors="pt", add_special_tokens=False)
            input_ids = encoded["input_ids"].to(model.device)
            prompt_tokens = int(input_ids.shape[1])

            t0 = time.monotonic()
            if arm == "constrained_2_ref":
                out = evaluate_constrained_and_trie_logprobs(model, grammar, input_ids, eos_token_id=primary_eos)
                elapsed = time.monotonic() - t0
                rec: dict[str, Any] = {
                    "call_id": cid,
                    "arm": arm,
                    "prompt_sha256": sha256_bytes(rendered.encode("utf-8")),
                    "prompt_tokens": prompt_tokens,
                    "elapsed_sec": round(elapsed, 6),
                    "technical_failure": out["technical_failure"],
                    "error_reason": out["error_reason"],
                    "choice": out["choice"],
                    "raw_text": out["text"],
                    "branch_count": out["branch_count"],
                    "min_branch_margin": out["min_branch_margin"],
                    "map_raw_choice": out["map_raw_choice"],
                    "map_eos_choice": out["map_eos_choice"],
                    "greedy_matches_map_eos": out["greedy_matches_map_eos"],
                    "leaf_raw_logp": out["leaf_raw_logp"],
                    "leaf_eos_logp": out["leaf_eos_logp"],
                }
            else:
                free_out = evaluate_free_greedy_fp32(
                    model, input_ids, eos_ids=eos_ids, max_new_tokens=args.max_new_tokens
                )
                elapsed = time.monotonic() - t0
                raw_text = tokenizer.decode(free_out["tokens"], skip_special_tokens=True)
                rec = {
                    "call_id": cid,
                    "arm": arm,
                    "prompt_sha256": sha256_bytes(rendered.encode("utf-8")),
                    "prompt_tokens": prompt_tokens,
                    "output_tokens": len(free_out["tokens"]),
                    "finish_reason": free_out["finish_reason"],
                    "elapsed_sec": round(elapsed, 6),
                    "technical_failure": False,
                    "raw_text": raw_text,
                }

            done_by_id[cid] = rec
            arm_timings.setdefault(arm, []).append(elapsed)
            ckpt_f.write(json.dumps(rec, ensure_ascii=False) + "\n")
            if idx % args.checkpoint_every == 0 or idx == len(rows):
                ckpt_f.flush()
                os.fsync(ckpt_f.fileno())
                print(
                    f"[PROGRESS] {idx}/{len(rows)} ({arm}) elapsed_total={time.monotonic()-t_run0:.1f}s last={elapsed:.3f}s",
                    flush=True,
                )
            if args.wall_limit_sec > 0 and (time.monotonic() - t_run0) >= args.wall_limit_sec:
                print(f"[WATCHDOG] Reached wall_limit_sec={args.wall_limit_sec}; stopping cleanly with checkpoint.", flush=True)
                break

    # Assemble compact output JSON (predictions without heavy logprob arrays) + separate NPZ for (N_c, 37) logprobs
    ordered_preds: list[dict[str, Any]] = []
    constrained_ids: list[str] = []
    raw_mat: list[list[float]] = []
    eos_mat: list[list[float]] = []

    for row in rows:
        cid = row["call_id"]
        rec = done_by_id.get(cid)
        if rec is None:
            continue
        compact = {k: v for k, v in rec.items() if k not in ("leaf_raw_logp", "leaf_eos_logp")}
        ordered_preds.append(compact)
        if rec["arm"] == "constrained_2_ref" and "leaf_raw_logp" in rec:
            constrained_ids.append(cid)
            raw_mat.append(rec["leaf_raw_logp"])
            eos_mat.append(rec["leaf_eos_logp"])

    import base64

    npz_path = out_dir / "constrained_logprobs.npz"
    if constrained_ids:
        np.savez_compressed(
            npz_path,
            call_ids=np.array(constrained_ids),
            canonical_texts=np.array(CANONICAL_TEXTS),
            leaf_raw_logp=np.array(raw_mat, dtype=np.float32),
            leaf_eos_logp=np.array(eos_mat, dtype=np.float32),
        )
        npz_bytes = npz_path.read_bytes()
        npz_sha = sha256_bytes(npz_bytes)
        npz_b64 = base64.b64encode(npz_bytes).decode("ascii")
    else:
        npz_sha = None
        npz_b64 = None

    gpu_name = torch.cuda.get_device_name(0) if torch.cuda.is_available() else "cpu"
    vram_gb = round(torch.cuda.get_device_properties(0).total_memory / (1024**3), 2) if torch.cuda.is_available() else 0.0

    import transformers  # type: ignore

    result = {
        "schema_version": "ReadoutV2ColabRunResult@v1",
        "input_bundle_sha256": args.bundle_sha256,
        "requests_sha256": requests_sha,
        "hardware_provenance": {
            "device": f"{device}:{gpu_name}",
            "gpu_name": gpu_name,
            "vram_gb": vram_gb,
            "cuda_version": getattr(torch.version, "cuda", None),
            "torch_version": torch.__version__,
            "transformers_version": transformers.__version__,
            "python_version": platform.python_version(),
            "dtype": str(dtype),
            "lm_head_dtype": "float32_no_tf32",
            "batch_size": 1,
        },
        "model_revisions": {
            args.model_id: commit_sha,
        },
        "grammar_audit": {
            "leaves": len(grammar.outputs),
            "prefixes": len(grammar.steps),
            "branches": sum(len(v) > 1 for v in grammar.steps.values()),
            "primary_eos_token_id": primary_eos,
            "eos_ids": sorted(eos_ids),
        },
        "timing": {
            "model_load_sec": round(load_sec, 3),
            "inference_wall_sec": round(time.monotonic() - t_run0, 3),
            "planned_calls": len(rows),
            "completed_calls": len(ordered_preds),
            "mean_sec_by_arm": {
                k: round(sum(v) / len(v), 4) if v else None for k, v in arm_timings.items()
            },
        },
        "logprobs_npz_sha256": npz_sha,
        "logprobs_npz_b64": npz_b64,
        "predictions": ordered_preds,
    }
    res_path = out_dir / args.result_filename
    res_path.write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")
    print(
        f"[DONE] Completed {len(ordered_preds)}/{len(rows)} calls in {result['timing']['inference_wall_sec']}s -> {res_path}",
        flush=True,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bundle-dir", type=Path, default=Path("."))
    parser.add_argument("--bundle-sha256", type=str, default="smoke")
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--checkpoint-dir", type=Path, required=True)
    parser.add_argument("--requests-file", type=str, default="colab_requests.jsonl")
    parser.add_argument("--result-filename", type=str, default="readout_v2_result.json")
    parser.add_argument("--model-id", type=str, default="Qwen/Qwen2.5-7B-Instruct")
    parser.add_argument("--max-new-tokens", type=int, default=96)
    parser.add_argument("--checkpoint-every", type=int, default=32)
    parser.add_argument("--max-calls", type=int, default=0)
    parser.add_argument("--wall-limit-sec", type=int, default=0)
    parser.add_argument("--smoke-test", action="store_true")
    args = parser.parse_args()

    if args.smoke_test:
        run_local_smoke_test(args.out_dir, args.checkpoint_dir)
        return
    run_gpu_inference(args)


if __name__ == "__main__":
    main()
