#!/usr/bin/env python3
"""Paper 2 ValidationCycle 1 Scientific Audit Pipeline (Probe 1A + Probe 1B).

Strictly development-only on the twin-safe 25% MuSiQue v1.0 dev_audit partition (1,198 rows).
NEVER accesses dev_sealed_eval (3,636 rows).
ZERO external commercial LLM API calls: runs 100% locally on pinned Apple Silicon MLX
Qwen2.5-7B-Instruct-4bit + local ONNX BAAI/bge-small-en-v1.5 + deterministic Python.
"""
from __future__ import annotations

from collections import Counter
import hashlib
import json
import math
import os
from pathlib import Path
import re
import time
from typing import Any
import unicodedata

import numpy as np
from fastembed import TextEmbedding
from mlx_lm import generate, load
from mlx_lm.sample_utils import make_sampler

COND_PATTERNS: dict[str, re.Pattern[str]] = {
    "temporal": re.compile(
        r"\b(when|year|date|century|born|died|founded|constructed|established|start|end|during|before|after|since|until|1[0-9]{3}|20[0-2][0-9])\b",
        re.I,
    ),
    "spatial_admin": re.compile(
        r"\b(where|located|administrative|territorial|county|country|state|city|capital|district|province|region|continent|place of|headquarters|border)\b",
        re.I,
    ),
    "role_affiliation": re.compile(
        r"\b(member of|branch of|spouse|father|mother|child|founder|author|director|performer|record label|publisher|employer|educated|award|position|office|president|king|mayor|governor|coach|owner)\b",
        re.I,
    ),
    "quantitative_ordinal": re.compile(
        r"\b(first|second|third|last|largest|smallest|highest|lowest|most|least|population|area|number of|how many|how long)\b",
        re.I,
    ),
}

STOPWORDS = {
    "the", "a", "an", "of", "in", "on", "at", "to", "for", "is", "was", "were", "are", "be",
    "by", "with", "from", "as", "that", "this", "which", "what", "who", "where", "when", "how",
    "did", "does", "do", "into", "it", "its", "and", "or", "located", "administrative",
    "territorial", "entity", "has", "have", "had", "been",
}

WIKIDATA_TEMPLATES: dict[str, str] = {
    "located in the administrative territorial entity": "What province, state, county, or administrative region is {subj} located in?",
    "member of sports team": "Which sports team did {subj} play for, join, or belong to?",
    "place of birth": "Where was {subj} born?",
    "place of death": "Where did {subj} die?",
    "educated at": "Where was {subj} educated?",
    "headquarters location": "Where is the headquarters of {subj} located?",
    "shares border with": "What territory or entity shares a border with {subj}?",
    "capital of": "What is {subj} the capital of?",
    "country": "What country is {subj} in?",
    "country of citizenship": "What is the country of citizenship of {subj}?",
    "date of birth": "When was {subj} born?",
    "date of death": "When did {subj} die?",
    "inception": "When was {subj} founded or established?",
    "publication date": "When was {subj} published or released?",
}


def fold_ascii(text: str) -> str:
    return unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii").lower()


def tokenize(text: str) -> list[str]:
    return [w for w in re.findall(r"[a-z0-9]+", fold_ascii(text)) if w not in STOPWORDS and len(w) > 1]


def naturalize_subquestion(sq: str) -> str:
    if ">>" not in sq:
        return sq.strip()
    subj, rel = [part.strip() for part in sq.split(">>", 1)]
    rel_key = rel.lower().strip()
    if rel_key in WIKIDATA_TEMPLATES:
        return WIKIDATA_TEMPLATES[rel_key].format(subj=subj)
    return f"What is the {rel} of {subj}?"


def wilson_ci_95(k: int, n: int) -> dict[str, float]:
    if n <= 0:
        return {"rate": 0.0, "low": 0.0, "high": 1.0}
    z = 1.959963984540054
    p = k / n
    denom = 1.0 + (z * z) / n
    center = (p + (z * z) / (2.0 * n)) / denom
    half = (z * math.sqrt((p * (1.0 - p) + (z * z) / (4.0 * n)) / n)) / denom
    return {
        "rate": round(p, 6),
        "low": round(max(0.0, center - half), 6),
        "high": round(min(1.0, center + half), 6),
    }


def mcnemar_exact_two_sided(b: int, c: int) -> float:
    n = b + c
    if n == 0:
        return 1.0
    m = min(b, c)
    # Exact two-sided binomial sum P(X <= m) * 2 with p = 0.5
    prob = sum(math.comb(n, i) for i in range(m + 1)) / (2 ** n)
    return min(1.0, 2.0 * prob)


def cohen_kappa_and_krippendorff_alpha(pairs: list[tuple[bool, bool]]) -> dict[str, Any]:
    n = len(pairs)
    if n == 0:
        return {"n": 0, "raw_agreement": 0.0, "cohen_kappa": 0.0, "krippendorff_alpha": 0.0}
    n11 = sum(1 for a, b in pairs if a and b)
    n00 = sum(1 for a, b in pairs if (not a) and (not b))
    n10 = sum(1 for a, b in pairs if a and (not b))
    n01 = sum(1 for a, b in pairs if (not a) and b)
    po = (n11 + n00) / n
    pa1 = (n11 + n10) / n
    pb1 = (n11 + n01) / n
    pe = pa1 * pb1 + (1.0 - pa1) * (1.0 - pb1)
    kappa = (po - pe) / (1.0 - pe) if abs(1.0 - pe) > 1e-12 else 1.0
    # Nominal Krippendorff's alpha for 2 raters, 2 categories (total units = 2n)
    total_pos = 2 * n11 + n10 + n01
    total_neg = 2 * n00 + n10 + n01
    do = (n10 + n01) / n
    de = (2.0 * total_pos * total_neg) / (2.0 * n * (2.0 * n - 1.0)) if n > 0 else 0.0
    alpha = 1.0 - (do / de) if de > 1e-12 else 1.0
    return {
        "n": n,
        "confusion_matrix": {
            "both_qualified": n11,
            "both_unqualified": n00,
            "track_a_only_qualified": n10,
            "track_b_only_qualified": n01,
        },
        "raw_agreement": round(po, 6),
        "raw_agreement_wilson_95": wilson_ci_95(n11 + n00, n),
        "cohen_kappa": round(kappa, 6),
        "krippendorff_alpha": round(alpha, 6),
    }


