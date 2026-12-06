#!/usr/bin/env python3
"""Reusable Phase 28A (Q1 Wing 2) Scientific Pipeline — v2 (Phase 28A-1b Hardened):
  - Stage 0: Full cryptographic verification of pinned local Qwen2.5-7B-Instruct-4bit + all 3
             pinned local ONNX encoders + frozen primary BGE tokenizer (strict local_files_only=True).
  - Stage 1: Unbiased single-question blinded q_0 authoring (Title + positively identified Methods
             ONLY; zero Results/tables/Abstract/Discussion fallback, zero 3-option post-gold picking)
             + strict 4-part independent verifier sealing (verbatim masked anchor span, grounded novel
             unmaterialized bridge qualifier, per-target alignment for every target in P_q*, and
             pre-retrieval S* freezing).
  - Stage 2: Gate 1A non-circular symmetric 5-rule compatibility over D_q (full un-truncated anchor
             parsing, cell-bound h_Rel, disk-persisted pre-join predictions BEFORE opening gold P_q*,
             fixed cohort denominator N preservation, Wilson 95% CI, missing-outcome bounds).
  - Stage 3: Frozen donor bank construction (exact frame + facet-cardinality match, cross-paper only,
             symmetric empty-frontier fallback on both Arm 1 & Arm 2, mandatory digest verification
             on Cycle 2).
  - Stage 4: Gate 1B 3-Arm paired deployment experiment (B_read=4, k_out=2, true <=512 BGE-token
             addressable chunks, 1 Read per returned chunk, zero unread full-table access, shared
             deterministic post-read eligibility gate on returned chunks ONLY, strictly shared frozen
             (-c_d(q_0, d), UID) terminal ordering, permitted short certified deliveries |L|<=k_out,
             exact ordered-prefix L_{1:h}==p*, true full-list L zero-leakage + offending UIDs,
             addressing-only diagnostic, genuine 2x2 Dual-Track (S*,T_d*)/(S*,T_d_hat)/(S_hat,T_d*)/
             (S_hat,T_d_hat), 100% zero-LLM BM25 ablation, full-range exact Shan-Wang 95% CI,
             Table 4-8 4-way verdict, pre-registered secondary diagnostic strata, & exact multinomial
             Decision 4a / n_plan).
  - Stage 5: Independent r=0-onward reread budget experiment (r in {0,1,2,4,6}, reusing Stage 4
             primary BGE-large chunk embeddings directly, identical certificate-first reread protocol
             on paired M vs U over the strict unmaterialized-qualifier stratum, separate point vs
             Wilson-CI-lower R_min thresholds, real full-list zero-leakage, reachable 'unknown'
             failure attribution, & full per-query execution traces).
"""
from __future__ import annotations

import argparse
import gc
import hashlib
import json
import math
import os
import pathlib
import re
import sys
import tempfile
import time
from collections import Counter
from typing import Any

import numpy as np
from fastembed import TextEmbedding
from rank_bm25 import BM25Okapi
from tokenizers import Tokenizer

SCRIPT_DIR = pathlib.Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import pmc_parser_and_hrel as parser_mod
import shan_wang_ci as stats_mod

BGE_QUERY_PREFIX = "Represent this sentence for searching relevant passages: "
PRIMARY_ENCODER = "BAAI/bge-large-en-v1.5"
SECONDARY_ENCODERS = [
    ("BAAI/bge-base-en-v1.5", BGE_QUERY_PREFIX),
    ("thenlper/gte-base", ""),
]
MAX_READ_TOKENS = 512
B_READ_DEPLOY = 4
K_OUT_DEPLOY = 2
R_SWEEP_TIERS = (0, 1, 2, 4, 6)
R_MIN_THRESHOLD = 0.70

EMPTY_FRONTIER: dict[str, Any] = {
    "search_query": "",
    "key_facets": [],
    "target_frame_type": "other",
    "evidence_supported": False,
}

CLINICAL_STOPWORDS = parser_mod.QUERY_STOP | {
    "patient", "patients", "participant", "participants", "subjects", "subject", "population",
    "sample", "cohort", "total", "number", "percent", "percentage", "median", "mean", "standard",
    "deviation", "range", "interquartile", "iqr", "confidence", "interval", "value", "values",
    "score", "scores", "level", "levels", "rate", "rates", "ratio", "ratios", "significant",
    "significantly", "statistically", "difference", "differences", "change", "changes", "effect",
    "effects", "association", "associated", "higher", "lower", "greater", "less", "increase",
    "increased", "decrease", "decreased", "similar", "different", "reported", "found", "observed",
    "evaluated", "assessed", "measured", "analyzed", "analysed", "included", "excluded",
    "randomized", "randomised", "intervention", "control", "treatment", "arm", "arms", "week",
    "weeks", "month", "months", "day", "days", "year", "years", "time", "point", "points",
    "follow", "period", "follow-up", "respective", "respectively", "provided", "providing",
    "provide", "including", "include", "remaining", "remain", "consequently", "consisted",
    "consisting", "consist", "engaged", "post", "out", "described", "describe", "performed",
    "perform", "conducted", "conduct", "obtained", "obtain", "available", "present", "presented",
    "overall", "based", "according", "compared", "regarding", "related", "twelve", "eleven",
    "ten", "nine", "eight", "seven", "six", "five", "four", "three", "two", "one", "first",
    "second", "third", "majority", "approximately", "around", "about", "among", "within",
    "across", "further", "moreover", "however", "whereas", "although", "while", "since",
    "because", "therefore", "thus", "hence", "furthermore", "additionally", "note", "noted",
    "noting", "trial", "clinical", "study", "studies", "group", "groups", "table", "tables",
    "summary", "summarizes", "summarized", "reports", "reporting", "main", "primary", "data",
    "results", "evidence", "characteristics",
}

BASELINE_FRAME_RE = re.compile(
    r"\b(?:baseline|demograph\w*|socio-?demograph\w*|enrollment|enrolment|participant\s+characteristics|"
    r"patient\s+characteristics|clinical\s+characteristics\s+at\s+baseline|characteristics\s+of\s+(?:the\s+)?(?:patients|participants|subjects|cohort))\b",
    re.I,
)
STAT_TEST_OR_OUTCOME_ONLY_RE = re.compile(
    r"\b(?:wilcoxon|mann-?whitney|paired\s+t-?test|before\s+and\s+after|pre-?\s*and\s*post|"
    r"regression|cox\s+proportional|hazard\s+ratio|odds\s+ratio|efficacy|primary\s+outcome|"
    r"secondary\s+outcome|adverse\s+events?|safety\s+outcomes?|toxicity|side\s+effects?)\b",
    re.I,
)
SAFETY_FRAME_RE = re.compile(
    r"\b(?:adverse\s+events?|treatment[- ]emergent|safety\s+(?:outcomes?|profile|events?)|"
    r"side\s+effects?|toxicity|toxicities|complications?|serious\s+adverse)\b",
    re.I,
)
POSTPRANDIAL_STATE_RE = re.compile(
    r"\b(?:postprandial|post[- ]?meal|after\s+(?:a\s+)?(?:meal|eating|breakfast|lunch|dinner))\b",
    re.I,
)
FASTING_STATE_RE = re.compile(
    r"\b(?:fasting|fasted|overnight\s+fast)\b",
    re.I,
)
EPISODE_COUNT_Q_RE = re.compile(
    r"\b(?:number\s+of|count\s+of|frequency\s+of|total)\s+(?:[a-z0-9\-]+\s+){0,4}(?:episodes?|events?|occurrences?|bouts?)\b",
    re.I,
)
MENTAL_HEALTH_Q_RE = re.compile(
    r"\b(?:mental\s+health|depress(?:ion|ive)|anxiety|suicid(?:al|e)|hopelessness|ptsd|"
    r"psychiatr(?:ic|y)|psychological\s+(?:distress|outcomes?|symptoms?|well[- ]?being))\b",
    re.I,
)
MENTAL_HEALTH_TABLE_RE = re.compile(
    r"\b(?:mental\s+health|mental\s+well|depress\w*|anxiet\w*|anxious|hopeless\w*|"
    r"self[- ]?concept|self[- ]?esteem|psycholog\w*|psychiatr\w*|psychosocial|"
    r"phq[- ]?\d*|gad[- ]?\d*|bdi|ces[- ]?d|well[- ]?being|distress|stress|ptsd|"
    r"suicid\w*|mood|mindfulness|affective|beck['’]?s?)\b",
    re.I,
)

# Independently signed frozen cohort digests from wing2-pmc/frame/ (P1-E4 & P1-S6)
LOCKED_COHORT_REGISTRY: dict[str, dict[str, Any]] = {
    "D50": {
        "fixed_cohort_size": 50,
        "manifest_sha256": "d2753feeca0fdad2b30d11075e7d40a6626f0cd45cf946b9329d0bf47318c35f",
        "sorted_pmcids_sha256": "e9081f201e5077241789c85666f82ab768c63864a734433ce5cf7c1dcc2ce62d",
    },
    "C400": {
        "fixed_cohort_size": 400,
        "manifest_sha256": "bb5dfb814a27a4ad513e3467eb32bbfbca50b4d825e6e5cf3f25a9b0097afd84",
        "sorted_pmcids_sha256": "a06e7e9b687b4adfa3624d08003147092dae61a84767293e6706426c54f7e0f0",
    },
    "E300": {
        "fixed_cohort_size": 300,
        "manifest_sha256": "6e57625140a93d1fec49d08402ed79ab5632868c91916d4d96db246dcff606b2",
        "sorted_pmcids_sha256": "dafe0ebc0eabc971cf3ba3077028aba4a61eb3b2a94727fc68675af3d6f36f79",
    },
}


def validate_locked_corpus(
    corpus: dict,
    locked_manifest_path: pathlib.Path | None = None,
) -> tuple[int, str]:
    """E4/P1-7: Reconcile corpus intake against the independently signed frozen partition manifest
    (NEVER trusting self-declared corpus size/IDs alone) and verify strict CC-BY on every active paper."""
    for req_k in ("cohort_name", "fixed_cohort_size", "locked_manifest_sha256", "locked_pmcids"):
        if req_k not in corpus:
            raise ValueError(f"Corpus JSON MUST explicitly declare '{req_k}'")
    cohort_name = str(corpus["cohort_name"]).strip()
    fixed_n = int(corpus["fixed_cohort_size"])
    declared_manifest_sha = str(corpus["locked_manifest_sha256"]).strip()
    locked_ids = corpus["locked_pmcids"]
    if not isinstance(locked_ids, list) or len(locked_ids) != fixed_n or len(set(locked_ids)) != fixed_n:
        raise ValueError(
            f"Invalid locked_pmcids: expected {fixed_n} unique PMCIDs, got len="
            f"{len(locked_ids) if isinstance(locked_ids, list) else type(locked_ids)}"
        )
    papers = corpus.get("papers") or []
    paper_ids = [p["pmcid"] for p in papers]
    if len(paper_ids) != fixed_n or len(set(paper_ids)) != fixed_n or set(paper_ids) != set(locked_ids):
        missing = sorted(set(locked_ids) - set(paper_ids))[:5]
        extra = sorted(set(paper_ids) - set(locked_ids))[:5]
        raise ValueError(
            f"Corpus PMCID identity reconciliation failed (len={len(paper_ids)}, fixed_n={fixed_n}, "
            f"missing_sample={missing}, extra_sample={extra})"
        )

    sorted_ids_sha = hashlib.sha256(json.dumps(sorted(paper_ids)).encode("utf-8")).hexdigest()

    # Reconcile strictly against independently signed LOCKED_COHORT_REGISTRY (Round-4 P1-7: reject any unregistered/case-mismatched cohort!)
    if cohort_name not in LOCKED_COHORT_REGISTRY:
        raise ValueError(
            f"Unregistered cohort_name={cohort_name!r}; only independently signed cohorts {sorted(LOCKED_COHORT_REGISTRY)} are accepted"
        )
    reg = LOCKED_COHORT_REGISTRY[cohort_name]
    if fixed_n != reg["fixed_cohort_size"]:
        raise ValueError(
            f"Locked cohort '{cohort_name}' size mismatch: corpus={fixed_n} != signed={reg['fixed_cohort_size']}"
        )
    if declared_manifest_sha != reg["manifest_sha256"]:
        raise ValueError(
            f"Locked cohort '{cohort_name}' manifest digest mismatch: corpus={declared_manifest_sha} != signed={reg['manifest_sha256']}"
        )
    if sorted_ids_sha != reg["sorted_pmcids_sha256"]:
        raise ValueError(
            f"Locked cohort '{cohort_name}' PMCID set digest mismatch: corpus={sorted_ids_sha} != signed={reg['sorted_pmcids_sha256']}"
        )

    if locked_manifest_path is not None:
        m_bytes = locked_manifest_path.read_bytes()
        m_sha = hashlib.sha256(m_bytes).hexdigest()
        if m_sha != declared_manifest_sha:
            raise ValueError(
                f"External locked manifest SHA-256 mismatch: disk={m_sha} != corpus={declared_manifest_sha}"
            )
        m_obj = json.loads(m_bytes.decode("utf-8"))
        m_ids = {r["pmcid"] for r in (m_obj.get("records") or [])}
        if m_ids != set(paper_ids):
            raise ValueError(
                f"External locked manifest PMCID set mismatch: manifest_n={len(m_ids)}, corpus_n={len(paper_ids)}"
            )

    for p in papers:
        if p.get("record_status", "parsed_cc_by_ok") == "parsed_cc_by_ok":
            lic = p.get("license") or {}
            if lic.get("is_strict_cc_by") is not True:
                raise ValueError(f"Non-CC-BY paper bypassed quarantine in corpus: {p['pmcid']} ({lic})")
    return fixed_n, sorted_ids_sha


def sha256_bytes(data: bytes) -> str:
    return "sha256:" + hashlib.sha256(data).hexdigest()