def rank_bm25(query: str, paragraphs: list[dict[str, Any]], k: int = 6, exclude: set[int] | None = None) -> list[tuple[float, int]]:
    exclude = exclude or set()
    subj = query.split(">>")[0].strip() if ">>" in query else ""
    nat_q = naturalize_subquestion(query)
    q_fold, subj_fold = fold_ascii(nat_q), fold_ascii(subj)
    q_toks = tokenize(nat_q)
    subj_toks = set(tokenize(subj)) if subj else set()
    docs = [tokenize(p["title"] + " " + p["paragraph_text"]) for p in paragraphs]
    n_docs = len(docs)
    avgdl = sum(len(d) for d in docs) / max(1, n_docs)
    df = Counter(w for d in docs for w in set(d))
    scored: list[tuple[float, int]] = []
    for i, d in enumerate(docs):
        if paragraphs[i]["idx"] in exclude:
            continue
        tf = Counter(d)
        sc = 0.0
        for w in q_toks:
            if w in tf:
                idf = math.log((n_docs - df[w] + 0.5) / (df[w] + 0.5) + 1.0)
                sc += idf * (tf[w] * 2.5) / (tf[w] + 1.5 * (0.25 + 0.75 * len(d) / max(1.0, avgdl)))
        t_fold = fold_ascii(paragraphs[i]["title"])
        p_fold = fold_ascii(paragraphs[i]["paragraph_text"])
        if subj_fold:
            if t_fold == subj_fold or subj_fold in t_fold or (len(t_fold) >= 3 and t_fold in subj_fold):
                sc += 12.0
            elif subj_fold in p_fold:
                sc += 6.0
            if subj_toks:
                sc += 4.0 * len(subj_toks & set(tokenize(paragraphs[i]["title"]))) / len(subj_toks)
        elif t_fold and len(t_fold) >= 3 and t_fold in q_fold:
            sc += 8.0
        scored.append((sc, i))
    scored.sort(key=lambda x: (-x[0], x[1]))
    return scored[:k]


def find_verified_offset(text: str, quote: str, answer: str) -> dict[str, Any] | None:
    """Verify character-level source offset strictly inside raw paragraph text."""
    for kind, cand in (("quote_exact", quote), ("answer_exact", answer)):
        s = (cand or "").strip().strip("\"'`.,;:")
        if len(s) < 2:
            continue
        # Exact case-insensitive match on raw string first
        idx = text.lower().find(s.lower())
        if idx >= 0:
            end = idx + len(s)
            return {"match_kind": kind, "char_start": idx, "char_end": end, "matched_text": text[idx:end]}
        # ASCII-folded fallback when diacritics differ (e.g. Navardun vs Navardún)
        folded_text = fold_ascii(text)
        folded_s = fold_ascii(s)
        fidx = folded_text.find(folded_s)
        if fidx >= 0 and fidx < len(text):
            end = min(len(text), fidx + len(folded_s))
            return {"match_kind": f"{kind}_ascii_fold", "char_start": fidx, "char_end": end, "matched_text": text[fidx:end]}
    # Token-window fallback for long quote with minor punctuation difference (still returns exact raw slice!)
    for cand in (quote, answer):
        words = [w for w in re.findall(r"[A-Za-z0-9]+", (cand or "").strip()) if len(w) > 2]
        if len(words) >= 3:
            pat = r".{0,25}".join(re.escape(w) for w in words[:4])
            m = re.search(pat, text, re.I | re.S)
            if m:
                return {
                    "match_kind": "token_window_verified",
                    "char_start": m.start(),
                    "char_end": m.end(),
                    "matched_text": text[m.start():m.end()],
                }
    return None


def find_incompatible_distractors(
    paragraphs: list[dict[str, Any]],
    used_indices: set[int],
    bridge_entities: list[str],
) -> list[dict[str, Any]]:
    """Identify candidate pool distractors mentioning a verified bridge/subject entity outside the supporting chain."""
    distractors: list[dict[str, Any]] = []
    clean_bridges = [b.strip() for b in bridge_entities if len(b.strip()) >= 3]
    if not clean_bridges:
        return distractors
    for p in paragraphs:
        if p["idx"] in used_indices:
            continue
        raw = p["title"] + "\n" + p["paragraph_text"]
        for b in clean_bridges:
            off = find_verified_offset(raw, b, b)
            if off is not None:
                distractors.append({
                    "paragraph_idx": p["idx"],
                    "title": p["title"],
                    "matched_bridge_entity": b,
                    "char_start": off["char_start"],
                    "char_end": off["char_end"],
                })
                break
    return distractors


def verify_model_manifest(manifest_path: Path) -> dict[str, Any]:
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    hub_dir = Path.home() / ".cache/huggingface/hub/models--mlx-community--Qwen2.5-7B-Instruct-4bit"
    rev = manifest["pinned_revision"]
    snap_dir = hub_dir / "snapshots" / rev
    if not snap_dir.exists():
        raise FileNotFoundError(f"Pinned MLX model snapshot missing: {snap_dir}")
    checked = 0
    for fname, meta in manifest["snapshot_files"].items():
        fpath = (snap_dir / fname).resolve()
        if not fpath.exists():
            raise FileNotFoundError(f"Pinned MLX weight file missing: {fpath}")
        if fpath.stat().st_size != int(meta["byte_size"]):
            raise ValueError(f"Byte size mismatch on {fname}: {fpath.stat().st_size} != {meta['byte_size']}")
        checked += 1
    return {"repo_id": manifest["repo_id"], "pinned_revision": rev, "verified_file_count": checked}


def score_qualification_output(
    *,
    is_qualified_truth: bool,
    required_binding_count: int,
    required_paragraph_indices: set[int],
    incompatible_distractor_indices: set[int],
    valid_pool_indices: set[int],
    selected_indices: list[int],
    selected_offsets_valid: bool = True,
    abstained: bool = False,
    beta: float = 1.0,
) -> dict[str, Any]:
    """Frozen fixed-denominator qualification readout (Paper 2 Cycle 1 Probe 1B)."""
    r_cnt = max(1, int(required_binding_count))
    raw_selected_count = len(selected_indices)
    unique_selected = list(dict.fromkeys(selected_indices))
    duplicate_count = raw_selected_count - len(unique_selected)
    out_of_pool = [i for i in unique_selected if i not in valid_pool_indices]
    in_pool = [i for i in unique_selected if i in valid_pool_indices]

    if not is_qualified_truth:
        # Unqualified case: candidate pool lacks >= 1 required source-supported binding.
        if abstained and raw_selected_count == 0:
            return {
                "q_exact": 1,
                "q_cont": 1.0,
                "m_miss": 0,
                "m_incomp": 0,
                "duplicate_count": 0,
                "out_of_pool_count": 0,
                "detected_unqualified_failure": True,
            }
        # Selecting passages without complete source-supported bindings is a false qualification failure.
        m_incomp = len(out_of_pool) + sum(1 for i in in_pool if i in incompatible_distractor_indices)
        if not selected_offsets_valid:
            m_incomp += 1
        return {
            "q_exact": 0,
            "q_cont": 0.0,
            "m_miss": max(1, len(required_paragraph_indices - set(in_pool))),
            "m_incomp": m_incomp,
            "duplicate_count": duplicate_count,
            "out_of_pool_count": len(out_of_pool),
            "detected_unqualified_failure": False,
        }

    # Qualified case: requires all required bindings present, zero incompatible bindings, valid offsets.
    if abstained or raw_selected_count == 0:
        return {
            "q_exact": 0,
            "q_cont": 0.0,
            "m_miss": r_cnt,
            "m_incomp": 0,
            "duplicate_count": 0,
            "out_of_pool_count": 0,
            "detected_unqualified_failure": False,
        }
    m_miss = len(required_paragraph_indices - set(in_pool))
    m_incomp = len(out_of_pool) + sum(1 for i in in_pool if i in incompatible_distractor_indices)
    if not selected_offsets_valid:
        m_incomp += 1
    q_exact = 1 if (m_miss == 0 and m_incomp == 0 and selected_offsets_valid) else 0
    q_cont = max(0.0, 1.0 - (m_miss / r_cnt) - beta * (m_incomp / max(1, raw_selected_count)))
    return {
        "q_exact": q_exact,
        "q_cont": round(q_cont, 6),
        "m_miss": m_miss,
        "m_incomp": m_incomp,
        "duplicate_count": duplicate_count,
        "out_of_pool_count": len(out_of_pool),
        "detected_unqualified_failure": False,
    }