def sha256_file(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def sha256_json(obj: Any) -> str:
    raw = json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    return "sha256:" + hashlib.sha256(raw).hexdigest()


def atomic_write_bytes(path: pathlib.Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.parent / f".{path.name}.{os.getpid()}.{time.time_ns()}.tmp"
    tmp.write_bytes(data)
    os.replace(tmp, path)


def atomic_write_text(path: pathlib.Path, text: str) -> None:
    atomic_write_bytes(path, text.encode("utf-8"))


def _salient_tokens(text: str) -> set[str]:
    clean = re.sub(r"\[(?:XREF|CITE|NUM|LABEL|REF|PTR)\]", " ", (text or "").lower())
    return {t for t in re.findall(r"[a-z][a-z0-9\-]{2,}", clean) if t not in CLINICAL_STOPWORDS}


def _norm_stem(tok: str) -> str:
    """Light deterministic morphological stemmer for facet-to-chunk verification."""
    t = tok.lower().strip("-")
    if len(t) <= 4:
        return t
    for suf in ("ations", "ation", "ities", "ments", "ings", "ness", "ment", "able", "ible", "ally", "ies", "ing", "ed", "es", "s"):
        if t.endswith(suf) and len(t) - len(suf) >= 4:
            return t[: -len(suf)]
    return t


def _stem_set(tokens: set[str]) -> set[str]:
    return {_norm_stem(t) for t in tokens}


def _normalize_ws(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "").replace("\xa0", " ")).strip().lower()


# ---------------------------------------------------------------------------
# Stage 0: Model Manifest Verification & Frozen BGE Tokenizer
# ---------------------------------------------------------------------------
def load_and_verify_model_manifest(manifest_path: pathlib.Path, verify_hashes: bool = True) -> dict:
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    llm_dir = pathlib.Path(manifest["local_dir"])
    if not llm_dir.exists():
        raise FileNotFoundError(f"Pinned LLM local_dir missing: {llm_dir}")
    for fspec in manifest.get("files", []):
        fp = llm_dir / fspec["rel_path"]
        if not fp.exists():
            raise FileNotFoundError(f"Pinned LLM file missing: {fp}")
        if fp.stat().st_size != int(fspec["bytes"]):
            raise RuntimeError(f"Pinned LLM byte-size mismatch for {fp}: {fp.stat().st_size} != {fspec['bytes']}")
        if verify_hashes:
            got = sha256_file(fp)
            if got != fspec["sha256"]:
                raise RuntimeError(f"Pinned LLM SHA-256 mismatch for {fp}: {got} != {fspec['sha256']}")

    encoders = manifest.get("encoders") or {}
    required_encs = [PRIMARY_ENCODER] + [name for name, _ in SECONDARY_ENCODERS]
    for enc_name in required_encs:
        if enc_name not in encoders:
            raise ValueError(f"Model manifest missing pinned encoder spec for {enc_name!r}")
        espec = encoders[enc_name]
        edir = pathlib.Path(espec["local_dir"])
        if not edir.exists():
            raise FileNotFoundError(f"Pinned encoder local_dir missing for {enc_name}: {edir}")
        for fspec in espec.get("files", []):
            fp = edir / fspec["rel_path"]
            if not fp.exists():
                raise FileNotFoundError(f"Pinned encoder file missing: {fp}")
            if fp.stat().st_size != int(fspec["bytes"]):
                raise RuntimeError(f"Pinned encoder byte-size mismatch for {fp}: {fp.stat().st_size} != {fspec['bytes']}")
            if verify_hashes:
                got = sha256_file(fp)
                if got != fspec["sha256"]:
                    raise RuntimeError(f"Pinned encoder SHA-256 mismatch for {fp}: {got} != {fspec['sha256']}")
    return manifest


class FrozenBgeTokenizer:
    """Exact primary BGE WordPiece tokenizer for strict <=512-token physical Read accounting."""

    def __init__(self, manifest: dict):
        primary_spec = manifest["encoders"][PRIMARY_ENCODER]
        tok_path = pathlib.Path(primary_spec["local_dir"]) / primary_spec.get("tokenizer_rel_path", "tokenizer.json")
        if not tok_path.exists():
            raise FileNotFoundError(f"Frozen BGE tokenizer.json missing: {tok_path}")
        self.tokenizer_path = str(tok_path)
        self.tokenizer_sha256 = sha256_file(tok_path)
        self._tok = Tokenizer.from_file(str(tok_path))
        self._tok.no_truncation()
        self._tok.no_padding()

    def count_tokens(self, text: str, add_special_tokens: bool = True) -> int:
        if not text:
            return 2 if add_special_tokens else 0
        return len(self._tok.encode(text, add_special_tokens=add_special_tokens).ids)

    def truncate_to_tokens(self, text: str, max_tokens: int) -> tuple[str, int]:
        """Truncate cleanly to <= max_tokens exact BGE tokens (including [CLS]/[SEP])."""
        text = text.strip()
        n = self.count_tokens(text, add_special_tokens=True)
        if n <= max_tokens:
            return text, n
        enc = self._tok.encode(text, add_special_tokens=False)
        # Reserve 2 tokens for [CLS] and [SEP]
        budget = max(1, max_tokens - 2)
        offsets = enc.offsets[:budget]
        if not offsets:
            return "", 2
        char_end = offsets[-1][1]
        sliced = text[:char_end].strip()
        # Re-verify exact token count after slice (wordpiece boundary safety)
        while sliced and self.count_tokens(sliced, add_special_tokens=True) > max_tokens:
            words = sliced.split()
            if len(words) <= 1:
                sliced = sliced[:-4].strip()
            else:
                sliced = " ".join(words[:-1]).strip()
        return sliced, self.count_tokens(sliced, add_special_tokens=True)

    def split_text_to_chunks(self, text: str, max_tokens: int = MAX_READ_TOKENS) -> list[tuple[str, int]]:
        """Split text into consecutive <= max_tokens BGE-token slices without dropping content."""
        text = text.strip()
        if not text:
            return [("", 2)]
        n = self.count_tokens(text, add_special_tokens=True)
        if n <= max_tokens:
            return [(text, n)]

        # Try sentence-aligned packing first
        sents = parser_mod.split_sentences(text)
        chunks: list[tuple[str, int]] = []
        cur_parts: list[str] = []

        def flush_cur() -> None:
            if cur_parts:
                s = " ".join(cur_parts).strip()
                cnt = self.count_tokens(s, add_special_tokens=True)
                assert cnt <= max_tokens, f"Chunk exceeded {max_tokens}: {cnt}"
                chunks.append((s, cnt))
                cur_parts.clear()

        for sent in sents:
            sent = sent.strip()
            if not sent:
                continue
            cand = (" ".join(cur_parts) + " " + sent).strip() if cur_parts else sent
            if self.count_tokens(cand, add_special_tokens=True) <= max_tokens:
                cur_parts.append(sent)
                continue
            flush_cur()
            if self.count_tokens(sent, add_special_tokens=True) <= max_tokens:
                cur_parts.append(sent)
            else:
                # Hard token-offset split for single overlength sentence
                rem = sent
                while rem:
                    part, cnt = self.truncate_to_tokens(rem, max_tokens)
                    if not part:
                        break
                    chunks.append((part, cnt))
                    rem = rem[len(part) :].strip()
        flush_cur()
        return chunks or [("", 2)]


def build_narrative_chunks(unit: dict, bge_tok: FrozenBgeTokenizer) -> list[dict]:
    """Create <=512 BGE-token addressable chunks for a narrative paragraph/abstract unit."""
    slices = bge_tok.split_text_to_chunks(unit["masked_text"], MAX_READ_TOKENS)
    out: list[dict] = []
    for c_idx, (txt, n_tok) in enumerate(slices):
        cid = f"{unit['uid']}#c{c_idx}"
        assert n_tok <= MAX_READ_TOKENS, f"Narrative chunk {cid} has {n_tok} > {MAX_READ_TOKENS} BGE tokens"
        parser_mod.assert_zero_stream_leaks({cid: txt}, context_id=cid)
        out.append(
            {
                "chunk_id": cid,
                "unit_uid": unit["uid"],
                "chunk_index": c_idx,
                "total_chunks_for_unit": len(slices),
                "kind": unit["kind"],
                "text": txt,
                "bge_tokens": n_tok,
            }
        )
    return out


def build_table_structured_chunks(unit: dict, bge_tok: FrozenBgeTokenizer) -> list[dict]:
    """Create <=512 BGE-token addressable chunks from structured JATS table zones (T_d*).
    Repeats Title/Caption/Headers on every chunk and packs ALL body rows (zero silent truncation!).
    Preserves primary_text (excluding footnote) per chunk so verification never leaks footnotes
    and NEVER accesses unread rows/chunks!
    """
    tz = unit.get("table_zones") or {}
    prefix_parts: list[str] = []
    if tz.get("caption_title"):
        prefix_parts.append(f"Title: {tz['caption_title']}")
    if tz.get("caption_body"):
        prefix_parts.append(f"Caption: {tz['caption_body']}")
    col_paths = [c for c in (tz.get("column_header_paths") or []) if c]
    if not col_paths and tz.get("header_rows"):
        col_paths = [c for c in tz["header_rows"][-1] if c]
    if col_paths:
        prefix_parts.append("Headers: " + " | ".join(col_paths))
    raw_prefix = " | ".join(prefix_parts).strip()
    # Cap prefix to at most 220 BGE tokens so every chunk always fits substantial body rows
    prefix_str, _ = bge_tok.truncate_to_tokens(raw_prefix, 220) if raw_prefix else ("", 2)

    # P1-S5: Derive returned caption_title STRICTLY from the truncated, token-charged prefix_str
    # (ZERO uncharged side metadata beyond the 220-token prefix cap may ever reach the verifier!).
    returned_caption_title = ""
    if tz.get("caption_title") and prefix_str.startswith("Title: "):
        title_part = prefix_str[len("Title: ") :]
        for sep in (" | Caption: ", " | Headers: "):
            if sep in title_part:
                title_part = title_part.split(sep, 1)[0]
                break
        returned_caption_title = title_part.strip()

    body_rows = [r["row_text"].strip() for r in (tz.get("body_rows") or []) if r.get("row_text", "").strip()]
    foot_str = f"Footnote: {tz['table_foot'].strip()}" if tz.get("table_foot", "").strip() else ""

    raw_chunks: list[tuple[str, str]] = []  # (full_text, primary_text_no_foot)

    if not body_rows:
        prim = prefix_str or unit.get("masked_text", "")
        prim, _ = bge_tok.truncate_to_tokens(prim, MAX_READ_TOKENS)
        if foot_str:
            cand = f"{prim} | {foot_str}".strip(" |")
            if bge_tok.count_tokens(cand, True) <= MAX_READ_TOKENS:
                raw_chunks.append((cand, prim))
            else:
                raw_chunks.append((prim, prim))
                # P2-6: Charge prefix_str inside EVERY footnote continuation chunk so text & primary_text always match!
                avail = max(64, MAX_READ_TOKENS - bge_tok.count_tokens(prefix_str + " | ", True))
                for f_part, _ in bge_tok.split_text_to_chunks(foot_str, avail):
                    full_f = f"{prefix_str} | {f_part}".strip(" |")
                    full_f, _ = bge_tok.truncate_to_tokens(full_f, MAX_READ_TOKENS)
                    raw_chunks.append((full_f, prefix_str))
        else:
            raw_chunks.append((prim, prim))
    else:
        cur_rows: list[str] = []

        def compose(rows: list[str]) -> str:
            r_block = "Rows: " + " ; ".join(rows) if rows else ""
            if prefix_str and r_block:
                return f"{prefix_str} | {r_block}"
            return prefix_str or r_block

        for r_txt in body_rows:
            cand = compose(cur_rows + [r_txt])
            if bge_tok.count_tokens(cand, True) <= MAX_READ_TOKENS:
                cur_rows.append(r_txt)
                continue
            if cur_rows:
                prim = compose(cur_rows)
                raw_chunks.append((prim, prim))
                cur_rows = []
            # Try single row with prefix
            single = compose([r_txt])
            if bge_tok.count_tokens(single, True) <= MAX_READ_TOKENS:
                cur_rows = [r_txt]
            else:
                # Overlength single row: split into <=512 slices keeping prefix
                avail = max(48, MAX_READ_TOKENS - bge_tok.count_tokens(prefix_str + " | Rows: ", True))
                for seg, _ in bge_tok.split_text_to_chunks(r_txt, avail):
                    prim = compose([seg])
                    prim, _ = bge_tok.truncate_to_tokens(prim, MAX_READ_TOKENS)
                    raw_chunks.append((prim, prim))

        if cur_rows:
            prim = compose(cur_rows)
            raw_chunks.append((prim, prim))

        # Attach footnote to last chunk if it fits within 512 tokens, else emit dedicated footnote chunk
        if foot_str and raw_chunks:
            last_full, last_prim = raw_chunks[-1]
            cand_last = f"{last_full} | {foot_str}"
            if bge_tok.count_tokens(cand_last, True) <= MAX_READ_TOKENS:
                raw_chunks[-1] = (cand_last, last_prim)
            else:
                avail = max(64, MAX_READ_TOKENS - bge_tok.count_tokens(prefix_str + " | ", True))
                for f_part, _ in bge_tok.split_text_to_chunks(foot_str, avail):
                    full_f = f"{prefix_str} | {f_part}".strip(" |")
                    full_f, _ = bge_tok.truncate_to_tokens(full_f, MAX_READ_TOKENS)
                    raw_chunks.append((full_f, prefix_str))

    chunks: list[dict] = []
    for c_idx, (full_t, prim_t) in enumerate(raw_chunks):
        cid = f"{unit['uid']}#c{c_idx}"
        n_tok = bge_tok.count_tokens(full_t, True)
        assert n_tok <= MAX_READ_TOKENS, f"Table chunk {cid} exceeded {MAX_READ_TOKENS} BGE tokens: {n_tok}"
        if returned_caption_title:
            assert returned_caption_title in prim_t and returned_caption_title in full_t, (
                f"Uncharged caption metadata leaked in {cid}"
            )
        parser_mod.assert_zero_stream_leaks({cid: full_t, f"{cid}:prim": prim_t}, context_id=cid)
        chunks.append(
            {
                "chunk_id": cid,
                "unit_uid": unit["uid"],
                "chunk_index": c_idx,
                "total_chunks_for_unit": len(raw_chunks),
                "kind": "table",
                "representation": "structured_Td_star",
                "caption_title": returned_caption_title,
                "text": full_t,
                "primary_text": prim_t,
                "bge_tokens": n_tok,
            }
        )
    return chunks


def build_table_flat_chunks(unit: dict, bge_tok: FrozenBgeTokenizer) -> list[dict]:
    """Create <=512 BGE-token addressable chunks from flat unzoned text (T_d_hat) for Dual-Track."""
    raw_flat = unit.get("masked_text", "") or ""
    slices = bge_tok.split_text_to_chunks(raw_flat, MAX_READ_TOKENS)
    chunks: list[dict] = []
    for c_idx, (txt, n_tok) in enumerate(slices):
        cid = f"{unit['uid']}#flat{c_idx}"
        assert n_tok <= MAX_READ_TOKENS, f"Flat chunk {cid} exceeded {MAX_READ_TOKENS}: {n_tok}"
        parser_mod.assert_zero_stream_leaks({cid: txt}, context_id=cid)
        chunks.append(
            {
                "chunk_id": cid,
                "unit_uid": unit["uid"],
                "chunk_index": c_idx,
                "total_chunks_for_unit": len(slices),
                "kind": "table",
                "representation": "flat_Td_hat",
                "caption_title": "",
                "text": txt,
                "primary_text": txt,
                "bge_tokens": n_tok,
            }
        )
    return chunks


def render_table_primary_text_for_gate1a(unit: dict) -> str:
    """Primary zones only (caption + column header paths + body rows, excluding table_foot) for Gate 1A."""
    tz = unit.get("table_zones") or {}
    parts = [tz.get("caption_title", ""), tz.get("caption_body", "")]
    for hp in tz.get("column_header_paths", []):
        parts.append(hp)
    for row in tz.get("body_rows", []):
        parts.append(row.get("group_header", ""))
        parts.append(row.get("row_text", ""))
    return " ".join(p for p in parts if p).strip()


# ---------------------------------------------------------------------------
# Frozen Local MLX LLM Wrapper (Qwen2.5-7B-Instruct-4bit, temp=0, atomic cache)
# ---------------------------------------------------------------------------
def _extract_strict_json(raw: str) -> dict:
    txt = raw.strip()
    m = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", txt, re.S)
    if m:
        txt = m.group(1)
    else:
        start = txt.find("{")
        end = txt.rfind("}")
        if start != -1 and end > start:
            txt = txt[start : end + 1]
    try:
        obj = json.loads(txt)
        return obj if isinstance(obj, dict) else {"value": obj}
    except Exception:
        return {"_parse_error": True, "_raw_snippet": raw[:240]}


def _sanitize_json_strings(obj: Any, context_id: str = "llm_out") -> Any:
    if isinstance(obj, str):
        cleaned = parser_mod.mask_text(obj)
        parser_mod.assert_zero_stream_leaks({context_id: cleaned}, context_id=context_id)
        return cleaned
    if isinstance(obj, list):
        return [_sanitize_json_strings(x, context_id=context_id) for x in obj]
    if isinstance(obj, dict):
        return {k: _sanitize_json_strings(v, context_id=context_id) for k, v in obj.items()}
    return obj


class LocalPinnedLLM:
    def __init__(self, manifest: dict, cache_path: pathlib.Path | None = None):
        self.repo_id = manifest["repo_id"]
        self.local_dir = manifest["local_dir"]
        self.manifest_sha256 = manifest.get("llm_manifest_sha256") or manifest["manifest_sha256"]
        self.cache_path = cache_path
        self.cache: dict[str, dict] = {}
        if cache_path and cache_path.exists():
            self.cache = json.loads(cache_path.read_text(encoding="utf-8"))
        self._model = None
        self._tokenizer = None
        self._generate = None
        self._sampler = None
        self.live_calls = 0
        self.cache_hits = 0

    def _ensure_loaded(self) -> None:
        if self._model is not None:
            return
        from mlx_lm import generate, load
        from mlx_lm.sample_utils import make_sampler

        self._model, self._tokenizer = load(self.local_dir)
        self._generate = generate
        self._sampler = make_sampler(temp=0.0)

    def _save_cache(self) -> None:
        if self.cache_path:
            payload = json.dumps(self.cache, indent=2, sort_keys=True, ensure_ascii=False) + "\n"
            atomic_write_text(self.cache_path, payload)

    def call_json(self, role_tag: str, system_prompt: str, user_prompt: str, max_tokens: int = 380) -> dict:
        # Assert ZERO pointer leaks in every LLM input prompt!
        parser_mod.assert_zero_stream_leaks(
            {f"llm_sys:{role_tag}": system_prompt, f"llm_in:{role_tag}": user_prompt},
            context_id=role_tag,
        )
        key = hashlib.sha256(
            json.dumps(
                {
                    "manifest_sha256": self.manifest_sha256,
                    "role": role_tag,
                    "sys": system_prompt,
                    "usr": user_prompt,
                    "max_tokens": max_tokens,
                },
                sort_keys=True,
            ).encode("utf-8")
        ).hexdigest()

        if key in self.cache:
            self.cache_hits += 1
            cached = self.cache[key]
            # P1-S3: ALWAYS scan cached payload for pointer leaks on hit!
            sanitized_hit = _sanitize_json_strings(cached.get("parsed"), context_id=f"cache_hit:{role_tag}")
            return {**cached, "parsed": sanitized_hit}

        self._ensure_loaded()
        prompt = self._tokenizer.apply_chat_template(
            [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            tokenize=False,
            add_generation_prompt=True,
        )
        t0 = time.time()
        raw = self._generate(
            self._model,
            self._tokenizer,
            prompt=prompt,
            max_tokens=max_tokens,
            sampler=self._sampler,
            verbose=False,
        )
        dt = round(time.time() - t0, 3)
        self.live_calls += 1
        parsed = _extract_strict_json(raw)
        sanitized = _sanitize_json_strings(parsed, context_id=f"llm_out:{role_tag}")
        out = {
            "role": role_tag,
            "raw_len": len(raw),
            "latency_sec": dt,
            "parsed": sanitized,
        }
        self.cache[key] = out
        if self.live_calls % 10 == 0:
            self._save_cache()
        return out

    def flush(self) -> None:
        self._save_cache()


# ---------------------------------------------------------------------------
# Stage 1: Unbiased Single-Question Blinded q_0 Authoring & Strict 4-Part Verifier
# ---------------------------------------------------------------------------
BLINDED_SINGLE_AUTHOR_SYSTEM = (
    "You are a clinical-trial evidence query author operating under strict blinding. "
    "You see ONLY a paper's masked Title and positively identified Methods excerpt (NEVER Results, "
    "Discussion, Abstract, or tables). Author ONE single realistic clinical evidence question q_0 "
    "that asks for the primary structured evidence table implied by the Title and Methods, WITHOUT "
    "any numbered Table/Figure/Section references. Return ONLY valid JSON."
)

STRICT_VERIFIER_SYSTEM = (
    "You are an independent clinical evidence admission verifier operating BEFORE retrieval. "
    "You receive ONE already-frozen blinded question q_0 (authored strictly from Title+Methods), "
    "a masked Results anchor paragraph, and the gold target table caption(s) and headers. "
    "Evaluate honestly whether q_0 aligns with EVERY gold target table on BOTH construct/endpoint AND unit of analysis:\n"
    "- ALIGNED (true): an efficacy / primary-outcome / clinical-evaluation q_0 aligns ONLY with tables "
    "that directly report the SPECIFIC clinical endpoint/domain AND unit of analysis asked by q_0 "
    "(e.g., primary or secondary clinical outcomes for that exact domain, pre/post or intervention vs "
    "control comparisons, statistical tests, clinical biomarkers/titers/scores); a baseline/demographic q_0 "
    "aligns ONLY with baseline/demographic tables; a safety q_0 aligns with adverse-event/safety/toxicity tables.\n"
    "- NOT ALIGNED (false): REJECT if (a) efficacy/outcome q_0 meets a PURE baseline-demographics table (or vice versa), "
    "(b) q_0 asks for one physiological state (e.g., postprandial/post-meal) while the table reports only another "
    "(e.g., fasting measurements, or vice versa when the table headers/rows lack the asked state), "
    "(c) q_0 asks for one SPECIFIC clinical domain (e.g., mental health outcomes) while the table measures only a "
    "different companion construct (e.g., family functioning alone, without mental-health outcomes), OR "
    "(d) q_0 asks for one unit of analysis (e.g., number/count of episodes or events) while the table reports a "
    "different unit (e.g., patient counts/percentages grouped by severity grade).\n"
    "Also copy ONE exact VERBATIM substring (>= 25 chars) from the masked Results anchor supplying "
    "a concrete novel clinical qualifier (metric, subgroup, test, arm, or outcome detail) NOT already "
    "in q_0 that links to the gold target table(s). Return ONLY valid JSON with NO Table/Figure numbers."
)


def _table_contradicts_metabolic_state(
    q0: str,
    cap: str,
    full_lbl: str,
    tz: dict | None,
    *,
    state_re: re.Pattern[str],
    opp_re: re.Pattern[str],
) -> bool:
    """Check metabolic-state alignment (fasting vs postprandial) keeping each row's group_header
    attached to its own row_label and occupied cell headers (Round-6 P2-5)."""
    if tz is not None and (tz.get("body_rows") or []):
        body_rows = tz.get("body_rows") or []
        col_hdr_str = " | ".join(tz.get("column_header_paths") or [])
        q_no_state = FASTING_STATE_RE.sub(" ", POSTPRANDIAL_STATE_RE.sub(" ", q0))
        q_stems = _stem_set(_salient_tokens(q_no_state))
        row_label_stems: set[str] = set()
        for r in body_rows:
            row_label_stems |= _stem_set(_salient_tokens(r.get("row_label", "")))
        matched_q_measure_stems = q_stems & row_label_stems
        row_overlaps = [
            len(_stem_set(_salient_tokens(r.get("row_label", ""))) & matched_q_measure_stems)
            for r in body_rows
        ]
        best_row_overlap = max(row_overlaps, default=0)

        any_row_has_state = False
        matched_measure_has_state = False
        matched_measure_has_opp_only = False
        for r, overlap_cnt in zip(body_rows, row_overlaps):
            grp = (r.get("group_header") or "").strip()
            lbl = (r.get("row_label") or "").strip()
            cell_hdrs = " ".join(
                c.get("header", "") for c in (r.get("cells") or []) if str(c.get("value", "")).strip()
            )
            row_local = f"{grp} {lbl} {cell_hdrs}".strip()
            row_has_state = bool(state_re.search(row_local)) or (
                bool(state_re.search(cap)) and not bool(opp_re.search(grp)) and not bool(opp_re.search(lbl))
            )
            row_has_opp_only = bool(opp_re.search(row_local)) and not row_has_state
            if row_has_state:
                any_row_has_state = True
            if best_row_overlap > 0 and overlap_cnt == best_row_overlap:
                if row_has_state:
                    matched_measure_has_state = True
                elif row_has_opp_only or (bool(opp_re.search(cap)) and not row_has_state):
                    matched_measure_has_opp_only = True

        if matched_q_measure_stems:
            if matched_measure_has_state:
                return False
            if matched_measure_has_opp_only or opp_re.search(cap):
                return True
            return False

        # Generic state query (no specific row analyte stem matched): require caption/header/row state support
        if opp_re.search(cap):
            return not (any_row_has_state or bool(state_re.search(col_hdr_str)) or bool(state_re.search(cap)))
        return False

    return bool(opp_re.search(cap)) and not bool(state_re.search(full_lbl))


def _check_baseline_vs_outcome_contradiction(
    q0: str,
    authored_frame: str,
    gold_caps: list[str],
    gold_full_labels: list[str] | None = None,
    gold_table_zones: list[dict | None] | None = None,
) -> str | None:
    """Deterministic guard blocking false admissions:
    1. Physiological/metabolic state contradictions (postprandial vs fasting, checking row-attached
       group_header + row_label + occupied cell headers so unrelated fasting rows cannot satisfy a
       fasting-glucose query while OGTT/fasting-glucose tables still pass, Round-6 P2-5).
    2. Unit-of-analysis, mental-health domain, single-arm vs multi-arm, and bidirectional safety-endpoint guards.
    3. Baseline-demographics vs statistical-test / efficacy-outcome contradictions."""
    label_texts = gold_full_labels if gold_full_labels is not None else gold_caps
    tz_list: list[dict | None] = (
        gold_table_zones if gold_table_zones is not None else [None] * len(gold_caps)
    )

    # 1. Physiological/metabolic state contradiction (postprandial vs fasting, row-attached!)
    q_postprandial = bool(POSTPRANDIAL_STATE_RE.search(q0))
    q_fasting = bool(FASTING_STATE_RE.search(q0))
    if q_postprandial and not q_fasting:
        for cap, full_lbl, tz in zip(gold_caps, label_texts, tz_list):
            if _table_contradicts_metabolic_state(
                q0, cap, full_lbl, tz, state_re=POSTPRANDIAL_STATE_RE, opp_re=FASTING_STATE_RE
            ):
                return "metabolic_state_contradiction_postprandial_vs_fasting"
    if q_fasting and not q_postprandial:
        for cap, full_lbl, tz in zip(gold_caps, label_texts, tz_list):
            if _table_contradicts_metabolic_state(
                q0, cap, full_lbl, tz, state_re=FASTING_STATE_RE, opp_re=POSTPRANDIAL_STATE_RE
            ):
                return "metabolic_state_contradiction_fasting_vs_postprandial"

    # 2. Unit-of-analysis contradiction: query asks for episode/event counts vs table reporting patient rate by grade
    if EPISODE_COUNT_Q_RE.search(q0) and not re.search(r"\b(?:grade|grades|severity|rate|proportion|percentage)\b", q0, re.I):
        for full_lbl in label_texts:
            if re.search(r"\b(?:grade|grades)\b", full_lbl, re.I) and not re.search(
                r"\b(?:episodes?|events?|occurrences?|bouts?)\b", full_lbl, re.I
            ):
                return "unit_of_analysis_contradiction_episodes_vs_grade_rate"

    # 2b. Clinical outcome-domain contradiction: query asks explicitly for mental-health outcomes
    # (NOT merely defining a patient population such as "in patients with depression", Round-4 P2-3!)
    # while candidate table's full caption, headers, and row labels report zero mental-health measures.
    q0_without_pop_diagnosis = re.sub(
        r"\b(?:patients?|participants?|individuals?|adults?|children|adolescents?|people|subjects?|women|men)\s+with\s+"
        r"(?:[a-z0-9\-]+\s+){0,3}(?:mental\s+health(?:\s+(?:disorders?|conditions?|issues?))?|"
        r"depress(?:ion|ive(?:\s+disorders?)?)|anxiety(?:\s+disorders?)?|ptsd|psychiatr\w*\s+disorders?)\b",
        " [POPULATION] ",
        q0,
        flags=re.I,
    )
    if MENTAL_HEALTH_Q_RE.search(q0_without_pop_diagnosis) and not re.search(
        r"\bfamily\s+(?:functioning|cohesion|communication)\b", q0, re.I
    ):
        for full_lbl in label_texts:
            if not MENTAL_HEALTH_TABLE_RE.search(full_lbl):
                return "endpoint_domain_contradiction_mental_health_absent"

    # 2c. Treatment-arm coverage contradiction (Round-4 P1-1, Round-5 P2-3 & Round-6 P2-2):
    # Exempt ONLY questions that request the placebo/control arm ALONE (not asking for any active/intervention/
    # treatment arm, both arms, or any between-arm comparison such as 'compare with' / 'versus' / 'difference between').
    q_mentions_control_arm = bool(re.search(r"\b(?:placebo|control)\s+(?:group|arm)\b", q0, re.I))
    q_mentions_active_or_multi_arm = bool(
        re.search(
            r"\b(?:intervention|treatment|active|experimental|study[\s\-]drug|vaccinated|supplemented)\s+(?:group|arm)\b"
            r"|\b(?:both|all|across|between)\s+(?:the\s+)?(?:study\s+|trial\s+)?(?:groups|arms)\b"
            r"|\b(?:treatment|intervention|active)\s+and\s+(?:placebo|control)\b"
            r"|\b(?:placebo|control)\s+and\s+(?:treatment|intervention|active)\b",
            q0,
            re.I,
        )
    )
    q_asks_between_arm_comparison = bool(
        re.search(
            r"\b(?:compar(?:e|es|ed|ing|ison)\s+(?:to|with|between|against)|versus|vs\.?|"
            r"between\s+(?:the\s+)?(?:treatment|intervention|active|placebo|control|groups|arms)|"
            r"difference\s+between|relative\s+to|against\s+(?:the\s+)?(?:placebo|control|intervention|treatment))\b",
            q0,
            re.I,
        )
    )
    q_asks_placebo_or_control_arm_only = (
        q_mentions_control_arm and not q_mentions_active_or_multi_arm and not q_asks_between_arm_comparison
    )
    if not q_asks_placebo_or_control_arm_only:
        for cap, full_lbl in zip(gold_caps, label_texts):
            if re.search(r"\bin\s+the\s+(?:placebo|control)\s+(?:group|arm)\b", cap, re.I) and not re.search(
                r"\b(?:treatment|intervention|active|experimental|versus|vs\.?|between|compar(?:ed|ing|ison))\b",
                full_lbl,
                re.I,
            ):
                return "arm_coverage_contradiction_placebo_or_control_only"

    # 2d. Conjoined safety endpoint coverage in EITHER order (Round-4 P1-1, Round-5 P1-1 & Round-6 P2-3/P2-4):
    # Catches BOTH "<X> and [mod] safety" AND "safety and [mod] <X>" (e.g. "safety and analgesic efficacy"),
    # and recognizes singular + plural adverse-event labels (TEAE/TEAEs, SAE/SAEs, TRAE/TRAEs, irAE/irAEs).
    safety_term_pat = r"(?:safety(?:\s+(?:data|profile|outcomes?|events?))?|adverse\s+events?|tolerability|toxicity)"
    endpoint_term_pat = (
        r"(?:[a-z0-9\-]+\s+){0,3}"
        r"(?:efficacy|effectiveness|performance|pharmacokinet\w*|outcomes?|clinical|immunogenicity|feasibility|response|activity|benefit|pain|analges\w*)"
    )
    if re.search(
        rf"\b(?:and\s+(?:[a-z0-9\-]+\s+){{0,2}}{safety_term_pat}|{safety_term_pat}\s+and\s+{endpoint_term_pat})\b",
        q0,
        re.I,
    ):
        for full_lbl in label_texts:
            if not re.search(
                r"\b(?:safety|adverse|teaes?|saes?|traes?|iraes?|tolerab\w*|toxicit\w*|side\s+effects?|complications?|harms?|bleeding|mortality|death)\b",
                full_lbl,
                re.I,
            ):
                return "endpoint_coverage_incomplete_missing_safety"

    # 3. Baseline-demographics vs statistical-test / efficacy-outcome contradiction
    q_is_baseline = authored_frame == "baseline_characteristics" or bool(BASELINE_FRAME_RE.search(q0))
    if q_is_baseline:
        for cap in gold_caps:
            if STAT_TEST_OR_OUTCOME_ONLY_RE.search(cap) and not BASELINE_FRAME_RE.search(cap):
                return "baseline_outcome_contradiction"
        return None
    if authored_frame == "efficacy_outcomes":
        for cap in gold_caps:
            if BASELINE_FRAME_RE.search(cap) and not STAT_TEST_OR_OUTCOME_ONLY_RE.search(cap):
                # Reject pure baseline demographics table when q0 asks specifically for efficacy outcomes
                if not re.search(r"\b(?:outcome|efficacy|effect|change|post|follow|score|rate|pain|survival|response|titer)\b", cap, re.I):
                    return "baseline_outcome_contradiction"
    return None


def _normalize_span_text(text: str) -> str:
    """Normalize whitespace, Unicode hyphens/dashes, and bracketed placeholders for verbatim span check."""
    s = re.sub(r"\[(?:XREF|CITE|NUM|LABEL|REF|PTR)\]", " ", text or "")
    s = re.sub(r"[‐‑‒–—−]", "-", s)
    s = re.sub(r"[^a-z0-9\-\.%]+", " ", s.lower())
    return re.sub(r"\s+", " ", s).strip()


def _verify_verbatim_span(span: str, anchor_masked: str) -> bool:
    """P1-S4: Strict FULL normalized verbatim substring match (NO partial 5-word subsequence fallback!)."""
    s_norm = _normalize_span_text(span)
    a_norm = _normalize_span_text(anchor_masked)
    return len(s_norm) >= 20 and s_norm in a_norm


def _extract_gold_anchor_atoms_for_s_star(anchor_span: str, bridge: str, q0: str) -> list[str]:
    """Deterministic frozen S* facet list from Verifier's sealed verbatim span + bridge."""
    facets: list[str] = []
    if bridge.strip():
        facets.append(bridge.strip())
    q_stems = _stem_set(_salient_tokens(q0))
    seen_stems = _stem_set(_salient_tokens(bridge))
    # Extract salient clinical frame phrases or novel terms directly from the verified verbatim span
    span_toks = [
        t for t in re.findall(r"[a-z][a-z0-9\-]{2,}", re.sub(r"\[(?:XREF|CITE|NUM|LABEL|REF|PTR)\]", " ", anchor_span.lower()))
        if t not in CLINICAL_STOPWORDS
    ]
    for tok in span_toks:
        st = _norm_stem(tok)
        if st not in q_stems and st not in seen_stems:
            facets.append(tok)
            seen_stems.add(st)
            if len(facets) >= 4:
                break
    return facets


def author_and_verify_blinded_q0(
    decidable_papers: list[dict],
    llm: LocalPinnedLLM,
    bge_tok: FrozenBgeTokenizer,
) -> list[dict]:
    """Run strictly unbiased single-question blinded authoring + strict 4-part independent verifier."""
    records: list[dict] = []
    for idx, paper in enumerate(decidable_papers, 1):
        pmcid = paper["pmcid"]
        anchor_sel = paper["anchor_selection"]
        gold_uids = anchor_sel["target_uids"]
        h_val = min(K_OUT_DEPLOY, len(gold_uids))

        # Strict Methods-only requirement (P1-S4): NEVER fall back to Discussion or Abstract!
        methods_raw = (paper.get("methods_masked") or "").strip()
        if not paper.get("has_methods_section") or len(methods_raw) < 80:
            records.append(
                {
                    "pmcid": pmcid,
                    "has_methods_section": False,
                    "blinded_input_hash": None,
                    "authored_frame": None,
                    "gold_frame": None,
                    "query_q0": "",
                    "admitted_gate1b": False,
                    "rejection_reason": "no_identified_methods_section",
                    "h_target_count": h_val,
                    "per_target_alignment": [],
                    "anchor_evidence_span": "",
                    "verbatim_anchor_span_verified": False,
                    "unmaterialized_bridge_qualifier": "",
                    "novel_bridge_tokens": [],
                    "has_unmaterialized_qualifier": False,
                    "query_q0_prematerialized": "",
                    "frozen_S_star": None,
                }
            )
            continue

        methods_excerpt, methods_bge_toks = bge_tok.truncate_to_tokens(methods_raw, 420)
        parser_mod.assert_zero_stream_leaks(
            {"title": paper["masked_title"], "methods": methods_excerpt},
            context_id=f"blind_in:{pmcid}",
        )
        blinded_payload = {
            "masked_title": paper["masked_title"],
            "methods_excerpt": methods_excerpt,
            "methods_bge_tokens": methods_bge_toks,
        }
        blinded_input_hash = sha256_json(blinded_payload)

        # Single unbiased blinded question (ZERO 3-option post-gold cherry-picking!)
        author_prompt = (
            f"Paper Title: {paper['masked_title']}\n"
            f"Methods Excerpt: {methods_excerpt}\n\n"
            "Author ONE single concise clinical evidence question q_0 asking which table reports "
            "the primary clinical study findings or participant evaluation central to the Title and "
            "Methods above (ground q_0 in the concrete disease, intervention/exposure, cohort, or "
            "measurement described in Methods; do NOT mention table/figure/section numbers).\n"
            "Also label its authored_frame strictly from Title+Methods as one of:\n"
            "- 'baseline_characteristics'\n"
            "- 'efficacy_outcomes'\n"
            "- 'safety_or_secondary'\n"
            "Return strict JSON:\n"
            '{"query_q0": "...", "authored_frame": "baseline_characteristics|efficacy_outcomes|safety_or_secondary"}'
        )
        author_res = llm.call_json(
            role_tag=f"blinded_single_author_v2:{pmcid}",
            system_prompt=BLINDED_SINGLE_AUTHOR_SYSTEM,
            user_prompt=author_prompt,
            max_tokens=200,
        )["parsed"]

        q0_raw = str(author_res.get("query_q0") or "").strip()
        if len(q0_raw) < 20:
            q0_raw = f"Which table presents the primary clinical study outcomes or participant characteristics in {paper['masked_title']}?"
        q0 = parser_mod.mask_text(q0_raw)
        authored_frame = str(author_res.get("authored_frame") or "").strip().lower()
        if authored_frame not in ("baseline_characteristics", "efficacy_outcomes", "safety_or_secondary"):
            if BASELINE_FRAME_RE.search(q0):
                authored_frame = "baseline_characteristics"
            elif SAFETY_FRAME_RE.search(q0):
                authored_frame = "safety_or_secondary"
            else:
                authored_frame = "efficacy_outcomes"
        parser_mod.assert_zero_stream_leaks({f"q0:{pmcid}": q0}, context_id=pmcid)

        # Stage 1B: Deterministic Natural-Order Anchor Alignment & Strict 4-Part Verifier (BEFORE retrieval!)
        # Walk all post-mask-recoverable Results anchors in XML natural order (deduplicating target sets,
        # up to first 4 distinct candidates) against the ALREADY-FROZEN single blinded q_0, stopping at
        # the FIRST recoverable Results anchor passing ALL 4 strict pre-retrieval verification gates!
        umap = {u["uid"]: u for u in paper["units"]}
        all_recoverable = parser_mod.collect_all_recoverable_results_anchors(paper)
        cand_anchors: list[dict] = []
        seen_tgt_tuples: set[tuple[str, ...]] = set()
        for ca in all_recoverable:
            tk = tuple(ca["target_uids"])
            if tk not in seen_tgt_tuples:
                seen_tgt_tuples.add(tk)
                cand_anchors.append(ca)
                if len(cand_anchors) >= 5:
                    break
        if not cand_anchors:
            cand_anchors = [
                {
                    "anchor_uid": anchor_sel["selected_anchor_uid"],
                    "anchor_section": anchor_sel.get("selected_anchor_section", ""),
                    "target_uids": anchor_sel["target_uids"],
                    "n_targets": anchor_sel["n_targets"],
                    "gate_pool_uids": anchor_sel["gate_pool_uids"],
                    "gate_pool_size": anchor_sel["gate_pool_size"],
                }
            ]

        audit_trail: list[dict] = []
        chosen_eval: dict | None = None
        last_eval: dict | None = None

        for ca_idx, ca in enumerate(cand_anchors):
            ca_uid = ca["anchor_uid"]
            ca_targets = ca["target_uids"]
            ca_h = min(K_OUT_DEPLOY, len(ca_targets))
            anchor_unit = umap[ca_uid]
            anchor_full_masked = anchor_unit["masked_text"]
            anchor_for_prompt, _ = bge_tok.truncate_to_tokens(anchor_full_masked, 420)

            gold_target_summaries: list[dict] = []
            gold_caps: list[str] = []
            gold_full_labels: list[str] = []
            gold_table_zones: list[dict | None] = []
            gold_primary_stems: set[str] = set()
            for tid in ca_targets:
                tu = umap[tid]
                tz = tu.get("table_zones") or {}
                cap_full = " ".join(p for p in [tz.get("caption_title", ""), tz.get("caption_body", "")] if p).strip()
                # Round-4 P2-2, Round-5 P2-4 & Round-6 P2-5: keep each row's group_header attached to its row_label!
                all_hdr_str = " | ".join(tz.get("column_header_paths") or [])
                attached_rows = [
                    (
                        f"{r['group_header']}: {r['row_label']}"
                        if r.get("group_header") and r.get("row_label")
                        else (r.get("row_label") or r.get("group_header") or "")
                    )
                    for r in (tz.get("body_rows") or [])
                    if r.get("row_label") or r.get("group_header")
                ]
                all_row_lbls = " | ".join(attached_rows)
                hdr_prompt_str = " | ".join((tz.get("column_header_paths") or [])[:12])
                gold_caps.append(cap_full or tu["masked_text"][:180])
                gold_full_labels.append(" ".join(x for x in (cap_full, all_hdr_str, all_row_lbls) if x))
                gold_table_zones.append(tz)
                gold_primary_stems |= _stem_set(_salient_tokens(render_table_primary_text_for_gate1a(tu)))
                gold_target_summaries.append(
                    {
                        "uid": tid,
                        "caption": cap_full[:260],
                        "headers": hdr_prompt_str[:220],
                    }
                )

            # Fast deterministic contradiction skip (baseline vs outcome, row-attached metabolic state, unit-of-analysis, arm & safety coverage)
            contradiction_reason = _check_baseline_vs_outcome_contradiction(
                q0,
                authored_frame,
                gold_caps,
                gold_full_labels=gold_full_labels,
                gold_table_zones=gold_table_zones,
            )
            if contradiction_reason is not None:
                eval_obj = {
                    "anchor_uid": ca_uid,
                    "target_uids": ca_targets,
                    "h_val": ca_h,
                    "gate_pool_size": ca["gate_pool_size"],
                    "all_targets_aligned": False,
                    "per_target_alignment": [
                        {"uid": tid, "aligned": False, "justification": f"deterministic_{contradiction_reason}"}
                        for tid in ca_targets
                    ],
                    "gold_frame": "baseline_characteristics" if authored_frame == "efficacy_outcomes" else "efficacy_outcomes",
                    "anchor_span": "",
                    "span_verified": False,
                    "bridge": "",
                    "novel_bridge_tokens": [],
                    "bridge_grounded_in_span": False,
                    "bridge_grounded_in_gold": False,
                    "has_unmaterialized_qualifier": False,
                    "rejection_reasons": [contradiction_reason],
                    "admitted": False,
                }
                audit_trail.append({"anchor_uid": ca_uid, "target_uids": ca_targets, "admitted": False, "reasons": eval_obj["rejection_reasons"]})
                last_eval = eval_obj
                continue

            ver_prompt = (
                f"Frozen Blinded Question q_0: {q0}\n"
                f"Authored Frame: {authored_frame}\n\n"
                f"Masked Results Anchor Paragraph ({ca_uid}):\n{anchor_for_prompt}\n\n"
                f"Gold Target Table(s) ({len(ca_targets)} total):\n"
                f"{json.dumps(gold_target_summaries, ensure_ascii=False)}\n\n"
                "Instructions:\n"
                "1. Check EACH gold target table individually on BOTH clinical endpoint/domain AND unit of analysis: "
                "does the table DIRECTLY report the specific clinical outcome/construct AND measurement unit asked by q_0? "
                "REJECT (aligned=false, endpoint_and_unit_aligned=false) if:\n"
                "   - efficacy q_0 hits a pure baseline-demographics table;\n"
                "   - q_0 asks for one named clinical domain (e.g. mental health) while the table measures ONLY a companion construct (e.g. family functioning without mental health);\n"
                "   - q_0 asks for one unit of analysis (e.g. number of episodes) while the table reports a different unit (e.g. patients grouped by severity grade);\n"
                "   - q_0 asks for postprandial/fasting state absent from the table's caption and measured labels.\n"
                "2. Copy ONE exact VERBATIM substring (>= 25 chars) from the Masked Results Anchor Paragraph "
                "above that links to the gold target table(s).\n"
                "3. Extract a concise unmaterialized_bridge_qualifier (<= 14 words) from that verbatim span "
                "with concrete clinical/statistical terms NOT already in q_0 that appear in the gold table(s).\n"
                "4. Set gold_frame to ONE single value from: baseline_characteristics, efficacy_outcomes, "
                "safety_or_secondary, or other (never return pipe-separated values).\n"
                "Return strict JSON:\n"
                "{\n"
                '  "per_target_alignment": [{"uid": "T...", "aligned": true, "endpoint_and_unit_aligned": true, "justification": "..."}],\n'
                '  "all_targets_aligned": true,\n'
                '  "gold_frame": "efficacy_outcomes",\n'
                '  "anchor_evidence_span": "exact verbatim substring from anchor...",\n'
                '  "unmaterialized_bridge_qualifier": "short novel qualifier from span..."\n'
                "}"
            )
            ver_res = llm.call_json(
                role_tag=f"strict_verifier_v5:{pmcid}:{ca_uid}",
                system_prompt=STRICT_VERIFIER_SYSTEM,
                user_prompt=ver_prompt,
                max_tokens=360,
            )["parsed"]

            raw_pta = ver_res.get("per_target_alignment")
            pta_by_uid: dict[str, dict] = {}
            if isinstance(raw_pta, list):
                for entry in raw_pta:
                    if isinstance(entry, dict) and isinstance(entry.get("uid"), str):
                        # Round-4 P2-1: Require explicit literal JSON Boolean `True` (reject omitted or string "false")!
                        aligned_ok = entry.get("aligned") is True
                        ep_ok = entry.get("endpoint_and_unit_aligned") is True
                        pta_by_uid[entry["uid"].strip()] = {
                            "uid": entry["uid"].strip(),
                            "aligned": aligned_ok and ep_ok,
                            "endpoint_and_unit_aligned": ep_ok,
                            "justification": str(entry.get("justification", ""))[:180],
                        }
            per_target_alignment = [
                pta_by_uid.get(
                    tid,
                    {"uid": tid, "aligned": False, "endpoint_and_unit_aligned": False, "justification": "missing_verifier_judgment"},
                )
                for tid in ca_targets
            ]
            all_targets_aligned = (
                ver_res.get("all_targets_aligned") is True
                and len(per_target_alignment) == len(ca_targets)
                and all(item["aligned"] is True and item.get("endpoint_and_unit_aligned") is True for item in per_target_alignment)
            )

            gold_frame = str(ver_res.get("gold_frame") or "other").strip().lower()
            if gold_frame not in ("baseline_characteristics", "efficacy_outcomes", "safety_or_secondary", "other"):
                if any(BASELINE_FRAME_RE.search(c) for c in gold_caps) and not any(STAT_TEST_OR_OUTCOME_ONLY_RE.search(c) for c in gold_caps):
                    gold_frame = "baseline_characteristics"
                elif any(SAFETY_FRAME_RE.search(c) for c in gold_caps):
                    gold_frame = "safety_or_secondary"
                else:
                    gold_frame = "efficacy_outcomes"

            anchor_span = parser_mod.mask_text(str(ver_res.get("anchor_evidence_span") or "").strip())
            span_verified = _verify_verbatim_span(anchor_span, anchor_full_masked)

            bridge = parser_mod.mask_text(str(ver_res.get("unmaterialized_bridge_qualifier") or "").strip())
            q0_toks = _salient_tokens(q0)
            q0_stems = _stem_set(q0_toks)
            bridge_toks = _salient_tokens(bridge)
            bridge_stems = _stem_set(bridge_toks)
            novel_bridge_tokens = sorted(t for t in bridge_toks if _norm_stem(t) not in q0_stems)
            span_stems = _stem_set(_salient_tokens(anchor_span)) if span_verified else set()
            bridge_grounded_in_span = bool(bridge_stems & span_stems)
            bridge_grounded_in_gold = bool((bridge_stems - q0_stems) & gold_primary_stems) or bool(bridge_stems & gold_primary_stems)
            has_unmaterialized_qualifier = (
                span_verified
                and bool(novel_bridge_tokens)
                and bridge_grounded_in_span
                and bridge_grounded_in_gold
            )

            rejection_reasons: list[str] = []
            if not all_targets_aligned:
                rejection_reasons.append("not_aligned_all_targets")
            if ca_h <= 0 or ca["gate_pool_size"] < 2:
                rejection_reasons.append("insufficient_pool_or_h")
            if not span_verified:
                rejection_reasons.append("unverified_anchor_evidence_span")
            if not novel_bridge_tokens:
                rejection_reasons.append("no_novel_unmaterialized_qualifier")
            elif not bridge_grounded_in_span:
                rejection_reasons.append("bridge_not_grounded_in_anchor_span")
            elif not bridge_grounded_in_gold:
                rejection_reasons.append("bridge_not_grounded_in_gold_target")

            admitted_ca = len(rejection_reasons) == 0
            eval_obj = {
                "anchor_uid": ca_uid,
                "target_uids": ca_targets,
                "h_val": ca_h,
                "gate_pool_size": ca["gate_pool_size"],
                "all_targets_aligned": all_targets_aligned,
                "per_target_alignment": per_target_alignment,
                "gold_frame": gold_frame,
                "anchor_span": anchor_span,
                "span_verified": span_verified,
                "bridge": bridge,
                "novel_bridge_tokens": novel_bridge_tokens,
                "bridge_grounded_in_span": bridge_grounded_in_span,
                "bridge_grounded_in_gold": bridge_grounded_in_gold,
                "has_unmaterialized_qualifier": has_unmaterialized_qualifier,
                "rejection_reasons": rejection_reasons,
                "admitted": admitted_ca,
            }
            audit_trail.append({"anchor_uid": ca_uid, "target_uids": ca_targets, "admitted": admitted_ca, "reasons": rejection_reasons})
            last_eval = eval_obj
            if admitted_ca:
                chosen_eval = eval_obj
                break

        final_ev = chosen_eval if chosen_eval is not None else last_eval
        assert final_ev is not None
        admitted = final_ev["admitted"]
        bridge = final_ev["bridge"]
        anchor_span = final_ev["anchor_span"]
        gold_frame = final_ev["gold_frame"]
        q0_materialized = (
            parser_mod.mask_text(f"{q0} Specific evidence qualifier: {bridge}.")
            if admitted and bridge
            else q0
        )
        parser_mod.assert_zero_stream_leaks(
            {"q0": q0, "q0_mat": q0_materialized, "bridge": bridge, "span": anchor_span},
            context_id=f"sealed_q0:{pmcid}",
        )

        # Independently freeze Track-1 Oracle S* BEFORE any retrieval runs!
        frame_map = {
            "baseline_characteristics": "baseline",
            "efficacy_outcomes": "efficacy",
            "safety_or_secondary": "safety",
            "other": "other",
        }
        s_star_facets = _extract_gold_anchor_atoms_for_s_star(anchor_span, bridge, q0) if admitted else []
        frozen_s_star = (
            {
                "search_query": parser_mod.mask_text(f"{bridge} {anchor_span}").strip(),
                "key_facets": s_star_facets,
                "target_frame_type": frame_map.get(gold_frame, "other"),
                "evidence_supported": True,
                "source": "pre_retrieval_verifier_sealed_span_and_bridge",
            }
            if admitted
            else None
        )

        records.append(
            {
                "pmcid": pmcid,
                "has_methods_section": True,
                "blinded_input_hash": blinded_input_hash,
                "authored_frame": authored_frame,
                "gold_frame": gold_frame,
                "query_q0": q0,
                "admitted_gate1b": admitted,
                "rejection_reason": None if admitted else ";".join(final_ev["rejection_reasons"]),
                "gate1b_anchor_uid": final_ev["anchor_uid"],
                "gate1b_target_uids": final_ev["target_uids"],
                "matched_first_results_anchor": final_ev["anchor_uid"] == anchor_sel["selected_anchor_uid"],
                "candidate_anchor_audit_trail": audit_trail,
                "h_target_count": final_ev["h_val"],
                "n_gold_targets": len(final_ev["target_uids"]),
                "per_target_alignment": final_ev["per_target_alignment"],
                "anchor_evidence_span": anchor_span,
                "verbatim_anchor_span_verified": final_ev["span_verified"],
                "unmaterialized_bridge_qualifier": bridge,
                "novel_bridge_tokens": final_ev["novel_bridge_tokens"],
                "bridge_grounded_in_span": final_ev["bridge_grounded_in_span"],
                "bridge_grounded_in_gold": final_ev["bridge_grounded_in_gold"],
                "has_unmaterialized_qualifier": final_ev["has_unmaterialized_qualifier"],
                "query_q0_prematerialized": q0_materialized,
                "frozen_S_star": frozen_s_star,
            }
        )
        if idx % 10 == 0 or idx == len(decidable_papers):
            n_adm = sum(1 for r in records if r["admitted_gate1b"])
            print(f"  Stage 1 unbiased single-q0 + strict verifier: {idx}/{len(decidable_papers)} (admitted={n_adm})", flush=True)

    llm.flush()
    return records


# ---------------------------------------------------------------------------
# Stage 2: Gate 1A Non-Circular 5-Rule Evaluation (Disk Pre-Join Commitment!)
# ---------------------------------------------------------------------------
def extract_apriori_anchor_atoms(anchor_masked_text: str) -> dict:
    """ANCHOR-ONLY deterministic atom extractor on FULL un-truncated masked anchor text."""
    sents = parser_mod.split_sentences(anchor_masked_text)
    xref_sents = [s for s in sents if "[XREF]" in s]
    # P1-S2: NEVER truncate at 450 chars! Keep FULL masked anchor text!
    focus_text = anchor_masked_text.strip()
    xref_clause = " ".join(xref_sents).strip() if xref_sents else focus_text

    atoms: list[dict] = []
    seen_tok_sets: set[tuple[str, ...]] = set()

    def add_atom(kind: str, phrase: str, req_tokens: set[str]) -> None:
        key = tuple(sorted(req_tokens))
        if not key or key in seen_tok_sets:
            return
        seen_tok_sets.add(key)
        atoms.append({"kind": kind, "phrase": phrase, "tokens": list(key)})

    frame_re = re.compile(
        r"\b(baseline\s+characteristics?|demographic\s+characteristics?|socio-?demographic|"
        r"adverse\s+events?|treatment[- ]related\s+adverse\s+events?|safety\s+outcomes?|"
        r"wilcoxon\s+signed[- ]rank|mann[- ]whitney|kaplan[- ]meier|cox\s+(?:regression|proportional)|"
        r"logistic\s+regression|linear\s+mixed|mixed[- ]effects?|subgroup\s+analysis|"
        r"sensitivity\s+analysis|primary\s+(?:outcome|endpoint)s?|secondary\s+(?:outcome|endpoint)s?|"
        r"pharmacokinetic\s+parameters?|mediator\s+analysis|moderator\s+analysis|"
        r"placebo\s+group|treatment\s+group|intervention\s+group|control\s+group|"
        r"training\s+adherence|medical\s+treatment|quality\s+of\s+life)\b",
        re.I,
    )
    for m in frame_re.finditer(focus_text):
        toks = _salient_tokens(m.group(0))
        if not toks:
            toks = parser_mod._norm_tokens(m.group(0))
        add_atom("clinical_frame", m.group(0).strip().lower(), toks)

    raw_toks = [
        t for t in re.findall(r"[a-z][a-z0-9\-]{2,}", re.sub(r"\[(?:XREF|CITE|NUM|LABEL|REF|PTR)\]", " ", focus_text.lower()))
        if t not in CLINICAL_STOPWORDS
    ]
    counts = Counter(raw_toks)
    covered = {t for a in atoms for t in a["tokens"]}
    ranked_terms = sorted(counts.keys(), key=lambda w: (-counts[w], -len(w), w))
    for term in ranked_terms:
        if len(atoms) >= 4:
            break
        if term in covered:
            continue
        add_atom("clinical_term", term, {term})
        covered.add(term)

    atoms = atoms[:4]
    return {
        "focus_clause_full": focus_text,
        "xref_clause_full": xref_clause,
        "atoms": atoms,
    }


def evaluate_gate1a_corpus(
    corpus: dict,
    output_dir: pathlib.Path,
    locked_manifest_path: pathlib.Path | None = None,
) -> dict:
    """Run strictly non-circular Gate 1A with durable on-disk pre-join prediction commitment
    and fixed cohort denominator N + independently signed manifest reconciliation!"""
    fixed_n, _ = validate_locked_corpus(corpus, locked_manifest_path=locked_manifest_path)
    papers = corpus["papers"]

    # === STEP A: PRE-JOIN COMMITMENT (ZERO ACCESS TO asel["target_uids"]!) ===
    apriori_records: list[dict] = []
    for p in papers:
        pmcid = p["pmcid"]
        rec_status = p.get("record_status", "parsed_cc_by_ok")
        asel = p["anchor_selection"]
        status = asel["status"]
        if rec_status != "parsed_cc_by_ok" or status != "decidable":
            apriori_records.append(
                {
                    "pmcid": pmcid,
                    "record_status": rec_status,
                    "status": status if rec_status == "parsed_cc_by_ok" else rec_status,
                }
            )
            continue

        umap = {u["uid"]: u for u in p["units"]}
        anchor_unit = umap[asel["selected_anchor_uid"]]
        gate_uids = asel["gate_pool_uids"]

        atom_spec = extract_apriori_anchor_atoms(anchor_unit["masked_text"])
        atoms = atom_spec["atoms"]
        # P1-S2: Parse COMPLETE frozen anchor text (zero 450-char truncation!)
        q_contract = parser_mod.parse_query_role_contract(atom_spec["focus_clause_full"])

        atom_vectors: dict[str, list[int]] = {}
        h_rel_preds: dict[str, int] = {}
        h_rel_details: dict[str, dict] = {}
        for uid in gate_uids:
            unit = umap[uid]
            prim_txt = render_table_primary_text_for_gate1a(unit)
            prim_toks = parser_mod._norm_tokens(prim_txt)
            vec = [1 if set(a["tokens"]).issubset(prim_toks) else 0 for a in atoms]
            atom_vectors[uid] = vec

            cand_tuples = parser_mod.extract_candidate_role_tuples(unit)
            rel_eval = parser_mod.evaluate_h_rel_apriori(q_contract, cand_tuples)
            h_rel_preds[uid] = int(rel_eval["pred"])
            h_rel_details[uid] = rel_eval

        per_paper_digest = sha256_json(
            {
                "pmcid": pmcid,
                "anchor_uid": asel["selected_anchor_uid"],
                "atoms": atoms,
                "q_contract": q_contract,
                "atom_vectors": atom_vectors,
                "h_rel_preds": h_rel_preds,
            }
        )
        apriori_records.append(
            {
                "pmcid": pmcid,
                "record_status": rec_status,
                "status": "decidable",
                "anchor_uid": asel["selected_anchor_uid"],
                "gate_pool_uids": gate_uids,
                "pre_join_commitment_digest": per_paper_digest,
                "atoms": atoms,
                "q_contract": q_contract,
                "atom_vectors": atom_vectors,
                "h_rel_preds": h_rel_preds,
                "h_rel_details": h_rel_details,
            }
        )

    # DURABLY PERSIST PRE-JOIN PREDICTIONS TO DISK BEFORE STEP B OPENS GOLD target_uids!
    pre_join_payload = {
        "schema_version": "Wing2Gate1aAprioriPredictions@v2",
        "fixed_cohort_size": fixed_n,
        "predictions": apriori_records,
    }
    pre_join_bytes = (json.dumps(pre_join_payload, indent=2, sort_keys=True, ensure_ascii=False) + "\n").encode("utf-8")
    pre_join_path = output_dir / "gate1a_apriori_predictions.json"
    atomic_write_bytes(pre_join_path, pre_join_bytes)
    pre_join_file_sha256 = sha256_bytes(pre_join_bytes)

    # === STEP B: RELOAD PERSISTED PRE-JOIN PREDICTIONS & JOIN AGAINST INDEPENDENT GOLD P_q* ===
    reloaded = json.loads(pre_join_path.read_text(encoding="utf-8"))
    paper_by_pmcid = {p["pmcid"]: p for p in papers}
    per_paper: list[dict] = []
    n_decidable = 0
    n_unresolved = 0
    n_verified_absent = 0
    x_in_pool_or = 0
    x_unique_or_with_type = 0
    x_unique_or_without_type = 0
    x_multi_or = 0
    x_unique_rel_without_type = 0
    rule_set_histogram: Counter[str] = Counter()

    for pred in reloaded["predictions"]:
        pmcid = pred["pmcid"]
        status = pred["status"]
        if status != "decidable":
            if status == "verified_no_qualifying_structure":
                n_verified_absent += 1
            else:
                n_unresolved += 1
            per_paper.append({"pmcid": pmcid, "record_status": pred["record_status"], "status": status})
            continue

        n_decidable += 1
        asel = paper_by_pmcid[pmcid]["anchor_selection"]
        gold_set = set(asel["target_uids"])
        five = parser_mod.evaluate_symmetric_five_rules(
            gate_uids=pred["gate_pool_uids"],
            gold_target_uids=gold_set,
            atom_vectors=pred["atom_vectors"],
            h_rel_preds=pred["h_rel_preds"],
        )
        if five["in_pool_or_compatible"]:
            x_in_pool_or += 1
        if five["uniquely_identifiable_or_with_type"]:
            x_unique_or_with_type += 1
        if five["uniquely_identifiable_or_without_type"]:
            x_unique_or_without_type += 1
        if five["multi_target_or"]:
            x_multi_or += 1
        if five["uniquely_identifiable_rel_without_type"]:
            x_unique_rel_without_type += 1
        rule_set_histogram["+".join(five["compatible_rules"]) or "NONE"] += 1

        per_paper.append(
            {
                "pmcid": pmcid,
                "record_status": pred["record_status"],
                "status": "decidable",
                "anchor_uid": pred["anchor_uid"],
                "gate_pool_size": asel["gate_pool_size"],
                "n_targets": asel["n_targets"],
                "gold_target_uids": asel["target_uids"],
                "pre_join_commitment_digest": pred["pre_join_commitment_digest"],
                "atoms": pred["atoms"],
                "atom_vectors": pred["atom_vectors"],
                "h_rel_preds": pred["h_rel_preds"],
                "h_rel_details": pred["h_rel_details"],
                "five_rule_eval": five,
            }
        )

    gate1a_verdict = stats_mod.evaluate_gate1a(
        n_total=fixed_n,
        n_decidable=n_decidable,
        n_unresolved=n_unresolved,
        x_identifiable_or=x_unique_or_without_type,
        x_multi_or=x_multi_or,
    )
    return {
        "fixed_cohort_size_N": fixed_n,
        "n_total": fixed_n,
        "n_decidable": n_decidable,
        "n_unresolved": n_unresolved,
        "n_verified_absent": n_verified_absent,
        "pre_join_predictions_file": pre_join_path.name,
        "pre_join_predictions_sha256": pre_join_file_sha256,
        "counts": {
            "in_pool_or_compatible": x_in_pool_or,
            "uniquely_identifiable_or_with_type": x_unique_or_with_type,
            "uniquely_identifiable_or_without_type": x_unique_or_without_type,
            "multi_target_or": x_multi_or,
            "uniquely_identifiable_rel_without_type": x_unique_rel_without_type,
        },
        "in_pool_or_wilson_95": [round(x, 6) for x in stats_mod.wilson_ci(x_in_pool_or, n_decidable)],
        "unique_rel_wilson_95": [round(x, 6) for x in stats_mod.wilson_ci(x_unique_rel_without_type, n_decidable)],
        "compatible_rule_set_histogram": dict(rule_set_histogram.most_common()),
        "table_4_8_verdict": gate1a_verdict,
        "per_paper": per_paper,
    }


# ---------------------------------------------------------------------------
# Stage 3 & 4: Pinned Offline Encoders, Frontier Extraction, Symmetric Donor Bank,
#              Shared Certified Gate + Frozen (-c_d(q0,d), UID) Ordering!
# ---------------------------------------------------------------------------
FRONTIER_SYSTEM = (
    "You are a clinical-trial evidence frontier extractor reading ONE retrieved <=512-token passage chunk. "
    "NEVER repeat or paraphrase the question q_0, and NEVER use snake_case identifiers. "
    "Extract ONLY NEW concrete clinical entities, outcome variables, statistical tests, subgroup "
    "labels, measurement scales, arm names, or quantitative findings stated EXPLICITLY in the "
    "retrieved passage chunk that pinpoint the specific target table answering q_0. "
    "If the passage chunk does NOT contain specific clinical results/clues answering q_0, set "
    '"evidence_supported": false and return empty key_facets and empty passage_evidence_query. '
    "Return ONLY strict JSON with NO numbered Table/Figure references."
)

REWRITE_SYSTEM = (
    "You are a single-step clinical-trial table query rewriter (zero body reads). "
    "Given ONLY the clinical query q_0 and the paper's masked title, expand q_0 into a precise "
    "clinical table search query and 2-4 concise clinical facet phrases for matching the target table directly. "
    "Return ONLY strict JSON with NO numbered Table/Figure references."
)


class RetrievalEngine:
    """Unified wrapper over pinned offline ONNX dense encoders and zero-LLM BM25Okapi."""

    def __init__(self, name: str, query_prefix: str = "", manifest: dict | None = None):
        self.name = name
        self.query_prefix = query_prefix
        self.is_lexical = name == "BM25Okapi"
        self._embedder = None
        self.pinned_local_dir: str | None = None
        if not self.is_lexical:
            if manifest is None or name not in (manifest.get("encoders") or {}):
                raise ValueError(f"Offline pinned encoder directory missing in manifest for {name!r}")
            self.pinned_local_dir = manifest["encoders"][name]["local_dir"]
            self._embedder = TextEmbedding(
                model_name=name,
                specific_model_path=self.pinned_local_dir,
                local_files_only=True,
            )

    def encode_docs(self, texts: list[str]) -> Any:
        if self.is_lexical:
            tokenized = [re.findall(r"[a-z0-9\-]+", t.lower()) for t in texts]
            return BM25Okapi(tokenized) if tokenized else None
        if not texts:
            return np.zeros((0, 1), dtype=np.float32)
        vecs = np.array(list(self._embedder.embed(texts)), dtype=np.float32)
        norms = np.linalg.norm(vecs, axis=1, keepdims=True)
        return vecs / np.maximum(norms, 1e-12)

    def score_query(self, query: str, doc_index: Any, n_docs: int) -> np.ndarray:
        if n_docs == 0:
            return np.zeros(0, dtype=np.float64)
        if not query.strip():
            return np.zeros(n_docs, dtype=np.float64)
        if self.is_lexical:
            q_toks = re.findall(r"[a-z0-9\-]+", query.lower())
            raw = np.array(doc_index.get_scores(q_toks), dtype=np.float64)
            mx = float(np.max(raw)) if len(raw) else 0.0
            return raw / mx if mx > 1e-12 else raw
        q_text = f"{self.query_prefix}{query}" if self.query_prefix else query
        qv = np.array(next(self._embedder.embed([q_text])), dtype=np.float32)
        qv = qv / max(float(np.linalg.norm(qv)), 1e-12)
        return (doc_index @ qv).astype(np.float64)


def _deterministic_rank_chunks(chunks: list[dict], scores: np.ndarray) -> list[tuple[dict, float]]:
    """Shared deterministic ranking with strict (-score, chunk_id) tie-breaking."""
    paired = [(chunks[i], float(scores[i])) for i in range(len(chunks))]
    paired.sort(key=lambda x: (-round(x[1], 10), x[0]["chunk_id"]))
    return paired


def _address_table_chunks(
    *,
    table_chunks: list[dict],
    addr_scores: np.ndarray,
    max_chunk_reads: int,
) -> list[dict]:
    """Select up to max_chunk_reads <=512-token table chunks:
    covers top-scoring chunk of distinct tables first, then continuation chunks if budget remains."""
    ranked = _deterministic_rank_chunks(table_chunks, addr_scores)
    selected: list[dict] = []
    seen_tables: set[str] = set()
    deferred: list[dict] = []
    for ch, _ in ranked:
        if len(selected) >= max_chunk_reads:
            break
        uid = ch["unit_uid"]
        if uid not in seen_tables:
            seen_tables.add(uid)
            selected.append(ch)
        else:
            deferred.append(ch)
    for ch in deferred:
        if len(selected) >= max_chunk_reads:
            break
        selected.append(ch)
    return selected


def _compute_frozen_table_scores(table_uids: list[str], table_chunks: list[dict], q0_chunk_scores: np.ndarray) -> dict[str, float]:
    """ONE frozen arm-independent base content score c_d(q_0, T) = max_{c in chunks(T)} sim(q_0, c)."""
    best: dict[str, float] = {uid: -1e9 for uid in table_uids}
    for ch, sc in zip(table_chunks, q0_chunk_scores):
        uid = ch["unit_uid"]
        f_sc = float(sc)
        if f_sc > best[uid]:
            best[uid] = f_sc
    return best


def _ordered_gold_prefix(gold_set: set[str], frozen_c_d: dict[str, float], k_out: int = K_OUT_DEPLOY) -> list[str]:
    """Independently constructed ordered gold prefix p* under the EXACT frozen (-c_d(q_0, d), UID) order."""
    h_needed = min(k_out, len(gold_set))
    ordered = sorted(gold_set, key=lambda u: (-round(frozen_c_d[u], 10), u))
    return ordered[:h_needed]


def _verify_returned_table_certificate(
    *,
    table_uid: str,
    returned_chunks: list[dict],
    q0: str,
    q0_contract: dict,
    active_spec: dict | None,
) -> dict:
    """SHARED deterministic post-read eligibility gate operating STRICTLY on returned chunk text!
    ZERO access to unread chunks or full table rows! NEVER re-ranks candidates — returns boolean
    certification decision + auditable evidence trace.
    """
    assert returned_chunks, f"Cannot verify unread table {table_uid}"
    assert all(ch["kind"] == "table" and ch["unit_uid"] == table_uid for ch in returned_chunks)
    returned_primary = " ".join(ch["primary_text"] for ch in returned_chunks if ch.get("primary_text")).strip()
    caption_title = returned_chunks[0].get("caption_title", "")
    prim_toks = parser_mod._norm_tokens(returned_primary)
    prim_stems = _stem_set(prim_toks)
    cap_toks = parser_mod._norm_tokens(caption_title)

    # 1. Explicit negative contrast exclusion (e.g. PMC-04 "as distinct from video utility for trainees")
    excl = set(q0_contract.get("excluded_contrast_tokens") or [])
    if excl and excl.issubset(cap_toks):
        return {
            "uid": table_uid,
            "certified": False,
            "reason": "excluded_contrast_in_returned_caption",
            "n_facets_supported": 0,
            "n_facets_total": 0,
        }

    # 2. Check qualification against active_spec (Arm 1: Hop-1 frontier, Arm 2: donor frontier, Arm 3: rewrite)
    if active_spec and active_spec.get("evidence_supported"):
        frame = str(active_spec.get("target_frame_type") or "other").lower()
        # Symmetric frame contradiction check on returned caption title
        if caption_title:
            if frame == "baseline" and STAT_TEST_OR_OUTCOME_ONLY_RE.search(caption_title) and not BASELINE_FRAME_RE.search(caption_title):
                return {
                    "uid": table_uid,
                    "certified": False,
                    "reason": "frame_contradiction_baseline_vs_outcome_caption",
                    "n_facets_supported": 0,
                    "n_facets_total": len(active_spec.get("key_facets") or []),
                }
            if frame == "safety" and BASELINE_FRAME_RE.search(caption_title) and not SAFETY_FRAME_RE.search(caption_title):
                return {
                    "uid": table_uid,
                    "certified": False,
                    "reason": "frame_contradiction_safety_vs_baseline_caption",
                    "n_facets_supported": 0,
                    "n_facets_total": len(active_spec.get("key_facets") or []),
                }

        valid_facets = [f for f in (active_spec.get("key_facets") or []) if _salient_tokens(f)]
        if valid_facets:
            n_hit = 0
            matched_facets: list[str] = []
            for f in valid_facets:
                f_stems = _stem_set(_salient_tokens(f))
                req = 1 if len(f_stems) <= 2 else 2
                if len(f_stems & prim_stems) >= req:
                    n_hit += 1
                    matched_facets.append(f)
            min_required_facets = max(1, math.ceil(0.50 * len(valid_facets)))
            cert = n_hit >= min_required_facets
            return {
                "uid": table_uid,
                "certified": cert,
                "reason": "certified_active_facets" if cert else "insufficient_active_facet_support",
                "n_facets_supported": n_hit,
                "n_facets_total": len(valid_facets),
                "matched_facets": matched_facets,
            }

        # Active spec had search_query without structured facets
        sq_stems = _stem_set(_salient_tokens(active_spec.get("search_query") or ""))
        overlap = len(sq_stems & prim_stems) / max(1, len(sq_stems)) if sq_stems else 0.0
        cert = bool(sq_stems) and (len(sq_stems & prim_stems) >= 2 or overlap >= 0.25)
        return {
            "uid": table_uid,
            "certified": cert,
            "reason": "certified_active_query" if cert else "insufficient_active_query_support",
            "n_facets_supported": int(cert),
            "n_facets_total": 1 if sq_stems else 0,
            "query_overlap": round(overlap, 4),
        }

    # 3. Shared empty-frontier fallback (identical for Arm 1 & Arm 2 when fallback triggered!)
    q_stems = _stem_set(_salient_tokens(q0))
    n_q_hit = len(q_stems & prim_stems)
    q_overlap = n_q_hit / max(1, len(q_stems)) if q_stems else 0.0
    cert = bool(q_stems) and (n_q_hit >= 2 or q_overlap >= 0.20)
    return {
        "uid": table_uid,
        "certified": cert,
        "reason": "certified_q0_fallback" if cert else "insufficient_q0_fallback_support",
        "n_facets_supported": 0,
        "n_facets_total": 0,
        "q0_overlap": round(q_overlap, 4),
    }


def _shared_terminal_select(
    *,
    read_chunks: list[dict],
    frozen_c_d: dict[str, float],
    q0: str,
    q0_contract: dict,
    active_spec: dict | None,
    k_out: int = K_OUT_DEPLOY,
) -> dict:
    """P0-1 + P0-2 compliant terminal selector:
    1. Groups ONLY actually returned chunks by table UID (zero unread table access!).
    2. Applies ONE shared deterministic post-read eligibility gate to produce certified set R_cert.
    3. Sorts R_cert STRICTLY by the pre-frozen arm-independent (-c_d(q_0, T), T) order!
    4. Permits short certified deliveries (|L| <= k_out, including |L|=1 or |L|=0 abstention).
    5. Also computes unfiltered addressing-only ordering over all read tables under (-c_d(q_0, T), T).
    """
    chunks_by_uid: dict[str, list[dict]] = {}
    for ch in read_chunks:
        chunks_by_uid.setdefault(ch["unit_uid"], []).append(ch)
    read_table_uids = list(chunks_by_uid.keys())

    cert_traces: list[dict] = []
    certified_uids: list[str] = []
    for uid in read_table_uids:
        tr = _verify_returned_table_certificate(
            table_uid=uid,
            returned_chunks=chunks_by_uid[uid],
            q0=q0,
            q0_contract=q0_contract,
            active_spec=active_spec,
        )
        tr["frozen_c_d"] = round(frozen_c_d[uid], 8)
        cert_traces.append(tr)
        if tr["certified"]:
            certified_uids.append(uid)

    # STRICT frozen (-c_d(q_0, T), T) ordering — ZERO arm-specific re-ranking!
    certified_sorted = sorted(certified_uids, key=lambda u: (-round(frozen_c_d[u], 10), u))
    delivered_L = certified_sorted[:k_out]

    # Unfiltered addressing-only diagnostic under EXACT SAME frozen (-c_d(q_0, T), T)
    unfiltered_sorted = sorted(read_table_uids, key=lambda u: (-round(frozen_c_d[u], 10), u))
    addressing_only_L = unfiltered_sorted[:k_out]

    return {
        "read_table_uids": read_table_uids,
        "certified_table_uids": certified_sorted,
        "delivered_L": delivered_L,
        "addressing_only_L": addressing_only_L,
        "certification_traces": cert_traces,
    }


def _evaluate_delivery_metrics(
    *,
    delivered_L: list[str],
    addressing_only_L: list[str],
    read_table_uids: list[str],
    gold_set: set[str],
    p_star: list[str],
) -> dict:
    """Exact sequence-level prefix consistency + true full-list zero-leakage (ZERO hardcoding!)."""
    h_needed = len(p_star)
    # P0-1: STRICT ordered sequence equality L_{1:h} == p*
    ordered_prefix_hit = h_needed > 0 and len(delivered_L) >= h_needed and delivered_L[:h_needed] == p_star
    # P0-2: TRUE full-list zero-leakage check + offending UIDs
    offending_leak_uids = [u for u in delivered_L if u not in gold_set]
    zero_out_of_set_emission = len(offending_leak_uids) == 0
    non_empty_clean_delivery = len(delivered_L) > 0 and zero_out_of_set_emission
    clean_abstention = len(delivered_L) == 0
    # Strict joint endpoint (Proposal Table 4-4): ordered prefix match AND zero out-of-set leakage in L!
    strict_certified_prefix_hit = ordered_prefix_hit and zero_out_of_set_emission
    # Diagnostics
    addressing_only_ordered_prefix_hit = (
        h_needed > 0 and len(addressing_only_L) >= h_needed and addressing_only_L[:h_needed] == p_star
    )
    gold_prefix_in_reads = h_needed > 0 and set(p_star).issubset(set(read_table_uids))
    top1_hit = bool(delivered_L and delivered_L[0] == p_star[0]) if p_star else False
    full_gold_recall_in_L = gold_set.issubset(set(delivered_L))
    return {
        "ordered_prefix_hit": int(ordered_prefix_hit),
        "strict_certified_prefix_hit": int(strict_certified_prefix_hit),
        # P0-2: Registered definition all(d in P* for d in L) (true for empty list L=[])
        "full_list_L_zero_leakage": bool(zero_out_of_set_emission),
        "non_empty_clean_delivery": bool(non_empty_clean_delivery),
        "zero_out_of_set_emission": bool(zero_out_of_set_emission),
        "clean_abstention": bool(clean_abstention),
        "offending_leak_uids": offending_leak_uids,
        "addressing_only_ordered_prefix_hit": int(addressing_only_ordered_prefix_hit),
        "gold_prefix_in_reads": int(gold_prefix_in_reads),
        "top1_hit": int(top1_hit),
        "full_gold_recall_in_L": int(full_gold_recall_in_L),
    }


def _classify_failure_v2(
    *,
    metrics: dict,
    p_star: list[str],
    gold_set: set[str],
    read_chunks: list[dict],
    certified_uids: list[str],
    delivered_L: list[str],
    q0: str,
) -> str:
    """Auditable failure attribution taxonomy with genuinely reachable 'unknown' (Proposal Table 4-3)."""
    if metrics["strict_certified_prefix_hit"]:
        return "none_success"
    if metrics["ordered_prefix_hit"] and not metrics["zero_out_of_set_emission"]:
        return "terminal_tail_leakage"
    read_table_set = {ch["unit_uid"] for ch in read_chunks}
    if not set(p_star).issubset(read_table_set):
        return "addressing_miss"

    # All p_star tables WERE read (at least 1 chunk each). Inspect returned chunks ONLY!
    chunks_by_uid: dict[str, list[dict]] = {}
    for ch in read_chunks:
        chunks_by_uid.setdefault(ch["unit_uid"], []).append(ch)

    cert_set = set(certified_uids)
    # Did a wrong table get certified and displace p_star, sharing q0 subject terms (role misbinding)?
    wrong_delivered = [u for u in delivered_L if u not in gold_set]
    q_stems = _stem_set(_salient_tokens(q0))
    if wrong_delivered:
        for w in wrong_delivered:
            w_text = " ".join(c["primary_text"] for c in chunks_by_uid.get(w, []))
            w_stems = _stem_set(_salient_tokens(w_text))
            if q_stems and (len(q_stems & w_stems) / len(q_stems)) >= 0.40:
                return "intra_sentence_relation_misbinding"
        if set(p_star).issubset(cert_set):
            return "terminal_selection_or_leakage"

    # If p_star was read AND certified, yet still failed prefix (wrong order or displaced)
    if set(p_star).issubset(cert_set):
        return "terminal_selection_or_leakage"

    # p_star was read, NOT certified: check if gold table had unread continuation chunks or ambiguous rejection
    gold_had_unread_chunks = any(
        len(chunks_by_uid.get(g, [])) < chunks_by_uid[g][0]["total_chunks_for_unit"]
        for g in p_star
        if g in chunks_by_uid and chunks_by_uid[g]
    )
    if gold_had_unread_chunks or len(delivered_L) == 0:
        # Cannot uniquely isolate whether unread tail rows or certificate strictness caused failure
        return "unknown"
    return "unknown"


def extract_frontier_with_llm(llm: LocalPinnedLLM, pmcid: str, chunk_id: str, q0: str, chunk_text: str) -> dict:
    prompt = (
        f"Clinical Query q_0: {q0}\n"
        f"Retrieved Narrative Chunk ({chunk_id}): {chunk_text}\n\n"
        "Extract ONLY NEW concrete clinical clues stated EXPLICITLY in the Retrieved Narrative Chunk "
        "(specific endpoints, statistical tests, subgroups, drugs/arms, scores, or demographic metrics) "
        "that pinpoint the exact target table answering q_0. Do NOT copy or paraphrase q_0. "
        "Provide 3 concise natural space-separated clinical phrases (1-3 words each) in key_facets (never snake_case). "
        "If the passage chunk has no concrete new evidence clues for q_0, set evidence_supported to false.\n"
        "Return strict JSON (NO table/figure numbers):\n"
        '{"passage_evidence_query": "...", "key_facets": ["phrase 1", "phrase 2", "phrase 3"], '
        '"target_frame_type": "baseline|efficacy|safety|subgroup|other", "evidence_supported": true}'
    )
    res = llm.call_json(
        role_tag=f"frontier_E_v4:{pmcid}:{chunk_id}",
        system_prompt=FRONTIER_SYSTEM,
        user_prompt=prompt,
        max_tokens=220,
    )["parsed"]

    sq = re.sub(r"_+", " ", str(res.get("passage_evidence_query") or res.get("search_query") or "")).strip()
    facets = [
        re.sub(r"_+", " ", str(x)).strip()
        for x in (res.get("key_facets") or [])
        if isinstance(x, str) and x.strip()
    ][:3]
    supported = bool(res.get("evidence_supported", bool(sq or facets)))
    frame = str(res.get("target_frame_type", "other") or "other").strip().lower()
    if frame not in ("baseline", "efficacy", "safety", "subgroup", "other"):
        frame = "other"

    # P1-S8 anti-q0-parroting enforcement: reject search_query identical to q0 without novel passage terms!
    q0_stems = _stem_set(_salient_tokens(q0))
    chunk_stems = _stem_set(_salient_tokens(chunk_text))
    grounded_facets: list[str] = []
    for f in facets:
        f_stems = _stem_set(_salient_tokens(f))
        if f_stems and (f_stems & chunk_stems):
            grounded_facets.append(f)

    sq_stems = _stem_set(_salient_tokens(sq))
    novel_sq_stems = (sq_stems & chunk_stems) - q0_stems
    parroted = _normalize_ws(sq) == _normalize_ws(q0) or (bool(sq_stems) and not novel_sq_stems)
    if parroted:
        # Rebuild search_query strictly from passage-grounded facets rather than parroted q_0!
        sq = " ".join(grounded_facets).strip()

    if not supported or (not grounded_facets and not novel_sq_stems):
        return {
            **EMPTY_FRONTIER,
            "target_frame_type": frame,
            "parroted_q0_rejected": bool(parroted),
        }

    return {
        "search_query": sq,
        "key_facets": grounded_facets,
        "target_frame_type": frame,
        "evidence_supported": True,
        "parroted_q0_rejected": bool(parroted),
    }


def extract_frontier_lexical_zero_llm(q0: str, chunk_text: str) -> dict:
    """100% ZERO-LLM lexical Hop-1 frontier extractor for BM25Okapi secondary ablation (P1-S8)."""
    q0_stems = _stem_set(_salient_tokens(q0))
    raw_toks = [
        t for t in re.findall(r"[a-z][a-z0-9\-]{2,}", re.sub(r"\[(?:XREF|CITE|NUM|LABEL|REF|PTR)\]", " ", chunk_text.lower()))
        if t not in CLINICAL_STOPWORDS
    ]
    novel_counts = Counter(t for t in raw_toks if _norm_stem(t) not in q0_stems)
    top_terms = [t for t, _ in sorted(novel_counts.items(), key=lambda kv: (-kv[1], -len(kv[0]), kv[0]))[:4]]
    if not top_terms:
        return {**EMPTY_FRONTIER, "lexical_zero_llm": True}
    frame = "baseline" if BASELINE_FRAME_RE.search(chunk_text) else ("safety" if SAFETY_FRAME_RE.search(chunk_text) else "efficacy")
    return {
        "search_query": " ".join(top_terms),
        "key_facets": top_terms[:3],
        "target_frame_type": frame,
        "evidence_supported": True,
        "lexical_zero_llm": True,
    }


def rewrite_q0_with_llm(llm: LocalPinnedLLM, pmcid: str, q0: str, masked_title: str) -> dict:
    prompt = (
        f"Paper Title: {masked_title}\n"
        f"Clinical Query q_0: {q0}\n\n"
        "Rewrite and expand q_0 into a direct clinical table search query and 2-4 concise clinical "
        "facets (using ONLY the title and q_0 above; zero body reads, NO table/figure numbers).\n"
        "Return strict JSON:\n"
        '{"rewritten_query": "...", "key_facets": ["facet 1", "facet 2"], '
        '"target_frame_type": "baseline|efficacy|safety|subgroup|other"}'
    )
    res = llm.call_json(
        role_tag=f"rewrite_E_v2:{pmcid}",
        system_prompt=REWRITE_SYSTEM,
        user_prompt=prompt,
        max_tokens=220,
    )["parsed"]
    rq = re.sub(r"_+", " ", str(res.get("rewritten_query", "") or "")).strip() or q0
    facets = [
        re.sub(r"_+", " ", str(x)).strip()
        for x in (res.get("key_facets") or [])
        if isinstance(x, str) and x.strip()
    ][:4]
    frame = str(res.get("target_frame_type", "other") or "other").strip().lower()
    if frame not in ("baseline", "efficacy", "safety", "subgroup", "other"):
        frame = "baseline" if BASELINE_FRAME_RE.search(q0) else ("safety" if SAFETY_FRAME_RE.search(q0) else "efficacy")
    return {
        "search_query": rq,
        "rewritten_query": rq,
        "key_facets": facets,
        "target_frame_type": frame,
        "evidence_supported": True,
    }


def rewrite_q0_lexical_zero_llm(q0: str, masked_title: str) -> dict:
    """100% ZERO-LLM lexical single-step rewrite (q0 + masked_title only) for BM25Okapi (P1-S8)."""
    q_toks = _salient_tokens(q0)
    t_toks = [t for t in sorted(_salient_tokens(masked_title)) if _norm_stem(t) not in _stem_set(q_toks)]
    facets = sorted(q_toks)[:2] + t_toks[:2]
    rq = f"{q0} {' '.join(t_toks[:5])}".strip()
    frame = "baseline" if BASELINE_FRAME_RE.search(q0) else ("safety" if SAFETY_FRAME_RE.search(q0) else "efficacy")
    return {
        "search_query": rq,
        "rewritten_query": rq,
        "key_facets": facets[:4],
        "target_frame_type": frame,
        "evidence_supported": True,
        "lexical_zero_llm": True,
    }


def select_exact_symmetric_donor(pmcid: str, own_frontier: dict, donor_bank: list[dict]) -> dict:
    """P1-S6: Exact (target_frame_type, len(key_facets)) distinct-paper donor match.
    If Arm 1 lacks support OR no exact distinct donor exists, signals symmetric empty-frontier
    fallback for BOTH Arm 1 and Arm 2!
    """
    if not own_frontier.get("evidence_supported"):
        return {
            "exact_match_found": False,
            "symmetric_fallback_required": True,
            "reason": "arm1_empty_frontier_fallback",
            "donor_pmcid": None,
            "donor_frame_type": None,
            "donor_n_facets": 0,
            "frontier": dict(EMPTY_FRONTIER),
        }

    own_frame = own_frontier["target_frame_type"]
    own_k = len(own_frontier["key_facets"])
    exact_candidates = [
        d
        for d in donor_bank
        if d["pmcid"] != pmcid
        and d["frontier"].get("evidence_supported")
        and d["frontier"]["target_frame_type"] == own_frame
        and len(d["frontier"]["key_facets"]) == own_k
    ]
    if not exact_candidates:
        return {
            "exact_match_found": False,
            "symmetric_fallback_required": True,
            "reason": f"no_exact_distinct_donor_for_frame={own_frame}_k={own_k}",
            "donor_pmcid": None,
            "donor_frame_type": None,
            "donor_n_facets": 0,
            "frontier": dict(EMPTY_FRONTIER),
        }

    chosen = min(
        exact_candidates,
        key=lambda e: hashlib.sha256(f"{pmcid}:{e['pmcid']}".encode("utf-8")).hexdigest(),
    )
    return {
        "exact_match_found": True,
        "symmetric_fallback_required": False,
        "reason": "exact_frame_and_cardinality_distinct_donor",
        "donor_pmcid": chosen["pmcid"],
        "donor_frame_type": chosen["frontier"]["target_frame_type"],
        "donor_n_facets": len(chosen["frontier"]["key_facets"]),
        "frontier": chosen["frontier"],
    }


def _summarize_paired(left: list[int], right: list[int], n_plan: int) -> dict:
    n11 = sum(1 for a, b in zip(left, right) if a == 1 and b == 1)
    n10 = sum(1 for a, b in zip(left, right) if a == 1 and b == 0)
    n01 = sum(1 for a, b in zip(left, right) if a == 0 and b == 1)
    n00 = sum(1 for a, b in zip(left, right) if a == 0 and b == 0)
    return stats_mod.evaluate_gate1b(
        b_follow_only=n10,
        c_rewrite_only=n01,
        both_pass=n11,
        both_fail=n00,
        epsilon=0.05,
        w_star=0.08,
        n_plan=n_plan,
        r_min=R_MIN_THRESHOLD,
    )


def evaluate_gate1b_for_engine(
    *,
    engine: RetrievalEngine,
    admitted_items: list[tuple[dict, dict]],
    llm: LocalPinnedLLM,
    bge_tok: FrozenBgeTokenizer,
    donor_bank: list[dict] | None,
    build_donor_bank: bool,
    n_plan: int,
    run_dual_track_matrix: bool = False,
) -> tuple[dict, list[dict], dict[str, dict]]:
    """Run paired 3-Arm Gate 1B deployment (B_read=4, k_out=2, true <=512 BGE-token chunks)
    + optional genuine 2x2 Dual-Track Oracle/Crossed attribution matrix.
    Returns (summary, produced_donor_bank, reusable_paper_cache_for_stage5).
    """
    # P1-S6: Strict enforcement — NEVER silently construct donor bank when build_donor_bank=False!
    if not build_donor_bank and donor_bank is None:
        raise ValueError(
            f"MANDATORY_DONOR_BANK_MISSING: engine={engine.name} requires a pre-frozen donor_bank when build_donor_bank=False"
        )

    llm_live_before = llm.live_calls
    llm_hits_before = llm.cache_hits

    paper_cache: dict[str, dict] = {}
    arm1_frontiers_for_bank: list[dict] = []
    interim: list[dict] = []

    # Pass 1: Build <=512 BGE-token chunk indexes and execute Hop-1 + Arm 3 rewrite
    for paper, q_rec in admitted_items:
        pmcid = paper["pmcid"]
        q0 = q_rec["query_q0"]
        q0_contract = parser_mod.parse_query_role_contract(q0)
        asel = paper["anchor_selection"]
        gold_uids_list = q_rec.get("gate1b_target_uids") or asel["target_uids"]
        gold_set = set(gold_uids_list)
        gold_anchor_uid = q_rec.get("gate1b_anchor_uid") or asel["selected_anchor_uid"]

        # Addressable <=512 BGE-token narrative chunks
        narr_units = [u for u in paper["units"] if u["kind"] in ("paragraph", "abstract")]
        narr_chunks: list[dict] = []
        for u in narr_units:
            narr_chunks.extend(build_narrative_chunks(u, bge_tok))
        narr_texts = [c["text"] for c in narr_chunks]

        # Addressable <=512 BGE-token structured table chunks (T_d*)
        table_units = [u for u in paper["units"] if u["kind"] == "table"]
        table_uids = [u["uid"] for u in table_units]
        table_chunks: list[dict] = []
        for u in table_units:
            table_chunks.extend(build_table_structured_chunks(u, bge_tok))
        table_texts = [c["text"] for c in table_chunks]

        narr_index = engine.encode_docs(narr_texts)
        table_index = engine.encode_docs(table_texts)

        narr_scores = engine.score_query(q0, narr_index, len(narr_chunks))
        narr_ranked = _deterministic_rank_chunks(narr_chunks, narr_scores)

        table_q0_chunk_scores = engine.score_query(q0, table_index, len(table_chunks))
        frozen_c_d = _compute_frozen_table_scores(table_uids, table_chunks, table_q0_chunk_scores)
        p_star = _ordered_gold_prefix(gold_set, frozen_c_d, K_OUT_DEPLOY)

        # Optional flat table chunks (T_d_hat) for 2x2 Dual-Track matrix on primary encoder
        # P1-S8: Flat-table track keeps the paper's EXACT SAME frozen_c_d and ordered gold prefix p_star!
        flat_bundle: dict | None = None
        if run_dual_track_matrix:
            flat_chunks: list[dict] = []
            for u in table_units:
                flat_chunks.extend(build_table_flat_chunks(u, bge_tok))
            flat_texts = [c["text"] for c in flat_chunks]
            flat_index = engine.encode_docs(flat_texts)
            flat_q0_scores = engine.score_query(q0, flat_index, len(flat_chunks))
            flat_bundle = {
                "table_chunks": flat_chunks,
                "table_index": flat_index,
                "q0_chunk_scores": flat_q0_scores,
            }

        # Natural Hop-1 Read (Read #1 of B_read=4): top-1 narrative chunk (<=512 BGE tokens!)
        hop1_chunk = narr_ranked[0][0]
        hop1_exact_hit = hop1_chunk["unit_uid"] == gold_anchor_uid
        hop1_rank_of_gold = next(
            (r + 1 for r, (ch, _) in enumerate(narr_ranked) if ch["unit_uid"] == gold_anchor_uid),
            -1,
        )

        # Arm 1 frontier & Arm 3 rewrite (ZERO LLM calls for BM25Okapi!)
        if engine.is_lexical:
            arm1_raw_frontier = extract_frontier_lexical_zero_llm(q0, hop1_chunk["text"])
            arm3_rewrite = rewrite_q0_lexical_zero_llm(q0, paper["masked_title"])
        else:
            arm1_raw_frontier = extract_frontier_with_llm(llm, pmcid, hop1_chunk["chunk_id"], q0, hop1_chunk["text"])
            arm3_rewrite = rewrite_q0_with_llm(llm, pmcid, q0, paper["masked_title"])

        arm1_frontiers_for_bank.append({"pmcid": pmcid, "frontier": arm1_raw_frontier})

        # Gold anchor lead chunk for Oracle Track-1 token accounting
        gold_anchor_chunk = next((c for c in narr_chunks if c["unit_uid"] == gold_anchor_uid), hop1_chunk)

        paper_cache[pmcid] = {
            "paper": paper,
            "q_rec": q_rec,
            "q0": q0,
            "q0_contract": q0_contract,
            "gold_set": gold_set,
            "p_star": p_star,
            "narr_chunks": narr_chunks,
            "narr_index": narr_index,
            "narr_ranked_q0": narr_ranked,
            "table_uids": table_uids,
            "table_chunks": table_chunks,
            "table_index": table_index,
            "table_q0_chunk_scores": table_q0_chunk_scores,
            "frozen_c_d": frozen_c_d,
            "flat_bundle": flat_bundle,
        }
        interim.append(
            {
                "pmcid": pmcid,
                "hop1_chunk": hop1_chunk,
                "gold_anchor_chunk": gold_anchor_chunk,
                "hop1_exact_hit": hop1_exact_hit,
                "hop1_rank_of_gold": hop1_rank_of_gold,
                "arm1_raw_frontier": arm1_raw_frontier,
                "arm3_rewrite": arm3_rewrite,
            }
        )

    if not engine.is_lexical:
        llm.flush()
    else:
        assert llm.live_calls == llm_live_before and llm.cache_hits == llm_hits_before, (
            "ZERO_LLM_VIOLATION: BM25Okapi secondary ablation invoked LLM!"
        )

    active_donor_bank = arm1_frontiers_for_bank if build_donor_bank else donor_bank
    assert active_donor_bank is not None

    # Pass 2: Execute Arms 1, 2, 3 (+ 2x2 Dual-Track matrix if enabled)
    per_paper_rows: list[dict] = []

    def execute_spec_arm(
        *,
        spec: dict | None,
        hop1_chunk: dict | None,
        table_chunks: list[dict],
        table_index: Any,
        q0_chunk_scores: np.ndarray,
        frozen_c_d: dict[str, float],
        p_star: list[str],
        gold_set: set[str],
        q0: str,
        q0_contract: dict,
        table_read_cap: int,
        sigma_q_label: str,
    ) -> dict:
        used_fallback = not bool(spec and spec.get("evidence_supported"))
        if not used_fallback and spec is not None:
            addr_q = " ".join([spec.get("search_query", "")] + (spec.get("key_facets") or [])).strip()
            f_scores = engine.score_query(addr_q, table_index, len(table_chunks))
            addr_scores = 0.65 * f_scores + 0.35 * q0_chunk_scores
        else:
            addr_scores = q0_chunk_scores

        read_t_chunks = _address_table_chunks(
            table_chunks=table_chunks,
            addr_scores=addr_scores,
            max_chunk_reads=min(table_read_cap, len(table_chunks)),
        )
        sel = _shared_terminal_select(
            read_chunks=read_t_chunks,
            frozen_c_d=frozen_c_d,
            q0=q0,
            q0_contract=q0_contract,
            active_spec=spec if not used_fallback else None,
            k_out=K_OUT_DEPLOY,
        )
        m_eval = _evaluate_delivery_metrics(
            delivered_L=sel["delivered_L"],
            addressing_only_L=sel["addressing_only_L"],
            read_table_uids=sel["read_table_uids"],
            gold_set=gold_set,
            p_star=p_star,
        )
        fail_attr = _classify_failure_v2(
            metrics=m_eval,
            p_star=p_star,
            gold_set=gold_set,
            read_chunks=read_t_chunks,
            certified_uids=sel["certified_table_uids"],
            delivered_L=sel["delivered_L"],
            q0=q0,
        )
        tot_reads = (1 if hop1_chunk is not None else 0) + len(read_t_chunks)
        tot_tokens = (hop1_chunk["bge_tokens"] if hop1_chunk is not None else 0) + sum(
            c["bge_tokens"] for c in read_t_chunks
        )
        sigma_r = (
            "verified_pass_clean"
            if m_eval["strict_certified_prefix_hit"]
            else (
                "prefix_hit_with_tail_leak"
                if m_eval["ordered_prefix_hit"]
                else (
                    "clean_abstention_no_cert"
                    if m_eval["clean_abstention"]
                    else ("budget_exhausted" if len(read_t_chunks) < len(table_chunks) else "pool_exhausted_miss")
                )
            )
        )
        return {
            **m_eval,
            "hit": m_eval["ordered_prefix_hit"],  # Primary Gate 1B ordered-prefix endpoint L_{1:h} == p*
            "delivered_L": sel["delivered_L"],
            "addressing_only_L": sel["addressing_only_L"],
            "certified_table_uids": sel["certified_table_uids"],
            "read_table_uids": sel["read_table_uids"],
            "read_chunk_ids": ([hop1_chunk["chunk_id"]] if hop1_chunk is not None else [])
            + [c["chunk_id"] for c in read_t_chunks],
            "read_chunk_bge_tokens": ([hop1_chunk["bge_tokens"]] if hop1_chunk is not None else [])
            + [c["bge_tokens"] for c in read_t_chunks],
            "total_reads": tot_reads,
            "total_bge_tokens": tot_tokens,
            "used_empty_frontier_fallback": used_fallback,
            "sigma_Q": sigma_q_label if not used_fallback else "unacquired_symmetric_fallback",
            "sigma_R": sigma_r,
            "failure_attribution": fail_attr,
            "certification_traces": sel["certification_traces"],
        }

    for row in interim:
        pmcid = row["pmcid"]
        pc = paper_cache[pmcid]
        q_rec = pc["q_rec"]
        q0 = pc["q0"]
        q0_contract = pc["q0_contract"]
        gold_set = pc["gold_set"]
        p_star = pc["p_star"]
        table_chunks = pc["table_chunks"]
        table_index = pc["table_index"]
        table_q0_chunk_scores = pc["table_q0_chunk_scores"]
        frozen_c_d = pc["frozen_c_d"]

        # P1-S6: Symmetric donor & fallback coupling between Arm 1 and Arm 2!
        arm1_raw = row["arm1_raw_frontier"]
        donor_pick = select_exact_symmetric_donor(pmcid, arm1_raw, active_donor_bank)
        symmetric_fallback = donor_pick["symmetric_fallback_required"]
        arm1_effective = dict(EMPTY_FRONTIER) if symmetric_fallback else arm1_raw
        arm2_effective = dict(EMPTY_FRONTIER) if symmetric_fallback else donor_pick["frontier"]

        # Arm 1 (Natural Hop-1 + effective frontier + up to 3 table chunk reads = B_read 4)
        res_arm1 = execute_spec_arm(
            spec=arm1_effective,
            hop1_chunk=row["hop1_chunk"],
            table_chunks=table_chunks,
            table_index=table_index,
            q0_chunk_scores=table_q0_chunk_scores,
            frozen_c_d=frozen_c_d,
            p_star=p_star,
            gold_set=gold_set,
            q0=q0,
            q0_contract=q0_contract,
            table_read_cap=B_READ_DEPLOY - 1,
            sigma_q_label="acquired_via_hop1_read",
        )
        res_arm1["symmetric_fallback_applied"] = symmetric_fallback
        res_arm1["symmetric_fallback_reason"] = donor_pick["reason"] if symmetric_fallback else None

        # Arm 2 (Exact same Hop-1 chunk + exact frame/cardinality matched donor + up to 3 table chunk reads)
        res_arm2 = execute_spec_arm(
            spec=arm2_effective,
            hop1_chunk=row["hop1_chunk"],
            table_chunks=table_chunks,
            table_index=table_index,
            q0_chunk_scores=table_q0_chunk_scores,
            frozen_c_d=frozen_c_d,
            p_star=p_star,
            gold_set=gold_set,
            q0=q0,
            q0_contract=q0_contract,
            table_read_cap=B_READ_DEPLOY - 1,
            sigma_q_label="mismatched_donor_frontier",
        )
        # Check donor support against recipient's returned chunks / primary chunks
        donor_facets = arm2_effective.get("key_facets") or []
        recipient_all_stems = set().union(*(_stem_set(_salient_tokens(c["primary_text"])) for c in table_chunks))
        donor_stems = set().union(*(_stem_set(_salient_tokens(f)) for f in donor_facets)) if donor_facets else set()
        res_arm2["donor_pmcid"] = donor_pick["donor_pmcid"]
        res_arm2["donor_match_reason"] = donor_pick["reason"]
        res_arm2["symmetric_fallback_applied"] = symmetric_fallback
        res_arm2["donor_zero_support_in_recipient"] = (
            (len(donor_stems & recipient_all_stems) == 0) if donor_stems else None
        )

        # Arm 3 (ZERO Hop-1 peek! Single-step rewrite + up to 4 table chunk reads = B_read 4)
        res_arm3 = execute_spec_arm(
            spec=row["arm3_rewrite"],
            hop1_chunk=None,
            table_chunks=table_chunks,
            table_index=table_index,
            q0_chunk_scores=table_q0_chunk_scores,
            frozen_c_d=frozen_c_d,
            p_star=p_star,
            gold_set=gold_set,
            q0=q0,
            q0_contract=q0_contract,
            table_read_cap=B_READ_DEPLOY,
            sigma_q_label="query_only_rewrite_no_hop1",
        )

        # Genuine 2x2 Dual-Track Matrix (P1-S8): (S*, T_d*), (S*, T_d_hat), (S_hat, T_d*), (S_hat, T_d_hat)
        dual_track: dict[str, dict] = {}
        if run_dual_track_matrix and q_rec.get("frozen_S_star") and pc["flat_bundle"] is not None:
            s_star = q_rec["frozen_S_star"]
            fb = pc["flat_bundle"]
            # (S*, T_d*): independently frozen gold span/bridge + structured JATS table chunks
            dual_track["S_star_Td_star"] = execute_spec_arm(
                spec=s_star,
                hop1_chunk=row["gold_anchor_chunk"],
                table_chunks=table_chunks,
                table_index=table_index,
                q0_chunk_scores=table_q0_chunk_scores,
                frozen_c_d=frozen_c_d,
                p_star=p_star,
                gold_set=gold_set,
                q0=q0,
                q0_contract=q0_contract,
                table_read_cap=B_READ_DEPLOY - 1,
                sigma_q_label="oracle_frozen_S_star",
            )
            # (S*, T_d_hat): independently frozen gold span/bridge + flat unzoned table chunks
            # Evaluated against the paper's EXACT SAME frozen_c_d and p_star (P1-S8)!
            dual_track["S_star_Td_hat"] = execute_spec_arm(
                spec=s_star,
                hop1_chunk=row["gold_anchor_chunk"],
                table_chunks=fb["table_chunks"],
                table_index=fb["table_index"],
                q0_chunk_scores=fb["q0_chunk_scores"],
                frozen_c_d=frozen_c_d,
                p_star=p_star,
                gold_set=gold_set,
                q0=q0,
                q0_contract=q0_contract,
                table_read_cap=B_READ_DEPLOY - 1,
                sigma_q_label="oracle_frozen_S_star_flat_Td",
            )
            # (S_hat, T_d*): natural Arm 1 self-extracted frontier (raw, before donor fallback) + structured JATS
            dual_track["S_hat_Td_star"] = execute_spec_arm(
                spec=arm1_raw,
                hop1_chunk=row["hop1_chunk"],
                table_chunks=table_chunks,
                table_index=table_index,
                q0_chunk_scores=table_q0_chunk_scores,
                frozen_c_d=frozen_c_d,
                p_star=p_star,
                gold_set=gold_set,
                q0=q0,
                q0_contract=q0_contract,
                table_read_cap=B_READ_DEPLOY - 1,
                sigma_q_label="natural_S_hat_structured_Td",
            )
            # (S_hat, T_d_hat): natural self-extracted frontier + flat unzoned table chunks
            # Evaluated against the paper's EXACT SAME frozen_c_d and p_star (P1-S8)!
            dual_track["S_hat_Td_hat"] = execute_spec_arm(
                spec=arm1_raw,
                hop1_chunk=row["hop1_chunk"],
                table_chunks=fb["table_chunks"],
                table_index=fb["table_index"],
                q0_chunk_scores=fb["q0_chunk_scores"],
                frozen_c_d=frozen_c_d,
                p_star=p_star,
                gold_set=gold_set,
                q0=q0,
                q0_contract=q0_contract,
                table_read_cap=B_READ_DEPLOY - 1,
                sigma_q_label="natural_S_hat_flat_Td",
            )

        per_paper_rows.append(
            {
                "pmcid": pmcid,
                "authored_frame": q_rec["authored_frame"],
                "gold_frame": q_rec["gold_frame"],
                "n_tables": len(pc["table_uids"]),
                "n_table_chunks": len(table_chunks),
                "max_table_chunk_bge_tokens": max((c["bge_tokens"] for c in table_chunks), default=0),
                "gold_target_uids": sorted(gold_set),
                "ordered_gold_prefix_p_star": p_star,
                "h_needed": len(p_star),
                "is_multi_target": len(gold_set) >= 2,
                "is_non_baseline": q_rec["gold_frame"] != "baseline_characteristics",
                "hop1_chunk_id": row["hop1_chunk"]["chunk_id"],
                "hop1_uid": row["hop1_chunk"]["unit_uid"],
                "gold_anchor_uid": q_rec.get("gate1b_anchor_uid") or pc["paper"]["anchor_selection"]["selected_anchor_uid"],
                "matched_first_results_anchor": bool(q_rec.get("matched_first_results_anchor", True)),
                "hop1_exact_hit": row["hop1_exact_hit"],
                "hop1_rank_of_gold": row["hop1_rank_of_gold"],
                "arm1_raw_frontier": arm1_raw,
                "arm1_effective_frontier": arm1_effective,
                "arm2_effective_frontier": arm2_effective,
                "arm3_rewrite": row["arm3_rewrite"],
                "arm1": res_arm1,
                "arm2": res_arm2,
                "arm3": res_arm3,
                "dual_track": dual_track,
            }
        )

    m = len(per_paper_rows)

    def arm_stats_from_list(items: list[dict], accessor) -> dict:
        n = len(items)
        recs = [accessor(r) for r in items]
        hits = sum(x["ordered_prefix_hit"] for x in recs)
        strict_hits = sum(x["strict_certified_prefix_hit"] for x in recs)
        zero_leak_all = sum(1 for x in recs if x["full_list_L_zero_leakage"])
        clean_nonempty = sum(1 for x in recs if x["non_empty_clean_delivery"])
        zero_oos = sum(1 for x in recs if x["zero_out_of_set_emission"])
        abstained = sum(1 for x in recs if x["clean_abstention"])
        addr_only = sum(x["addressing_only_ordered_prefix_hit"] for x in recs)
        gold_in_reads = sum(x["gold_prefix_in_reads"] for x in recs)
        top1 = sum(x["top1_hit"] for x in recs)
        reads = [x["total_reads"] for x in recs]
        toks = [x["total_bge_tokens"] for x in recs]
        fails = Counter(x["failure_attribution"] for x in recs if not x["strict_certified_prefix_hit"])
        return {
            "hits": hits,
            "m": n,
            "rate": round(hits / n, 6) if n else 0.0,
            "rate_ppm": int(round(1_000_000 * hits / n)) if n else 0,
            "wilson_95": [round(v, 6) for v in stats_mod.wilson_ci(hits, n)],
            "strict_certified_prefix_hits": strict_hits,
            "strict_certified_prefix_rate": round(strict_hits / n, 6) if n else 0.0,
            "strict_certified_prefix_wilson_95": [round(v, 6) for v in stats_mod.wilson_ci(strict_hits, n)],
            "full_list_L_zero_leakage_count": zero_leak_all,
            "full_list_L_zero_leakage_rate": round(zero_leak_all / n, 6) if n else 0.0,
            "non_empty_clean_delivery_count": clean_nonempty,
            "non_empty_clean_delivery_rate": round(clean_nonempty / n, 6) if n else 0.0,
            "zero_out_of_set_emission_count": zero_oos,
            "zero_out_of_set_emission_rate": round(zero_oos / n, 6) if n else 0.0,
            "clean_abstention_count": abstained,
            "addressing_only_ordered_prefix_hits": addr_only,
            "addressing_only_ordered_prefix_rate": round(addr_only / n, 6) if n else 0.0,
            "gold_prefix_in_reads_count": gold_in_reads,
            "gold_prefix_in_reads_rate": round(gold_in_reads / n, 6) if n else 0.0,
            "top1_rate": round(top1 / n, 6) if n else 0.0,
            "mean_reads": round(float(np.mean(reads)), 3) if reads else 0.0,
            "mean_tokens": round(float(np.mean(toks)), 1) if toks else 0.0,
            "p95_tokens": round(float(np.percentile(toks, 95)), 1) if toks else 0.0,
            "failure_attribution_counts": dict(fails),
        }

    # Primary & Secondary paired comparisons
    a1_ord = [r["arm1"]["ordered_prefix_hit"] for r in per_paper_rows]
    a2_ord = [r["arm2"]["ordered_prefix_hit"] for r in per_paper_rows]
    a3_ord = [r["arm3"]["ordered_prefix_hit"] for r in per_paper_rows]

    a1_strict = [r["arm1"]["strict_certified_prefix_hit"] for r in per_paper_rows]
    a2_strict = [r["arm2"]["strict_certified_prefix_hit"] for r in per_paper_rows]
    a3_strict = [r["arm3"]["strict_certified_prefix_hit"] for r in per_paper_rows]

    a1_addr = [r["arm1"]["addressing_only_ordered_prefix_hit"] for r in per_paper_rows]
    a3_addr = [r["arm3"]["addressing_only_ordered_prefix_hit"] for r in per_paper_rows]

    delta_deploy_ordered = _summarize_paired(a1_ord, a3_ord, n_plan=n_plan)
    delta_deploy_strict = _summarize_paired(a1_strict, a3_strict, n_plan=n_plan)
    delta_deploy_addr_only = _summarize_paired(a1_addr, a3_addr, n_plan=n_plan)
    delta_mech_ordered = _summarize_paired(a1_ord, a2_ord, n_plan=n_plan)
    delta_mech_strict = _summarize_paired(a1_strict, a2_strict, n_plan=n_plan)

    # Pre-registered secondary diagnostic strata & their overlap (Decision 4a #1)
    def stratum_block(rows: list[dict]) -> dict:
        return {
            "m": len(rows),
            "arm1_ordered_hits": sum(r["arm1"]["ordered_prefix_hit"] for r in rows),
            "arm3_ordered_hits": sum(r["arm3"]["ordered_prefix_hit"] for r in rows),
            "arm1_strict_hits": sum(r["arm1"]["strict_certified_prefix_hit"] for r in rows),
            "arm3_strict_hits": sum(r["arm3"]["strict_certified_prefix_hit"] for r in rows),
            "paired_ordered": _summarize_paired(
                [r["arm1"]["ordered_prefix_hit"] for r in rows],
                [r["arm3"]["ordered_prefix_hit"] for r in rows],
                n_plan=n_plan,
            )
            if rows
            else None,
            "paired_strict": _summarize_paired(
                [r["arm1"]["strict_certified_prefix_hit"] for r in rows],
                [r["arm3"]["strict_certified_prefix_hit"] for r in rows],
                n_plan=n_plan,
            )
            if rows
            else None,
        }

    baseline_rows = [r for r in per_paper_rows if not r["is_non_baseline"]]
    non_baseline_rows = [r for r in per_paper_rows if r["is_non_baseline"]]
    single_target_rows = [r for r in per_paper_rows if not r["is_multi_target"]]
    multi_target_rows = [r for r in per_paper_rows if r["is_multi_target"]]
    overlap_non_base_multi = [r for r in per_paper_rows if r["is_non_baseline"] and r["is_multi_target"]]

    # Dual-track 2x2 summary
    dual_track_summary: dict[str, Any] = {}
    if run_dual_track_matrix and per_paper_rows and per_paper_rows[0]["dual_track"]:
        for cell_k in ("S_star_Td_star", "S_star_Td_hat", "S_hat_Td_star", "S_hat_Td_hat"):
            dual_track_summary[cell_k] = arm_stats_from_list(per_paper_rows, lambda r, ck=cell_k: r["dual_track"][ck])
        dual_track_summary["oracle_S_star_Td_star_minus_arm3_ordered"] = _summarize_paired(
            [r["dual_track"]["S_star_Td_star"]["ordered_prefix_hit"] for r in per_paper_rows],
            a3_ord,
            n_plan=n_plan,
        )

    matched_donors = [r for r in per_paper_rows if not r["arm2"]["symmetric_fallback_applied"]]
    donor_zero_rate = (
        round(
            sum(1 for r in matched_donors if r["arm2"]["donor_zero_support_in_recipient"]) / len(matched_donors),
            6,
        )
        if matched_donors
        else None
    )

    summary = {
        "encoder": engine.name,
        "is_lexical_zero_llm": engine.is_lexical,
        "llm_calls_used_in_engine": (llm.live_calls - llm_live_before) + (llm.cache_hits - llm_hits_before),
        "b_read": B_READ_DEPLOY,
        "k_out": K_OUT_DEPLOY,
        "max_read_bge_tokens": MAX_READ_TOKENS,
        "m_admitted": m,
        "hop1_exact_anchor_hit_rate": round(sum(1 for r in per_paper_rows if r["hop1_exact_hit"]) / m, 6) if m else 0.0,
        "arm2_exact_matched_pairs": len(matched_donors),
        "arm2_symmetric_fallback_pairs": m - len(matched_donors),
        "arm2_donor_zero_support_rate_among_matched": donor_zero_rate,
        "arms": {
            "arm1_frontier_follow": arm_stats_from_list(per_paper_rows, lambda r: r["arm1"]),
            "arm2_mismatched_donor": arm_stats_from_list(per_paper_rows, lambda r: r["arm2"]),
            "arm3_single_step_rewrite": arm_stats_from_list(per_paper_rows, lambda r: r["arm3"]),
        },
        "primary_delta_deploy_arm1_minus_arm3": delta_deploy_ordered,
        "strict_zero_leakage_delta_deploy_arm1_minus_arm3": delta_deploy_strict,
        "diagnostic_addressing_only_delta_deploy_arm1_minus_arm3": delta_deploy_addr_only,
        "secondary_delta_mech_arm1_minus_arm2": delta_mech_ordered,
        "strict_zero_leakage_delta_mech_arm1_minus_arm2": delta_mech_strict,
        "dual_track_2x2_attribution": dual_track_summary,
        "pre_registered_secondary_strata": {
            "baseline_characteristics": stratum_block(baseline_rows),
            "non_baseline": stratum_block(non_baseline_rows),
            "single_target": stratum_block(single_target_rows),
            "multi_target": stratum_block(multi_target_rows),
            "overlap_non_baseline_and_multi_target_count": len(overlap_non_base_multi),
        },
        "per_paper": per_paper_rows,
    }
    return summary, active_donor_bank, paper_cache


# ---------------------------------------------------------------------------
# Stage 5: Independent r=0-Onward Reread Budget Experiment (Reusing Stage 4 Embeddings!)
# ---------------------------------------------------------------------------
def run_independent_r_axis_experiment(
    *,
    engine: RetrievalEngine,
    primary_paper_cache: dict[str, dict],
    llm: LocalPinnedLLM,
) -> dict:
    """Fixed paper/pool/index/interface sweep over r in {0, 1, 2, 4, 6}, reusing Stage 4 primary
    BGE-large chunk embeddings directly! Runs IDENTICAL certificate-first reread protocol on BOTH
    Condition U (unmaterialized q0_u) and Condition M (pre-materialized q0_m) over the strict
    paired unmaterialized-qualifier stratum!
    """
    paired_papers: list[dict] = []
    for pmcid, pc in primary_paper_cache.items():
        q_rec = pc["q_rec"]
        # Strict paired qualifier stratum check (Stage 1 guarantees all admitted have unmaterialized qualifier)
        if not q_rec.get("has_unmaterialized_qualifier"):
            continue
        q0_u = q_rec["query_q0"]
        q0_m = q_rec["query_q0_prematerialized"]
        bridge = q_rec["unmaterialized_bridge_qualifier"]
        q0_m_contract = parser_mod.parse_query_role_contract(q0_m)

        # Reuse Stage 4 narr_index, table_index, table_q0_chunk_scores, frozen_c_d, p_star directly!
        narr_chunks = pc["narr_chunks"]
        narr_index = pc["narr_index"]
        table_chunks = pc["table_chunks"]
        table_index = pc["table_index"]
        tq_u_scores = pc["table_q0_chunk_scores"]
        narr_u_ranked = pc["narr_ranked_q0"]

        # Only encode q0_m (1 tiny query vector per paper!) against the EXACT SAME Stage 4 chunk indexes!
        narr_m_ranked = _deterministic_rank_chunks(narr_chunks, engine.score_query(q0_m, narr_index, len(narr_chunks)))
        tq_m_scores = engine.score_query(q0_m, table_index, len(table_chunks))

        # Pre-materialized starting spec for Condition M (explicitly given at r=0 without any narrative read!)
        m_initial_spec = {
            "search_query": bridge,
            "key_facets": [bridge],
            "target_frame_type": "baseline"
            if q_rec["authored_frame"] == "baseline_characteristics"
            else ("safety" if q_rec["authored_frame"] == "safety_or_secondary" else "efficacy"),
            "evidence_supported": True,
        }

        paired_papers.append(
            {
                "pmcid": pmcid,
                "q0_u": q0_u,
                "q0_m": q0_m,
                "q0_u_contract": pc["q0_contract"],
                "q0_m_contract": q0_m_contract,
                "m_initial_spec": m_initial_spec,
                "gold_set": pc["gold_set"],
                "p_star": pc["p_star"],
                "frozen_c_d": pc["frozen_c_d"],
                "narr_chunks": narr_chunks,
                "narr_u_ranked": narr_u_ranked,
                "narr_m_ranked": narr_m_ranked,
                "table_chunks": table_chunks,
                "table_index": table_index,
                "tq_u_scores": tq_u_scores,
                "tq_m_scores": tq_m_scores,
            }
        )

    tier_results: list[dict] = []

    first_u_ord_point: int | None = None
    first_u_ord_ci: int | None = None
    first_m_ord_point: int | None = None
    first_m_ord_ci: int | None = None

    first_u_strict_point: int | None = None
    first_u_strict_ci: int | None = None
    first_m_strict_point: int | None = None
    first_m_strict_ci: int | None = None

    for r_cap in R_SWEEP_TIERS:
        u_traces: list[dict] = []
        m_traces: list[dict] = []

        for cp in paired_papers:
            pmcid = cp["pmcid"]
            table_chunks = cp["table_chunks"]
            table_index = cp["table_index"]
            gold_set = cp["gold_set"]
            p_star = cp["p_star"]
            frozen_c_d = cp["frozen_c_d"]

            def eval_condition(
                *,
                q_start: str,
                q_contract: dict,
                tq_scores: np.ndarray,
                narr_ranked: list[tuple[dict, float]],
                initial_spec: dict | None,
            ) -> dict:
                """IDENTICAL certificate-first reread protocol for BOTH U and M with STRICT physical
                extra-read budget <= r_cap (P1-S7)!
                1. Base step (r=0): read top-k_out table chunks using starting query; certify returned chunks.
                2. If NOT certified AND remaining_extra > 0: sequentially spend remaining_extra across
                   extra narrative chunks AND newly read distinct table chunks (NEVER exceeding r_cap
                   total extra physical reads!), re-verifying already-read chunks at zero extra read cost,
                   and STOP EARLY as soon as at least one read table passes the shared certificate gate!
                Every distinct chunk read (narrative or table) is charged ONCE with its exact BGE tokens.
                """
                seen_table_chunks: dict[str, dict] = {}
                extra_narr_chunks: list[dict] = []

                def score_tables_under(spec: dict | None) -> np.ndarray:
                    if spec and spec.get("evidence_supported"):
                        q_f = " ".join([spec.get("search_query", "")] + (spec.get("key_facets") or [])).strip()
                        f_arr = engine.score_query(q_f, table_index, len(table_chunks))
                        return 0.65 * f_arr + 0.35 * tq_scores
                    return tq_scores

                def select_from_seen(spec: dict | None) -> tuple[list[dict], dict]:
                    all_read_t_now = list(seen_table_chunks.values())
                    sel_now = _shared_terminal_select(
                        read_chunks=all_read_t_now,
                        frozen_c_d=frozen_c_d,
                        q0=q_start,
                        q0_contract=q_contract,
                        active_spec=spec,
                        k_out=K_OUT_DEPLOY,
                    )
                    return all_read_t_now, sel_now

                active_spec = initial_spec
                base_chunks = _address_table_chunks(
                    table_chunks=table_chunks,
                    addr_scores=score_tables_under(active_spec),
                    max_chunk_reads=min(K_OUT_DEPLOY, len(table_chunks)),
                )
                # Round-4 P1-5: Apply per-read certificate stopping to initial base reads too!
                # Stop immediately upon the first base chunk that certifies (zero post-certificate reads).
                all_read_t, sel = select_from_seen(active_spec)
                for ch in base_chunks:
                    seen_table_chunks[ch["chunk_id"]] = ch
                    all_read_t, sel = select_from_seen(active_spec)
                    if sel["certified_table_uids"]:
                        break
                base_reads = len(seen_table_chunks)

                # Certificate-first reread loop: runs identically for BOTH U and M under strict physical extra budget!
                remaining_extra = r_cap
                if not sel["certified_table_uids"] and remaining_extra > 0:
                    acquired_queries: list[str] = [initial_spec["search_query"]] if (initial_spec and initial_spec.get("search_query")) else []
                    acquired_facets: list[str] = list(initial_spec["key_facets"]) if (initial_spec and initial_spec.get("key_facets")) else []
                    active_frame = initial_spec.get("target_frame_type", "other") if initial_spec else "other"

                    for ch, _ in narr_ranked:
                        if remaining_extra <= 0:
                            break
                        extra_narr_chunks.append(ch)
                        remaining_extra -= 1
                        fr = extract_frontier_with_llm(llm, pmcid, ch["chunk_id"], q_start, ch["text"])
                        if fr.get("evidence_supported"):
                            if fr["search_query"]:
                                acquired_queries.append(fr["search_query"])
                            for f in fr["key_facets"]:
                                if f not in acquired_facets:
                                    acquired_facets.append(f)
                            active_frame = fr["target_frame_type"]
                            active_spec = {
                                "search_query": " ".join(acquired_queries).strip(),
                                "key_facets": acquired_facets[:6],
                                "target_frame_type": active_frame,
                                "evidence_supported": True,
                            }
                            # P1-3: Check certificate IMMEDIATELY on already-read chunks after acquiring a frontier
                            # (0 extra reads!), AND re-check after EVERY SINGLE new table read so we NEVER spend
                            # a physical read after the stopping condition is already met!
                            all_read_t, sel = select_from_seen(active_spec)
                            if sel["certified_table_uids"]:
                                break
                            if remaining_extra > 0:
                                ranked_t = _deterministic_rank_chunks(table_chunks, score_tables_under(active_spec))
                                added_this_step = 0
                                for t_ch, _ in ranked_t:
                                    if t_ch["chunk_id"] in seen_table_chunks:
                                        continue
                                    seen_table_chunks[t_ch["chunk_id"]] = t_ch
                                    remaining_extra -= 1
                                    added_this_step += 1
                                    all_read_t, sel = select_from_seen(active_spec)
                                    if sel["certified_table_uids"]:
                                        break
                                    if added_this_step >= K_OUT_DEPLOY or remaining_extra <= 0:
                                        break
                            if sel["certified_table_uids"]:
                                break

                m_eval = _evaluate_delivery_metrics(
                    delivered_L=sel["delivered_L"],
                    addressing_only_L=sel["addressing_only_L"],
                    read_table_uids=sel["read_table_uids"],
                    gold_set=gold_set,
                    p_star=p_star,
                )
                fail_attr = _classify_failure_v2(
                    metrics=m_eval,
                    p_star=p_star,
                    gold_set=gold_set,
                    read_chunks=all_read_t,
                    certified_uids=sel["certified_table_uids"],
                    delivered_L=sel["delivered_L"],
                    q0=q_start,
                )
                extra_narr_reads = len(extra_narr_chunks)
                extra_table_reads = len(all_read_t) - base_reads
                extra_used = extra_narr_reads + extra_table_reads
                tot_reads = len(all_read_t) + extra_narr_reads
                assert extra_used <= r_cap, f"Stage 5 physical extra-read budget exceeded: {extra_used} > {r_cap}"
                assert tot_reads == base_reads + extra_used, f"Read accounting mismatch: {tot_reads} != {base_reads} + {extra_used}"
                tot_toks = sum(c["bge_tokens"] for c in all_read_t) + sum(c["bge_tokens"] for c in extra_narr_chunks)
                sigma_q = (
                    "prematerialized_zero_extra"
                    if (initial_spec is not None and extra_used == 0)
                    else ("acquired_via_reread" if active_spec and active_spec.get("evidence_supported") else "unacquired")
                )
                sigma_r = (
                    "verified_pass_clean"
                    if m_eval["strict_certified_prefix_hit"]
                    else ("prefix_hit_with_tail_leak" if m_eval["ordered_prefix_hit"] else ("clean_abstention" if m_eval["clean_abstention"] else "miss"))
                )
                return {
                    "pmcid": pmcid,
                    **m_eval,
                    "delivered_L": sel["delivered_L"],
                    "certified_table_uids": sel["certified_table_uids"],
                    "extra_narrative_chunk_ids": [c["chunk_id"] for c in extra_narr_chunks],
                    "read_table_chunk_ids": [c["chunk_id"] for c in all_read_t],
                    "base_table_reads": base_reads,
                    "extra_narrative_reads": extra_narr_reads,
                    "extra_table_reads": extra_table_reads,
                    "actual_extra_reads": extra_used,
                    "actual_total_reads": tot_reads,
                    "returned_bge_tokens": tot_toks,
                    "sigma_Q": sigma_q,
                    "sigma_R": sigma_r,
                    "failure_attribution": fail_attr,
                }

            u_tr = eval_condition(
                q_start=cp["q0_u"],
                q_contract=cp["q0_u_contract"],
                tq_scores=cp["tq_u_scores"],
                narr_ranked=cp["narr_u_ranked"],
                initial_spec=None,
            )
            m_tr = eval_condition(
                q_start=cp["q0_m"],
                q_contract=cp["q0_m_contract"],
                tq_scores=cp["tq_m_scores"],
                narr_ranked=cp["narr_m_ranked"],
                initial_spec=cp["m_initial_spec"],
            )
            u_traces.append(u_tr)
            m_traces.append(m_tr)

        m_cnt = len(paired_papers)

        def summarize_cond(traces: list[dict]) -> dict:
            ord_hits = sum(t["ordered_prefix_hit"] for t in traces)
            strict_hits = sum(t["strict_certified_prefix_hit"] for t in traces)
            zero_leak_all = sum(1 for t in traces if t["full_list_L_zero_leakage"])
            clean_ne = sum(1 for t in traces if t["non_empty_clean_delivery"])
            zero_oos = sum(1 for t in traces if t["zero_out_of_set_emission"])
            ord_ci = stats_mod.wilson_ci(ord_hits, m_cnt)
            strict_ci = stats_mod.wilson_ci(strict_hits, m_cnt)
            extras = [t["actual_extra_reads"] for t in traces]
            tots = [t["actual_total_reads"] for t in traces]
            toks = [t["returned_bge_tokens"] for t in traces]
            fails = Counter(t["failure_attribution"] for t in traces if not t["strict_certified_prefix_hit"])
            return {
                "hits": ord_hits,
                "rate": round(ord_hits / m_cnt, 6) if m_cnt else 0.0,
                "wilson_95": [round(x, 6) for x in ord_ci],
                "clears_r_min_point": (ord_hits / m_cnt) >= R_MIN_THRESHOLD if m_cnt else False,
                "clears_r_min_wilson_lower": ord_ci[0] >= R_MIN_THRESHOLD if m_cnt else False,
                "strict_certified_prefix_hits": strict_hits,
                "strict_certified_prefix_rate": round(strict_hits / m_cnt, 6) if m_cnt else 0.0,
                "strict_certified_prefix_wilson_95": [round(x, 6) for x in strict_ci],
                "strict_clears_r_min_point": (strict_hits / m_cnt) >= R_MIN_THRESHOLD if m_cnt else False,
                "strict_clears_r_min_wilson_lower": strict_ci[0] >= R_MIN_THRESHOLD if m_cnt else False,
                "full_list_L_zero_leakage_rate": round(zero_leak_all / m_cnt, 6) if m_cnt else 0.0,
                "non_empty_clean_delivery_rate": round(clean_ne / m_cnt, 6) if m_cnt else 0.0,
                "zero_out_of_set_emission_rate": round(zero_oos / m_cnt, 6) if m_cnt else 0.0,
                "actual_extra_reads_mean": round(float(np.mean(extras)), 3) if extras else 0.0,
                "actual_extra_reads_max": max(extras) if extras else 0,
                "actual_total_reads_mean": round(float(np.mean(tots)), 3) if tots else 0.0,
                "returned_tokens_mean": round(float(np.mean(toks)), 1) if toks else 0.0,
                "returned_tokens_p95": round(float(np.percentile(toks, 95)), 1) if toks else 0.0,
                "failure_attribution": dict(fails),
            }

        u_sum = summarize_cond(u_traces)
        m_sum = summarize_cond(m_traces)

        if first_u_ord_point is None and u_sum["clears_r_min_point"]:
            first_u_ord_point = r_cap
        if first_u_ord_ci is None and u_sum["clears_r_min_wilson_lower"]:
            first_u_ord_ci = r_cap
        if first_m_ord_point is None and m_sum["clears_r_min_point"]:
            first_m_ord_point = r_cap
        if first_m_ord_ci is None and m_sum["clears_r_min_wilson_lower"]:
            first_m_ord_ci = r_cap

        if first_u_strict_point is None and u_sum["strict_clears_r_min_point"]:
            first_u_strict_point = r_cap
        if first_u_strict_ci is None and u_sum["strict_clears_r_min_wilson_lower"]:
            first_u_strict_ci = r_cap
        if first_m_strict_point is None and m_sum["strict_clears_r_min_point"]:
            first_m_strict_point = r_cap
        if first_m_strict_ci is None and m_sum["strict_clears_r_min_wilson_lower"]:
            first_m_strict_ci = r_cap

        n10_ord = sum(1 for a, b in zip(m_traces, u_traces) if a["ordered_prefix_hit"] == 1 and b["ordered_prefix_hit"] == 0)
        n01_ord = sum(1 for a, b in zip(m_traces, u_traces) if a["ordered_prefix_hit"] == 0 and b["ordered_prefix_hit"] == 1)
        paired_mu_ord = stats_mod.shan_wang_paired_ci(n10_ord, n01_ord, m_cnt)

        n10_str = sum(1 for a, b in zip(m_traces, u_traces) if a["strict_certified_prefix_hit"] == 1 and b["strict_certified_prefix_hit"] == 0)
        n01_str = sum(1 for a, b in zip(m_traces, u_traces) if a["strict_certified_prefix_hit"] == 0 and b["strict_certified_prefix_hit"] == 1)
        paired_mu_strict = stats_mod.shan_wang_paired_ci(n10_str, n01_str, m_cnt)

        tier_results.append(
            {
                "r_cap": r_cap,
                "m": m_cnt,
                "unmaterialized_U": u_sum,
                "prematerialized_M": m_sum,
                "paired_M_minus_U_ordered": paired_mu_ord,
                "paired_M_minus_U_strict": paired_mu_strict,
                "per_query_traces": [
                    {"pmcid": u_t["pmcid"], "U": u_t, "M": m_t}
                    for u_t, m_t in zip(u_traces, m_traces)
                ],
            }
        )

    llm.flush()
    return {
        "encoder": engine.name,
        "reused_stage4_embeddings": True,
        "paired_qualifier_stratum_m": len(paired_papers),
        "r_tiers": list(R_SWEEP_TIERS),
        "r_min_threshold": R_MIN_THRESHOLD,
        "first_discrete_tier_U_ordered_point_ge_r_min": first_u_ord_point,
        "first_discrete_tier_U_ordered_ci_lower_ge_r_min": first_u_ord_ci,
        "first_discrete_tier_M_ordered_point_ge_r_min": first_m_ord_point,
        "first_discrete_tier_M_ordered_ci_lower_ge_r_min": first_m_ord_ci,
        "first_discrete_tier_U_strict_point_ge_r_min": first_u_strict_point,
        "first_discrete_tier_U_strict_ci_lower_ge_r_min": first_u_strict_ci,
        "first_discrete_tier_M_strict_point_ge_r_min": first_m_strict_point,
        "first_discrete_tier_M_strict_ci_lower_ge_r_min": first_m_strict_ci,
        "tiers": tier_results,
    }


# ---------------------------------------------------------------------------
# Full Pipeline Entry
# ---------------------------------------------------------------------------
def run_full_wing2_pipeline(
    *,
    corpus_path: pathlib.Path,
    model_manifest_path: pathlib.Path,
    output_dir: pathlib.Path,
    n_plan: int,
    llm_cache_path: pathlib.Path | None = None,
    donor_bank_in_path: pathlib.Path | None = None,
    donor_bank_expected_sha256: str | None = None,
    bm25_donor_bank_in_path: pathlib.Path | None = None,
    bm25_donor_bank_expected_sha256: str | None = None,
    locked_manifest_path: pathlib.Path | None = None,
    build_donor_bank: bool = False,
    verify_model_hashes: bool = True,
) -> dict:
    if not isinstance(build_donor_bank, bool):
        raise ValueError(f"build_donor_bank must be an explicit boolean, got {type(build_donor_bank).__name__}")
    if n_plan <= 0:
        raise ValueError(f"Explicit positive n_plan is required; got {n_plan}")
    # P1-S6: In Cycle 2 / non-builder mode, BOTH frozen D50 donor banks AND their expected SHA-256 digests are MANDATORY!
    if not build_donor_bank:
        if donor_bank_in_path is None or not donor_bank_expected_sha256:
            raise ValueError(
                "Cycle 2 / non-builder runs MUST pass BOTH --donor-bank and --donor-bank-sha256 "
                "(never silently build or skip digest verification on test cohort!)"
            )
        if bm25_donor_bank_in_path is None or not bm25_donor_bank_expected_sha256:
            raise ValueError(
                "Cycle 2 / non-builder runs MUST pass BOTH --bm25-donor-bank and --bm25-donor-bank-sha256 "
                "(BM25 must also consume a D50-frozen lexical donor bank in Cycle 2!)"
            )

    t0 = time.time()
    output_dir.mkdir(parents=True, exist_ok=True)

    # Stage 0: Verify pinned local Qwen + 3 ONNX encoders + BGE tokenizer offline
    manifest = load_and_verify_model_manifest(model_manifest_path, verify_hashes=verify_model_hashes)
    bge_tok = FrozenBgeTokenizer(manifest)

    corpus_bytes = corpus_path.read_bytes()
    corpus_sha256 = sha256_bytes(corpus_bytes)
    corpus = json.loads(corpus_bytes.decode("utf-8"))
    fixed_n, sorted_ids_sha = validate_locked_corpus(corpus, locked_manifest_path=locked_manifest_path)

    # P1-4 / S6: Hard-lock build_donor_bank=True strictly to the independently signed D50 calibration cohort!
    if build_donor_bank:
        d50_reg = LOCKED_COHORT_REGISTRY["D50"]
        if (
            corpus.get("cohort_name") != "D50"
            or fixed_n != d50_reg["fixed_cohort_size"]
            or sorted_ids_sha != d50_reg["sorted_pmcids_sha256"]
        ):
            raise ValueError(
                "FORBIDDEN (P1-S6): build_donor_bank=True is strictly restricted to the locked D50 calibration cohort "
                f"(got cohort={corpus.get('cohort_name')!r}, n={fixed_n}, sorted_ids_sha={sorted_ids_sha[:16]}...)"
            )

    print(
        f"[Wing 2 Pipeline v2] Loaded {len(corpus['papers'])}/{fixed_n} locked papers from {corpus_path.name} "
        f"({corpus_sha256[:19]}...) | BGE tok verified ({bge_tok.tokenizer_sha256[:12]}...)",
        flush=True,
    )

    # Load and cryptographically verify frozen donor banks if supplied
    frozen_donor_bank: list[dict] | None = None
    donor_bank_sha256: str | None = None
    if donor_bank_in_path is not None:
        db_bytes = donor_bank_in_path.read_bytes()
        donor_bank_sha256 = sha256_bytes(db_bytes)
        if donor_bank_expected_sha256 and donor_bank_sha256 != donor_bank_expected_sha256:
            raise RuntimeError(f"Donor bank digest mismatch: {donor_bank_sha256} != {donor_bank_expected_sha256}")
        frozen_donor_bank = json.loads(db_bytes.decode("utf-8"))

    frozen_bm25_donor_bank: list[dict] | None = None
    bm25_donor_bank_sha256: str | None = None
    if bm25_donor_bank_in_path is not None:
        bdb_bytes = bm25_donor_bank_in_path.read_bytes()
        bm25_donor_bank_sha256 = sha256_bytes(bdb_bytes)
        if bm25_donor_bank_expected_sha256 and bm25_donor_bank_sha256 != bm25_donor_bank_expected_sha256:
            raise RuntimeError(f"BM25 donor bank digest mismatch: {bm25_donor_bank_sha256} != {bm25_donor_bank_expected_sha256}")
        frozen_bm25_donor_bank = json.loads(bdb_bytes.decode("utf-8"))

    # Stage 2: Gate 1A (HONOR E300 Gate-1A exclusion: Round-4 P1-6!)
    is_gate1b_only_enriched = (
        str(corpus.get("cohort_name", "")).strip() == "E300"
        or corpus.get("excluded_from_gate1a") is True
    )
    if is_gate1b_only_enriched:
        print("[Stage 2] Skipping Gate 1A inference for pre-registered Gate-1B-only enriched cohort (E300 / excluded_from_gate1a=true).", flush=True)
        n_dec_e300 = sum(
            1
            for p in corpus["papers"]
            if p.get("record_status", "parsed_cc_by_ok") == "parsed_cc_by_ok"
            and p["anchor_selection"]["status"] == "decidable"
        )
        gate1a: dict[str, Any] = {
            "excluded_from_gate1a": True,
            "cohort_name": str(corpus.get("cohort_name", "")),
            "fixed_cohort_size_N": fixed_n,
            "n_decidable": n_dec_e300,
            "reason": "preregistered_gate1b_only_enriched_cohort_excluded_from_gate1a_prevalence_inference",
        }
    else:
        print("[Stage 2] Running non-circular Gate 1A 5-rule compatibility with disk pre-join commitment...", flush=True)
        gate1a = evaluate_gate1a_corpus(corpus, output_dir=output_dir, locked_manifest_path=locked_manifest_path)
        print(
            f"  Gate 1A: decidable={gate1a['n_decidable']}/{gate1a['fixed_cohort_size_N']} | "
            f"in_pool_OR={gate1a['counts']['in_pool_or_compatible']} | "
            f"unique_OR_no_type={gate1a['counts']['uniquely_identifiable_or_without_type']} | "
            f"multi_OR={gate1a['counts']['multi_target_or']} | "
            f"unique_hRel={gate1a['counts']['uniquely_identifiable_rel_without_type']}",
            flush=True,
        )

    # Stage 1: Unbiased single-question blinded authoring (identified Methods ONLY) + strict 4-part verifier
    llm = LocalPinnedLLM(
        manifest=manifest,
        cache_path=llm_cache_path or (output_dir / "llm_deterministic_cache.json"),
    )
    decidable_papers = [
        p
        for p in corpus["papers"]
        if p.get("record_status", "parsed_cc_by_ok") == "parsed_cc_by_ok"
        and p["anchor_selection"]["status"] == "decidable"
    ]
    print(f"[Stage 1] Running unbiased single-q0 blinded authoring + strict 4-part verifier on {len(decidable_papers)} decidable papers...", flush=True)
    q0_records = author_and_verify_blinded_q0(decidable_papers, llm, bge_tok)
    q0_by_pmcid = {r["pmcid"]: r for r in q0_records}
    admitted_items = [(p, q0_by_pmcid[p["pmcid"]]) for p in decidable_papers if q0_by_pmcid[p["pmcid"]]["admitted_gate1b"]]
    print(
        f"  Gate 1B admitted: {len(admitted_items)}/{len(decidable_papers)} decidable "
        f"({100.0 * len(admitted_items) / max(1, fixed_n):.1f}% of fixed N={fixed_n})",
        flush=True,
    )

    # Stage 3 & 4: Primary encoder (BGE-large) + genuine 2x2 Dual-Track matrix
    print(f"[Stage 4] Running Gate 1B primary encoder ({PRIMARY_ENCODER}) + 2x2 Dual-Track...", flush=True)
    primary_engine = RetrievalEngine(PRIMARY_ENCODER, BGE_QUERY_PREFIX, manifest=manifest)
    primary_gate1b, produced_donor_bank, primary_paper_cache = evaluate_gate1b_for_engine(
        engine=primary_engine,
        admitted_items=admitted_items,
        llm=llm,
        bge_tok=bge_tok,
        donor_bank=frozen_donor_bank,
        build_donor_bank=build_donor_bank,
        n_plan=n_plan,
        run_dual_track_matrix=True,
    )
    if build_donor_bank:
        db_text = json.dumps(produced_donor_bank, indent=2, sort_keys=True, ensure_ascii=False) + "\n"
        db_out = output_dir / "frozen_d50_donor_bank.json"
        atomic_write_text(db_out, db_text)
        donor_bank_sha256 = sha256_bytes(db_text.encode("utf-8"))

    # Stage 5: Independent r=0..6 reread budget sweep REUSING Stage 4 primary BGE-large embeddings!
    print(f"[Stage 5] Running independent r=0..6 reread sweep (reusing Stage 4 {PRIMARY_ENCODER} embeddings)...", flush=True)
    r_axis = run_independent_r_axis_experiment(
        engine=primary_engine,
        primary_paper_cache=primary_paper_cache,
        llm=llm,
    )
    # Free primary engine before loading secondary encoders to keep peak RAM low
    del primary_paper_cache
    del primary_engine
    gc.collect()

    # Secondary encoders (BGE-base, GTE-base) + 100% Zero-LLM BM25Okapi
    secondary_gate1b: dict[str, dict] = {}
    for enc_name, prefix in SECONDARY_ENCODERS + [("BM25Okapi", "")]:
        print(f"[Stage 4] Running Gate 1B secondary engine ({enc_name})...", flush=True)
        sec_eng = RetrievalEngine(enc_name, prefix, manifest=manifest)
        is_bm25 = enc_name == "BM25Okapi"
        sec_res, sec_donor_bank, _ = evaluate_gate1b_for_engine(
            engine=sec_eng,
            admitted_items=admitted_items,
            llm=llm,
            bge_tok=bge_tok,
            donor_bank=frozen_bm25_donor_bank if is_bm25 else produced_donor_bank,
            build_donor_bank=(build_donor_bank if is_bm25 else False),
            n_plan=n_plan,
            run_dual_track_matrix=False,
        )
        if is_bm25 and build_donor_bank:
            bdb_text = json.dumps(sec_donor_bank, indent=2, sort_keys=True, ensure_ascii=False) + "\n"
            bdb_out = output_dir / "frozen_d50_bm25_donor_bank.json"
            atomic_write_text(bdb_out, bdb_text)
            bm25_donor_bank_sha256 = sha256_bytes(bdb_text.encode("utf-8"))
        secondary_gate1b[enc_name] = {k: v for k, v in sec_res.items() if k != "per_paper"}
        del sec_eng
        gc.collect()

    # Exact Multinomial Assurance Calculation for n_plan & Decision 4a (suppressed for E300 Gate-1B-only cohort!)
    if is_gate1b_only_enriched:
        c400_planning_block: dict[str, Any] = {
            "excluded_from_c400_recalibration": True,
            "cohort_name": str(corpus.get("cohort_name", "")),
            "reason": "e300_is_gate1b_only_enriched_cohort_not_a_c400_recalibration_frame",
        }
    else:
        prim_cont = primary_gate1b["primary_delta_deploy_arm1_minus_arm3"]["contingency_2x2"]
        m_obs = max(1, prim_cont["m"])
        obs_s = (prim_cont["arm1_only_b_n10"] + prim_cont["arm3_only_c_n01"]) / m_obs
        obs_delta = (prim_cont["arm1_only_b_n10"] - prim_cont["arm3_only_c_n01"]) / m_obs
        projected_c400_decidable = int(round(400 * gate1a["n_decidable"] / max(1, fixed_n)))
        projected_c400_admitted = int(round(400 * len(admitted_items) / max(1, fixed_n)))

        print("[Decision 4a] Computing exact multinomial Shan-Wang width assurance...", flush=True)
        n_plan_obs = stats_mod.plan_n_for_width_assurance(
            discordance_s=max(0.05, obs_s),
            delta_true=obs_delta,
            w_star=0.08,
            assurance=0.80,
        )
        n_plan_conservative = stats_mod.plan_n_for_width_assurance(
            discordance_s=min(0.95, max(0.15, obs_s + 0.10)),
            delta_true=0.0,
            w_star=0.08,
            assurance=0.80,
        )
        # Exact assurance at projected C400 m across discordance sensitivity grid
        sens_grid: list[dict] = []
        m_proj_eval = max(30, min(400, projected_c400_admitted))
        for s_val in (0.15, 0.20, 0.25, 0.30, 0.35, 0.40):
            a_res = stats_mod.exact_multinomial_width_assurance(
                m=m_proj_eval,
                discordance_s=s_val,
                delta_true=0.0,
                w_star=0.08,
            )
            sens_grid.append(
                {
                    "discordance_s": s_val,
                    "m_evaluated": m_proj_eval,
                    "ci_engine": a_res["ci_engine"],
                    "exact_assurance": a_res["prob_half_width_le_w_star"],
                    "multinomial_mass_evaluated": a_res["multinomial_mass_evaluated"],
                }
            )

        rec_n_plan_obs = n_plan_obs["recommended_n_plan"] or 400
        rec_n_plan_cons = n_plan_conservative["recommended_n_plan"] or 400
        decision_4a_needs_enriched_obs = projected_c400_admitted < rec_n_plan_obs
        decision_4a_needs_enriched_cons = projected_c400_admitted < rec_n_plan_cons
        c400_planning_block = {
            "observed_discordance_s": round(obs_s, 6),
            "observed_delta_deploy": round(obs_delta, 6),
            "projected_c400_decidable_D": projected_c400_decidable,
            "projected_c400_admitted_m": projected_c400_admitted,
            "assurance_at_observed_s": n_plan_obs,
            "assurance_at_conservative_s_plus_10pp": n_plan_conservative,
            "exact_assurance_sensitivity_at_projected_m": sens_grid,
            "decision_4a_enriched_required_at_observed_s": decision_4a_needs_enriched_obs,
            "decision_4a_enriched_required_at_conservative_s": decision_4a_needs_enriched_cons,
            "decision_4a_enriched_cohort_required": decision_4a_needs_enriched_cons,
        }

    report = {
        "schema_version": "Wing2PmcGate1abReport@v2",
        "corpus_file": str(corpus_path),
        "corpus_sha256": corpus_sha256,
        "fixed_cohort_size_N": fixed_n,
        "explicit_n_plan": n_plan,
        "donor_bank_sha256": donor_bank_sha256,
        "bm25_donor_bank_sha256": bm25_donor_bank_sha256,
        "primary_tokenizer": {
            "encoder": PRIMARY_ENCODER,
            "tokenizer_sha256": bge_tok.tokenizer_sha256,
            "max_read_bge_tokens": MAX_READ_TOKENS,
        },
        "model_manifest": {
            "schema_version": manifest.get("schema_version", "wing2_model_manifest@v2"),
            "repo_id": llm.repo_id,
            "manifest_sha256": manifest["manifest_sha256"],
            "llm_manifest_sha256": llm.manifest_sha256,
            "pinned_encoders": {
                k: {
                    "hf_onnx_repo": v["hf_onnx_repo"],
                    "snapshot_commit_sha": v["snapshot_commit_sha"],
                    "files": v["files"],
                }
                for k, v in (manifest.get("encoders") or {}).items()
            },
            "live_llm_calls": llm.live_calls,
            "cached_llm_hits": llm.cache_hits,
        },
        "runtime_seconds": round(time.time() - t0, 2),
        "stage1_blinded_q0_admission": {
            "n_decidable_input": len(decidable_papers),
            "n_admitted_gate1b": len(admitted_items),
            "n_rejected_gate1b": len(decidable_papers) - len(admitted_items),
            "rejection_reason_counts": dict(
                Counter(r["rejection_reason"] for r in q0_records if not r["admitted_gate1b"])
            ),
            "n_with_unmaterialized_qualifier": sum(
                1 for r in q0_records if r["admitted_gate1b"] and r["has_unmaterialized_qualifier"]
            ),
            "authored_frame_distribution_admitted": dict(
                Counter(r["authored_frame"] for r in q0_records if r["admitted_gate1b"])
            ),
            "gold_frame_distribution_admitted": dict(
                Counter(r["gold_frame"] for r in q0_records if r["admitted_gate1b"])
            ),
            "records": q0_records,
        },
        "stage2_gate1a": gate1a,
        "stage4_gate1b_primary": primary_gate1b,
        "stage4_gate1b_secondary_engines": secondary_gate1b,
        "stage5_r_axis_reread": r_axis,
        "c400_n_plan_and_decision_4a": c400_planning_block,
    }

    report_path = output_dir / "wing2_scientific_report.json"
    report_bytes = (json.dumps(report, indent=2, sort_keys=True, ensure_ascii=False) + "\n").encode("utf-8")
    atomic_write_bytes(report_path, report_bytes)
    report_sha = sha256_bytes(report_bytes)
    print(f"[Wing 2 Pipeline v2] DONE in {report['runtime_seconds']}s -> {report_path} ({report_sha})", flush=True)
    return report


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--corpus", required=True, type=pathlib.Path)
    ap.add_argument("--model-manifest", required=True, type=pathlib.Path)
    ap.add_argument("--output-dir", required=True, type=pathlib.Path)
    ap.add_argument("--n-plan", required=True, type=int)
    ap.add_argument("--llm-cache", type=pathlib.Path, default=None)
    ap.add_argument("--donor-bank", type=pathlib.Path, default=None)
    ap.add_argument("--donor-bank-sha256", type=str, default=None)
    ap.add_argument("--bm25-donor-bank", type=pathlib.Path, default=None)
    ap.add_argument("--bm25-donor-bank-sha256", type=str, default=None)
    ap.add_argument("--locked-manifest", type=pathlib.Path, default=None)
    ap.add_argument("--build-donor-bank", action="store_true")
    ap.add_argument("--skip-weight-hash-verify", action="store_true")
    args = ap.parse_args()
    run_full_wing2_pipeline(
        corpus_path=args.corpus,
        model_manifest_path=args.model_manifest,
        output_dir=args.output_dir,
        n_plan=args.n_plan,
        llm_cache_path=args.llm_cache,
        donor_bank_in_path=args.donor_bank,
        donor_bank_expected_sha256=args.donor_bank_sha256,
        bm25_donor_bank_in_path=args.bm25_donor_bank,
        bm25_donor_bank_expected_sha256=args.bm25_donor_bank_sha256,
        locked_manifest_path=args.locked_manifest,
        build_donor_bank=args.build_donor_bank,
        verify_model_hashes=not args.skip_weight_hash_verify,
    )


if __name__ == "__main__":
    main()