def run_cycle1_audit(
    *,
    corpus_dir: Path,
    protocol_dir: Path,
    output_dir: Path,
    llm_cache_path: Path,
) -> dict[str, Any]:
    t_start = time.time()
    output_dir.mkdir(parents=True, exist_ok=True)

    # 1. Load frozen Cycle 1 inputs (dev_audit ONLY; dev_sealed_eval is NEVER opened or read!)
    split_manifest = json.loads((corpus_dir / "split_manifest.json").read_text(encoding="utf-8"))
    if split_manifest.get("dev_sealed_eval_accessed_in_cycle1") is not False:
        raise ValueError("split_manifest.json must certify dev_sealed_eval_accessed_in_cycle1 == false")
    protocol_spec = json.loads((protocol_dir / "protocol_spec.json").read_text(encoding="utf-8"))
    history_audit = json.loads((protocol_dir / "history_provenance_audit.json").read_text(encoding="utf-8"))
    workload_cfg = json.loads((protocol_dir / "workload_config.json").read_text(encoding="utf-8"))
    model_check = verify_model_manifest(protocol_dir / "model_manifest.json")

    n_audit = int(workload_cfg["n_audit"])
    sampling_salt = str(workload_cfg["sampling_salt"])
    bm25_k = int(workload_cfg.get("bm25_top_k_per_hop", 6))
    max_tokens = int(workload_cfg.get("local_llm_max_tokens", 110))

    blinded_rows = [
        json.loads(line)
        for line in (corpus_dir / "musique_dev_audit_blinded.jsonl").read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    # Quarantined support-label reference (NEVER passed to Track A or Track B!)
    proxy_ref = json.loads((corpus_dir / "support_label_proxy_reference.json").read_text(encoding="utf-8"))

    # 2. Probe 1A Part 1: Arm-independent natural eligibility screening across all 1,198 dev_audit rows
    eligible_rows: list[dict[str, Any]] = []
    exclusion_counts: Counter[str] = Counter()
    condition_family_counts: Counter[str] = Counter()
    multi_condition_count = 0
    for r in blinded_rows:
        q = str(r.get("question") or "").strip()
        sqs = r.get("sub_questions") or []
        paras = r.get("paragraphs") or []
        if not q or len(sqs) < 2:
            exclusion_counts["INSUFFICIENT_HOPS"] += 1
            continue
        if len(paras) < 10:
            exclusion_counts["MALFORMED_OR_SMALL_POOL"] += 1
            continue
        matched_fams = [fam for fam, pat in COND_PATTERNS.items() if pat.search(q)]
        if not matched_fams:
            exclusion_counts["NO_EXPLICIT_CONDITION_CUE"] += 1
            continue
        for fam in matched_fams:
            condition_family_counts[fam] += 1
        if len(matched_fams) >= 2:
            multi_condition_count += 1
        eligible_rows.append({**r, "_matched_condition_families": matched_fams})

    screened_n = len(blinded_rows)
    eligible_n = len(eligible_rows)
    elig_ci = wilson_ci_95(eligible_n, screened_n)

    # 3. Stratified deterministic audit sample (proportional across 2hop / 3hop / 4hop)
    by_depth: dict[int, list[dict[str, Any]]] = {2: [], 3: [], 4: []}
    for r in eligible_rows:
        depth = min(4, max(2, len(r["sub_questions"])))
        by_depth[depth].append(r)
    for d in by_depth:
        by_depth[d].sort(key=lambda r: hashlib.sha256(f"{sampling_salt}:{r['case_uid']}".encode("utf-8")).hexdigest())

    # Allocate proportional strata counts summing exactly to n_audit
    raw_alloc = {d: (n_audit * len(by_depth[d])) / max(1, eligible_n) for d in (2, 3, 4)}
    stratum_quotas = {d: int(math.floor(raw_alloc[d])) for d in (2, 3, 4)}
    rem = n_audit - sum(stratum_quotas.values())
    for d in sorted((2, 3, 4), key=lambda x: -(raw_alloc[x] - stratum_quotas[x]))[:rem]:
        stratum_quotas[d] += 1

    audit_sample: list[dict[str, Any]] = []
    for d in (2, 3, 4):
        audit_sample.extend(by_depth[d][: stratum_quotas[d]])

    # 4. Load deterministic local LLM cache + local models (MLX Qwen2.5-7B-4bit + ONNX BGE-small-en-v1.5)
    llm_cache: dict[str, Any] = {}
    if llm_cache_path.exists():
        try:
            llm_cache = json.loads(llm_cache_path.read_text(encoding="utf-8"))
        except Exception:
            llm_cache = {}

    embedder = TextEmbedding("BAAI/bge-small-en-v1.5")
    model, tokenizer = load(model_check["repo_id"])
    sampler = make_sampler(temp=float(workload_cfg.get("local_llm_temp", 0.0)))

    def query_local_qwen(cache_key: str, sys_msg: str, user_msg: str) -> dict[str, Any]:
        if cache_key in llm_cache:
            return llm_cache[cache_key]
        prompt = tokenizer.apply_chat_template(
            [
                {"role": "system", "content": sys_msg},
                {"role": "user", "content": user_msg},
            ],
            tokenize=False,
            add_generation_prompt=True,
        )
        raw = generate(model, tokenizer, prompt=prompt, max_tokens=max_tokens, sampler=sampler, verbose=False).strip()
        m = re.search(r"\{.*\}", raw, re.S)
        parsed: dict[str, Any] = {}
        if m:
            try:
                parsed = json.loads(m.group(0))
            except Exception:
                parsed = {}
        llm_cache[cache_key] = parsed
        return parsed

    SYS_TRACK_A = (
        "You are Blinded Evidence Auditor A (lexical-chain audit). Read the numbered passages carefully "
        "and decide if ANY passage explicitly answers the question. Rely ONLY on the text below (no outside memory). "
        'Output ONE compact JSON object only: {"supported": true or false, "pid": integer or null, '
        '"answer": "minimal exact entity/date/value from text or null", '
        '"quote": "exact verbatim substring copied from that passage or null"}'
    )
    SYS_TRACK_B = (
        "You are Blinded Evidence Auditor B (dense-retrieval audit). Inspect ONLY the candidate passages below "
        "to verify whether the required fact is explicitly stated in one passage. Never use external memory. "
        'Return compact JSON only: {"grounded": true or false, "paragraph_id": integer or null, '
        '"binding_span": "short exact entity/date/value from passage or null", '
        '"evidence_quote": "exact verbatim phrase copied from that passage or null"}'
    )

    def run_track_a(case: dict[str, Any]) -> dict[str, Any]:
        """Track A: Lexical subject-title-aware BM25 + sequential hop-by-hop atomic verification."""
        answers: dict[int, str] = {}
        used: set[int] = set()
        hop_records: list[dict[str, Any]] = []
        all_supported = True
        for sq in case["sub_questions"]:
            raw_q = sq["question"]
            for prev_i, prev_val in answers.items():
                raw_q = raw_q.replace(f"#{prev_i}", prev_val)
            nat_q = naturalize_subquestion(raw_q)
            top = rank_bm25(raw_q, case["paragraphs"], k=bm25_k, exclude=used)
            ctx = "\n\n".join(
                f"[{case['paragraphs'][pi]['idx']}] Title: {case['paragraphs'][pi]['title']}\n{case['paragraphs'][pi]['paragraph_text']}"
                for _, pi in top
            )
            ck = hashlib.sha256(f"trackA|{case['case_uid']}|{sq['step_index']}|{nat_q}|{ctx}".encode("utf-8")).hexdigest()[:24]
            obj = query_local_qwen(ck, SYS_TRACK_A, f"Question: {nat_q}\n\nPassages:\n{ctx}")
            sup = bool(obj.get("supported"))
            pidx = obj.get("pid")
            ans = str(obj.get("answer") or "").strip()
            quote = str(obj.get("quote") or "").strip()
            offset_info = None
            raw_claimed_positive = bool(sup and isinstance(pidx, int) and 0 <= pidx < len(case["paragraphs"]))
            if raw_claimed_positive:
                p_obj = case["paragraphs"][pidx]
                full_p = p_obj["title"] + "\n" + p_obj["paragraph_text"]
                offset_info = find_verified_offset(full_p, quote, ans)
                if offset_info is None:
                    sup = False
            else:
                sup = False
            hop_records.append({
                "step_index": sq["step_index"],
                "resolved_query": nat_q,
                "raw_claimed_positive": raw_claimed_positive,
                "supported": sup,
                "paragraph_idx": pidx if sup else None,
                "answer_span": ans if sup else None,
                "source_offset": offset_info,
            })
            if sup and ans:
                answers[sq["step_index"]] = ans
                used.add(int(pidx))
            else:
                all_supported = False
                break
        distractors = find_incompatible_distractors(
            case["paragraphs"], used, list(answers.values())
        )
        return {
            "qualified_complete": all_supported,
            "failure_code": None if all_supported else "missing_required_binding",
            "verified_paragraph_indices": sorted(used),
            "hops": hop_records,
            "incompatible_distractors": distractors,
        }

    def run_track_b(case: dict[str, Any], p_vecs: np.ndarray) -> dict[str, Any]:
        """Track B: Disjoint dense ONNX BAAI/bge-small-en-v1.5 retrieval + independent blinded verifier."""
        paras = case["paragraphs"]
        answers: dict[int, str] = {}
        used: set[int] = set()
        hop_records: list[dict[str, Any]] = []
        all_supported = True
        for sq in case["sub_questions"]:
            raw_q = sq["question"]
            for prev_i, prev_val in answers.items():
                raw_q = raw_q.replace(f"#{prev_i}", prev_val)
            nat_q = naturalize_subquestion(raw_q)
            q_vec = next(embedder.embed([nat_q]))
            sims = p_vecs @ q_vec
            top_indices = [i for i in np.argsort(-sims).tolist() if paras[i]["idx"] not in used][:bm25_k]
            ctx = "\n\n".join(
                f"[{paras[i]['idx']}] Title: {paras[i]['title']}\n{paras[i]['paragraph_text']}"
                for i in top_indices
            )
            ck = hashlib.sha256(f"trackB|{case['case_uid']}|{sq['step_index']}|{nat_q}|{ctx}".encode("utf-8")).hexdigest()[:24]
            obj = query_local_qwen(
                ck,
                SYS_TRACK_B,
                f"Overall question context: {case['question']}\nRequired fact to verify: {nat_q}\n\nCandidate passages:\n{ctx}",
            )
            sup = bool(obj.get("grounded"))
            pidx = obj.get("paragraph_id")
            ans = str(obj.get("binding_span") or "").strip()
            quote = str(obj.get("evidence_quote") or "").strip()
            offset_info = None
            raw_claimed_positive = bool(sup and isinstance(pidx, int) and 0 <= pidx < len(paras))
            if raw_claimed_positive:
                p_obj = paras[pidx]
                full_p = p_obj["title"] + "\n" + p_obj["paragraph_text"]
                offset_info = find_verified_offset(full_p, quote, ans)
                if offset_info is None:
                    sup = False
            else:
                sup = False
            hop_records.append({
                "step_index": sq["step_index"],
                "resolved_query": nat_q,
                "raw_claimed_positive": raw_claimed_positive,
                "supported": sup,
                "paragraph_idx": pidx if sup else None,
                "answer_span": ans if sup else None,
                "source_offset": offset_info,
            })
            if sup and ans:
                answers[sq["step_index"]] = ans
                used.add(int(pidx))
            else:
                all_supported = False
                break
        distractors = find_incompatible_distractors(paras, used, list(answers.values()))
        return {
            "qualified_complete": all_supported,
            "failure_code": None if all_supported else "missing_required_binding",
            "verified_paragraph_indices": sorted(used),
            "hops": hop_records,
            "incompatible_distractors": distractors,
        }

    # 5. Execute Track A and Track B strictly blinded on all n_audit cases
    t_annot_start = time.time()
    pre_adjudication_pairs: list[tuple[bool, bool]] = []
    adjudication_log: list[dict[str, Any]] = []
    audited_cases: list[dict[str, Any]] = []
    raw_claimed_pos_hops = 0
    offset_verified_hops = 0

    for idx, case in enumerate(audit_sample):
        p_texts = [f"{p['title']}: {p['paragraph_text']}" for p in case["paragraphs"]]
        p_vecs = np.array(list(embedder.embed(p_texts)), dtype=np.float32)

        res_a = run_track_a(case)
        res_b = run_track_b(case, p_vecs)

        for track_res in (res_a, res_b):
            for h in track_res["hops"]:
                if h["raw_claimed_positive"]:
                    raw_claimed_pos_hops += 1
                    if h["source_offset"] is not None:
                        offset_verified_hops += 1

        qa = bool(res_a["qualified_complete"])
        qb = bool(res_b["qualified_complete"])
        pre_adjudication_pairs.append((qa, qb))

        # Separate adjudication for disagreements (strictly source-offset verified, NEVER using is_supporting!)
        if qa == qb:
            adj_qualified = qa
            chosen = res_a if qa else res_b
            adj_reason = "unanimous_pre_adjudication_agreement"
        else:
            # Disagreement: accept qualified ONLY if the positive track produced distinct, non-empty,
            # character-offset-verified bindings for EVERY required hop (and check candidate overlap).
            pos_track_name = "track_a" if qa else "track_b"
            pos_track = res_a if qa else res_b
            n_req = len(case["sub_questions"])
            all_hops_offset_ok = (
                len(pos_track["hops"]) == n_req
                and all(h["supported"] and h["source_offset"] is not None for h in pos_track["hops"])
                and len(set(pos_track["verified_paragraph_indices"])) == n_req
            )
            adj_qualified = bool(all_hops_offset_ok)
            chosen = pos_track if adj_qualified else (res_b if qa else res_a)
            adj_reason = (
                f"adjudicated_qualified_via_{pos_track_name}_complete_distinct_offset_chain"
                if adj_qualified
                else f"adjudicated_unqualified_incomplete_or_unverified_{pos_track_name}_chain"
            )
            adjudication_log.append({
                "case_uid": case["case_uid"],
                "hop_type": case["hop_type"],
                "track_a_qualified": qa,
                "track_b_qualified": qb,
                "adjudicated_qualified": adj_qualified,
                "adjudication_reason": adj_reason,
                "verified_paragraph_indices": chosen["verified_paragraph_indices"],
            })

        # Merge incompatible distractors verified by either track
        seen_d: dict[int, dict[str, Any]] = {}
        for d in res_a["incompatible_distractors"] + res_b["incompatible_distractors"]:
            seen_d.setdefault(d["paragraph_idx"], d)

        audited_cases.append({
            "case_uid": case["case_uid"],
            "hop_type": case["hop_type"],
            "n_hops": len(case["sub_questions"]),
            "matched_condition_families": case["_matched_condition_families"],
            "track_a_qualified": qa,
            "track_b_qualified": qb,
            "adjudicated_qualified": adj_qualified,
            "adjudication_reason": adj_reason,
            "verified_paragraph_indices": chosen["verified_paragraph_indices"],
            "incompatible_distractor_indices": sorted(seen_d.keys()),
            "valid_pool_indices": [p["idx"] for p in case["paragraphs"]],
        })

        # Periodically flush deterministic local LLM cache atomically
        if (idx + 1) % 20 == 0 or (idx + 1) == len(audit_sample):
            tmp_cache = llm_cache_path.parent / f".{llm_cache_path.name}.{os.getpid()}.tmp"
            tmp_cache.write_text(json.dumps(llm_cache, sort_keys=True, ensure_ascii=False), encoding="utf-8")
            os.replace(tmp_cache, llm_cache_path)

    annot_elapsed_sec = round(time.time() - t_annot_start, 2)
    rel_stats = cohen_kappa_and_krippendorff_alpha(pre_adjudication_pairs)
    offset_verif_rate = round(offset_verified_hops / max(1, raw_claimed_pos_hops), 6)
    rel_thresholds = protocol_spec["prospective_reliability_thresholds"]
    reliability_passed = (
        rel_stats["cohen_kappa"] >= float(rel_thresholds["min_pre_adjudication_cohen_kappa"])
        and rel_stats["raw_agreement"] >= float(rel_thresholds["min_pre_adjudication_raw_agreement"])
        and offset_verif_rate >= float(rel_thresholds["min_source_offset_verification_rate"])
    )

    # 6. Post-audit cross-check vs quarantined MuSiQue support labels (Assertion _1 diagnostic)
    proxy_diag = Counter()
    for ac in audited_cases:
        pr = proxy_ref[ac["case_uid"]]
        has_any_supp = pr["n_supporting_paragraphs"] > 0
        key = (
            "adj_qual" if ac["adjudicated_qualified"] else "adj_unqual",
            "musique_ans" if pr["musique_answerable"] else "musique_unans",
            "has_supp_para" if has_any_supp else "no_supp_para",
        )
        proxy_diag[str(key)] += 1

    # 7. Probe 1B Part 1: Prospective numerical adequacy (development-only, NO assumed positive effect)
    adeq_spec = protocol_spec["prospective_adequacy_requirements"]
    sealed_total_n = int(split_manifest["dev_sealed_eval_count"])
    z_crit = float(adeq_spec["z_critical_two_sided"])
    h_max = float(adeq_spec["target_corrected_ci_half_width_h_max"])
    n_min_cons = int(math.ceil((z_crit ** 2) * float(adeq_spec["no_assumed_positive_effect_variance_bounds"]["conservative_discordant_sigma2"]) / (h_max ** 2)))
    n_min_worst = int(math.ceil((z_crit ** 2) * float(adeq_spec["no_assumed_positive_effect_variance_bounds"]["worst_case_bounded_diff_sigma2"]) / (h_max ** 2)))
    proj_point = int(math.floor(sealed_total_n * elig_ci["rate"]))
    proj_low95 = int(math.floor(sealed_total_n * elig_ci["low"]))

    prospective_adequacy = {
        "dev_audit_eligibility_rate": elig_ci["rate"],
        "dev_audit_eligibility_wilson_95": elig_ci,
        "sealed_eval_total_rows": sealed_total_n,
        "sealed_eval_accessed": False,
        "multiplicity_family_size_M": int(adeq_spec["multiplicity_family_size_M"]),
        "bonferroni_alpha_adj": float(adeq_spec["bonferroni_alpha_adj"]),
        "z_critical_two_sided": z_crit,
        "smallest_meaningful_difference_delta_min": float(adeq_spec["smallest_meaningful_difference_delta_min"]),
        "target_corrected_ci_half_width_h_max": h_max,
        "n_min_conservative_sigma2_0p5": n_min_cons,
        "n_min_worst_case_sigma2_1p0": n_min_worst,
        "projected_sealed_eval_eligible_point": proj_point,
        "projected_sealed_eval_eligible_lower_95": proj_low95,
        "passes_conservative_n_min": proj_low95 >= n_min_cons,
        "passes_worst_case_n_min": proj_low95 >= n_min_worst,
    }

    # 8. Probe 1B Part 2: Deterministic Fixed-Denominator Readout Stress Tests on real audited cases
    first_qual = next((c for c in audited_cases if c["adjudicated_qualified"] and len(c["verified_paragraph_indices"]) >= 2), None)
    first_unqual = next((c for c in audited_cases if not c["adjudicated_qualified"]), None)
    stress_results: dict[str, dict[str, Any]] = {}
    if first_qual is not None:
        req_set = set(first_qual["verified_paragraph_indices"])
        pool_set = set(first_qual["valid_pool_indices"])
        incomp_set = set(first_qual["incompatible_distractor_indices"])
        if not incomp_set:
            # Pick a non-required in-pool passage for stress perturbation
            non_req = sorted(pool_set - req_set)
            incomp_set = {non_req[0]} if non_req else set()
        # (a) Exact valid output
        s_valid = score_qualification_output(
            is_qualified_truth=True, required_binding_count=first_qual["n_hops"],
            required_paragraph_indices=req_set, incompatible_distractor_indices=incomp_set,
            valid_pool_indices=pool_set, selected_indices=list(req_set),
        )
        # (b) Missing required binding
        s_miss = score_qualification_output(
            is_qualified_truth=True, required_binding_count=first_qual["n_hops"],
            required_paragraph_indices=req_set, incompatible_distractor_indices=incomp_set,
            valid_pool_indices=pool_set, selected_indices=list(req_set)[:-1],
        )
        # (c) Incompatible proposed binding injected
        extra_incomp = next(iter(incomp_set))
        s_incomp = score_qualification_output(
            is_qualified_truth=True, required_binding_count=first_qual["n_hops"],
            required_paragraph_indices=req_set, incompatible_distractor_indices=incomp_set,
            valid_pool_indices=pool_set, selected_indices=list(req_set) + [extra_incomp],
        )
        # (d) Empty output
        s_empty = score_qualification_output(
            is_qualified_truth=True, required_binding_count=first_qual["n_hops"],
            required_paragraph_indices=req_set, incompatible_distractor_indices=incomp_set,
            valid_pool_indices=pool_set, selected_indices=[],
        )
        # (e) Duplicate paragraph IDs
        dup_list = list(req_set)[:-1] + [list(req_set)[0]]
        s_dup = score_qualification_output(
            is_qualified_truth=True, required_binding_count=first_qual["n_hops"],
            required_paragraph_indices=req_set, incompatible_distractor_indices=incomp_set,
            valid_pool_indices=pool_set, selected_indices=dup_list,
        )
        # (f) Out-of-pool / invalid offset
        s_invalid = score_qualification_output(
            is_qualified_truth=True, required_binding_count=first_qual["n_hops"],
            required_paragraph_indices=req_set, incompatible_distractor_indices=incomp_set,
            valid_pool_indices=pool_set, selected_indices=list(req_set) + [999], selected_offsets_valid=False,
        )
        stress_results["valid_complete_output"] = {"passed": s_valid["q_exact"] == 1 and s_valid["q_cont"] == 1.0, "score": s_valid}
        stress_results["missing_required_binding_penalty"] = {"passed": s_miss["q_exact"] == 0 and s_miss["m_miss"] == 1 and s_miss["q_cont"] < 1.0, "score": s_miss}
        stress_results["incompatible_binding_penalty"] = {"passed": s_incomp["q_exact"] == 0 and s_incomp["m_incomp"] == 1 and s_incomp["q_cont"] < 1.0, "score": s_incomp}
        stress_results["empty_output_preserves_denominator"] = {"passed": s_empty["q_exact"] == 0 and s_empty["q_cont"] == 0.0, "score": s_empty}
        stress_results["duplicate_ids_deduplicated_and_penalized"] = {"passed": s_dup["q_exact"] == 0 and s_dup["duplicate_count"] == 1, "score": s_dup}
        stress_results["out_of_pool_and_invalid_offset_penalized"] = {"passed": s_invalid["q_exact"] == 0 and s_invalid["out_of_pool_count"] == 1 and s_invalid["m_incomp"] >= 2, "score": s_invalid}

    if first_unqual is not None:
        pool_set = set(first_unqual["valid_pool_indices"])
        s_false_qual = score_qualification_output(
            is_qualified_truth=False, required_binding_count=first_unqual["n_hops"],
            required_paragraph_indices=set(), incompatible_distractor_indices=set(),
            valid_pool_indices=pool_set, selected_indices=[0], abstained=False,
        )
        s_abstain = score_qualification_output(
            is_qualified_truth=False, required_binding_count=first_unqual["n_hops"],
            required_paragraph_indices=set(), incompatible_distractor_indices=set(),
            valid_pool_indices=pool_set, selected_indices=[], abstained=True,
        )
        stress_results["unqualified_partial_support_penalized_vs_abstention"] = {
            "passed": s_false_qual["q_exact"] == 0 and s_abstain["q_exact"] == 1 and s_abstain["detected_unqualified_failure"],
            "false_qual_score": s_false_qual,
            "abstention_score": s_abstain,
        }
    stress_all_passed = bool(stress_results) and all(v["passed"] for v in stress_results.values())

    # 9. Probe 1B Part 3: Non-tautological Paired Natural-Case Audit Comparison (Cell 1 vs Cell 2)
    # Denominator is strictly fixed to all natural audited cases whose quarantined MuSiQue ground truth
    # has >= 1 missing required compositional hop binding (musique_answerable == False).
    # NEITHER Track A nor Track B ever saw musique_answerable or is_supporting (zero circularity!).
    #   - Cell 1 (fixed-denominator-qualification-readout): blinded source-offset-verified readout
    #     detects the qualification failure iff adjudicated_qualified == False.
    #   - Cell 2 (support-passage-proxy-control): naive support-passage membership proxy detects
    #     the qualification failure iff n_supporting_paragraphs == 0 (otherwise falsely qualifies!).
    failure_eval_items: list[dict[str, Any]] = []
    for ac in audited_cases:
        pr = proxy_ref[ac["case_uid"]]
        has_any_support_label = pr["n_supporting_paragraphs"] > 0
        if not pr["musique_answerable"]:
            c1_detects = not ac["adjudicated_qualified"]
            c2_detects = not has_any_support_label
            failure_eval_items.append({
                "case_uid": ac["case_uid"],
                "failure_type": "natural_missing_required_binding",
                "n_supporting_paragraphs_proxy": pr["n_supporting_paragraphs"],
                "adjudicated_qualified_blind": ac["adjudicated_qualified"],
                "cell1_detected": bool(c1_detects),
                "cell2_detected": bool(c2_detects),
            })

    denom_n = len(failure_eval_items)
    c1_hits = sum(1 for x in failure_eval_items if x["cell1_detected"])
    c2_hits = sum(1 for x in failure_eval_items if x["cell2_detected"])
    n10 = sum(1 for x in failure_eval_items if x["cell1_detected"] and not x["cell2_detected"])
    n01 = sum(1 for x in failure_eval_items if (not x["cell1_detected"]) and x["cell2_detected"])
    c1_ppm = int(round((c1_hits / max(1, denom_n)) * 1_000_000))
    c2_ppm = int(round((c2_hits / max(1, denom_n)) * 1_000_000))
    delta_ppm = c1_ppm - c2_ppm
    p_mcnemar = mcnemar_exact_two_sided(n10, n01)

    # Full-stratum (N=n_audit) non-circular accuracy, sensitivity, specificity vs quarantined musique_answerable
    ans_true_cases = [ac for ac in audited_cases if proxy_ref[ac["case_uid"]]["musique_answerable"]]
    ans_false_cases = [ac for ac in audited_cases if not proxy_ref[ac["case_uid"]]["musique_answerable"]]
    c1_tp = sum(1 for ac in ans_true_cases if ac["adjudicated_qualified"])
    c1_tn = sum(1 for ac in ans_false_cases if not ac["adjudicated_qualified"])
    c2_tp = sum(1 for ac in ans_true_cases if proxy_ref[ac["case_uid"]]["n_supporting_paragraphs"] > 0)
    c2_tn = sum(1 for ac in ans_false_cases if proxy_ref[ac["case_uid"]]["n_supporting_paragraphs"] == 0)
    full_c1_correct = c1_tp + c1_tn
    full_c2_correct = c2_tp + c2_tn
    full_c2_false_qual = len(ans_false_cases) - c2_tn
    full_c1_false_qual = len(ans_false_cases) - c1_tn

    report = {
        "schema_version": "Paper2Cycle1ScientificReport@v1",
        "validation_cycle_id": "validation_cycle_9d078f86d79b1b5e61784c430ef27654",
        "split_manifest": split_manifest,
        "model_manifest_verification": model_check,
        "cc1_history_provenance_audit": history_audit,
        "probe_1a_eligibility_and_annotation": {
            "screening": {
                "screened_count": screened_n,
                "eligible_count": eligible_n,
                "excluded_count": screened_n - eligible_n,
                "eligibility_rate_wilson_95": elig_ci,
                "exclusion_reasons": dict(exclusion_counts),
                "condition_family_counts": dict(condition_family_counts),
                "multi_condition_query_count": multi_condition_count,
            },
            "audit_sample": {
                "n_audit": len(audit_sample),
                "sampling_salt": sampling_salt,
                "stratum_quotas_by_hop_depth": stratum_quotas,
                "adjudicated_qualified_count": sum(1 for c in audited_cases if c["adjudicated_qualified"]),
                "adjudicated_unqualified_count": sum(1 for c in audited_cases if not c["adjudicated_qualified"]),
                "cases_with_verified_incompatible_distractors": sum(1 for c in audited_cases if len(c["incompatible_distractor_indices"]) > 0),
                "annotation_wall_clock_seconds": annot_elapsed_sec,
            },
            "auditor_independence_disclosure": (
                "Track A (lexical subject-title-aware BM25 sequential hop verifier) and Track B (dense ONNX "
                "BAAI/bge-small-en-v1.5 blinded verifier) use disjoint retrieval backbones, disjoint prompt "
                "templates, and strict blinding to MuSiQue is_supporting/paragraph_support_idx/answerable flags, "
                "with 100% programmatic character-offset verification. Both tracks share the pinned local "
                "mlx-community/Qwen2.5-7B-Instruct-4bit reader weights (zero commercial API calls); human expert "
                "double-annotation on a confirmation subset remains an explicit Cycle 2/3 governance item."
            ),
            "pre_adjudication_reliability": {
                **rel_stats,
                "raw_claimed_positive_hops": raw_claimed_pos_hops,
                "offset_verified_hops": offset_verified_hops,
                "source_offset_verification_rate": offset_verif_rate,
                "prospective_thresholds": rel_thresholds,
                "meets_prospective_thresholds": reliability_passed,
            },
            "adjudication_record": {
                "disagreement_count": len(adjudication_log),
                "disagreement_rate": round(len(adjudication_log) / max(1, len(audited_cases)), 6),
                "entries": adjudication_log,
            },
            "post_audit_quarantined_label_crosscheck": dict(proxy_diag),
        },
        "prospective_adequacy": prospective_adequacy,
        "probe_1b_readout_comparison": {
            "fixed_denominator_spec": protocol_spec["fixed_denominator_readout_spec"],
            "fixed_denominator_stress_tests": {
                "all_passed": stress_all_passed,
                "cases": stress_results,
            },
            "cells": {
                "fixed-denominator-qualification-readout": {
                    "denominator_n": denom_n,
                    "detected_failures": c1_hits,
                    "detection_rate": round(c1_hits / max(1, denom_n), 6),
                    "detection_rate_wilson_95": wilson_ci_95(c1_hits, denom_n),
                    "observable_qualification_error_detection_ppm": c1_ppm,
                },
                "support-passage-proxy-control": {
                    "denominator_n": denom_n,
                    "detected_failures": c2_hits,
                    "detection_rate": round(c2_hits / max(1, denom_n), 6),
                    "detection_rate_wilson_95": wilson_ci_95(c2_hits, denom_n),
                    "observable_qualification_error_detection_ppm": c2_ppm,
                },
            },
            "paired_comparison": {
                "comparison_key": "delta_readout_minus_support_proxy",
                "denominator_n": denom_n,
                "delta_ppm": delta_ppm,
                "delta_pp": round(delta_ppm / 10_000.0, 4),
                "discordant_readout_only_n10": n10,
                "discordant_proxy_only_n01": n01,
                "mcnemar_exact_p_value": p_mcnemar,
                "full_audit_stratum_n": len(audited_cases),
                "full_stratum_readout_accuracy": round(full_c1_correct / max(1, len(audited_cases)), 6),
                "full_stratum_readout_sensitivity_on_answerable": round(c1_tp / max(1, len(ans_true_cases)), 6),
                "full_stratum_readout_specificity_on_unanswerable": round(c1_tn / max(1, len(ans_false_cases)), 6),
                "full_stratum_readout_false_qualification_count": full_c1_false_qual,
                "full_stratum_proxy_accuracy": round(full_c2_correct / max(1, len(audited_cases)), 6),
                "full_stratum_proxy_sensitivity_on_answerable": round(c2_tp / max(1, len(ans_true_cases)), 6),
                "full_stratum_proxy_specificity_on_unanswerable": round(c2_tn / max(1, len(ans_false_cases)), 6),
                "full_stratum_proxy_false_qualification_count": full_c2_false_qual,
                "full_stratum_proxy_false_qualification_rate_on_unanswerable": round(full_c2_false_qual / max(1, len(ans_false_cases)), 6),
            },
        },
        "unresolved_issues_and_limitations": [
            "Cycle 1 is strictly development-only (dev_audit); it validates natural eligibility, measurement reliability, fixed-denominator invariants, and adequacy, and establishes NO selector-arm effectiveness claim.",
            "Track A and Track B share the pinned local Qwen2.5-7B-Instruct-4bit reader weights under disjoint sparse/dense retrieval and disjoint prompts; human expert double-annotation on a subset should be performed prior to final confirmatory publication.",
            "HotpotQA eligibility and the 5-arm Cycle 2/3 implementation isolation & sealed evaluation remain out of scope for Cycle 1.",
        ],
        "total_wall_clock_seconds": round(time.time() - t_start, 2),
    }

    (output_dir / "audited_cases_manifest.json").write_text(
        json.dumps(audited_cases, indent=2, sort_keys=True, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    return report
