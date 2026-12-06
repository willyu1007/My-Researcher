#!/usr/bin/env python3
"""Reusable Phase 28A (Q1 Wing 2) Scientific Pipeline:
  - Stage 1: Blinded 2-stage q_0 authoring (Title + Methods ONLY; zero Results/tables/IDs)
             + independent verifier admission sealing BEFORE running any retrieval arm.
  - Stage 2: Gate 1A non-circular symmetric 5-rule compatibility over D_q (pre-join atom
             and a-priori h_Rel commitment, OR FP/FN, Wilson 95% CI, missing-outcome bounds).
  - Stage 3: Frozen donor bank construction (type- & cardinality-matched, cross-paper only).
  - Stage 4: Gate 1B 3-Arm paired deployment experiment (B_read=4, k_out=2, 512-tok reads,
             frozen local MLX Qwen2.5-7B-Instruct-4bit temp=0, 3 frozen local ONNX encoders
             + BM25 lexical ablation, dual-track (S*,T_d*)/(S_hat,T_d_hat), Shan-Wang exact
             paired 95% CI, Table 4-8 4-way verdict, orthogonal (sigma_Q, sigma_R) state log,
             full-list L zero-leakage check, 4-way failure attribution, & n_plan assurance).
  - Stage 5: Independent r=0-onward reread budget experiment (r in {0,1,2,4,6}, fixed state/
             paper/pool/index/interface, paired pre-materialized vs unmaterialized qualifiers).

Designed to run identically on Cycle 1 (D50 calibration) and Cycle 2 (C400 confirmation).
"""
from __future__ import annotations

import argparse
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

CLINICAL_STOPWORDS = parser_mod.QUERY_STOP | {
    "patient", "participant", "subjects", "subject", "population", "sample", "cohort",
    "total", "number", "percent", "percentage", "median", "mean", "standard", "deviation",
    "range", "interquartile", "iqr", "confidence", "interval", "value", "values", "score",
    "scores", "level", "levels", "rate", "rates", "ratio", "ratios", "significant",
    "significantly", "statistically", "difference", "differences", "change", "changes",
    "effect", "effects", "association", "associated", "higher", "lower", "greater", "less",
    "increase", "increased", "decrease", "decreased", "similar", "different", "reported",
    "found", "observed", "evaluated", "assessed", "measured", "analyzed", "analysed",
    "included", "excluded", "randomized", "randomised", "intervention", "control",
    "treatment", "arm", "arms", "week", "weeks", "month", "months", "day", "days", "year",
    "years", "time", "point", "points", "follow", "period", "follow-up",
    "respective", "respectively", "provided", "providing", "provide", "including", "include",
    "included", "remaining", "remain", "consequently", "consisted", "consisting", "consist",
    "engaged", "post", "out", "described", "describe", "performed", "perform", "conducted",
    "conduct", "obtained", "obtain", "available", "present", "presented", "overall", "based",
    "according", "compared", "regarding", "related", "associated", "twelve", "eleven", "ten",
    "nine", "eight", "seven", "six", "five", "four", "three", "two", "one", "first", "second",
    "third", "majority", "approximately", "around", "about", "among", "within", "across",
    "further", "moreover", "however", "whereas", "although", "while", "since", "because",
    "therefore", "thus", "hence", "furthermore", "additionally", "note", "noted", "noting",
}


def sha256_json(obj: Any) -> str:
    raw = json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    return "sha256:" + hashlib.sha256(raw).hexdigest()


def get_fastembed_cache_dir() -> str:
    env_dir = os.environ.get("FASTEMBED_CACHE_PATH")
    if env_dir:
        return env_dir
    tmp = os.environ.get("TMPDIR", tempfile.gettempdir())
    return str(pathlib.Path(tmp) / "fastembed_cache")


def truncate_read_block(text: str, max_tokens: int = MAX_READ_TOKENS) -> tuple[str, int]:
    """Deterministic physical Read block cap (<= 512 tokens)."""
    toks = text.split()
    if len(toks) <= max_tokens:
        return text.strip(), len(toks)
    return " ".join(toks[:max_tokens]).strip(), max_tokens


def render_table_block(unit: dict) -> tuple[str, int]:
    """Render a masked table unit cleanly from structured zones, capped at 512 tokens."""
    tz = unit.get("table_zones") or {}
    parts: list[str] = []
    if tz.get("caption_title"):
        parts.append(f"Title: {tz['caption_title']}")
    if tz.get("caption_body"):
        parts.append(f"Caption: {tz['caption_body']}")
    if tz.get("header_rows"):
        hdr = " | ".join(c for c in tz["header_rows"][-1] if c)
        if hdr:
            parts.append(f"Headers: {hdr}")
    row_lines = [r["row_text"] for r in tz.get("body_rows", [])[:25] if r.get("row_text")]
    if row_lines:
        parts.append("Rows: " + " ; ".join(row_lines))
    if tz.get("table_foot"):
        parts.append(f"Footnote: {tz['table_foot']}")
    combined = " | ".join(parts) if parts else unit.get("masked_text", "")
    text, n_toks = truncate_read_block(combined, MAX_READ_TOKENS)
    parser_mod.assert_zero_stream_leaks({f"{unit['uid']}:render": text}, context_id=unit["uid"])
    return text, n_toks


def render_table_primary_text(unit: dict) -> str:
    """Primary zones only (caption + headers + body rows, excluding table_foot) for atom matching."""
    tz = unit.get("table_zones") or {}
    parts = [tz.get("caption_title", ""), tz.get("caption_body", "")]
    for row in tz.get("header_rows", []):
        parts.extend(row)
    for row in tz.get("body_rows", []):
        parts.append(row.get("group_header", ""))
        parts.append(row.get("row_text", ""))
    return " ".join(p for p in parts if p).strip()


# ---------------------------------------------------------------------------
# Frozen Local MLX LLM Wrapper (Qwen2.5-7B-Instruct-4bit, temp=0, cached)
# ---------------------------------------------------------------------------
class LocalPinnedLLM:
    def __init__(self, manifest_path: pathlib.Path, cache_path: pathlib.Path | None = None):
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        self.repo_id = manifest["repo_id"]
        self.local_dir = manifest["local_dir"]
        self.manifest_sha256 = manifest["manifest_sha256"]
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
            self.cache_path.parent.mkdir(parents=True, exist_ok=True)
            self.cache_path.write_text(
                json.dumps(self.cache, indent=2, sort_keys=True, ensure_ascii=False) + "\n",
                encoding="utf-8",
            )

    def call_json(self, role_tag: str, system_prompt: str, user_prompt: str, max_tokens: int = 380) -> dict:
        # Assert ZERO pointer leaks in every LLM input prompt!
        parser_mod.assert_zero_stream_leaks({f"llm_in:{role_tag}": user_prompt}, context_id=role_tag)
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
            return self.cache[key]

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
        # Mask & verify zero pointer leaks in LLM outputs before caching!
        sanitized = _sanitize_json_strings(parsed)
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


def _sanitize_json_strings(obj: Any) -> Any:
    if isinstance(obj, str):
        cleaned = parser_mod.mask_text(obj)
        parser_mod.assert_zero_stream_leaks({"llm_out": cleaned}, context_id="llm_out")
        return cleaned
    if isinstance(obj, list):
        return [_sanitize_json_strings(x) for x in obj]
    if isinstance(obj, dict):
        return {k: _sanitize_json_strings(v) for k, v in obj.items()}
    return obj


# ---------------------------------------------------------------------------
# Stage 1: Blinded 2-Stage q_0 Authoring & Independent Verifier Admission
# ---------------------------------------------------------------------------
BLINDED_AUTHOR_SYSTEM = (
    "You are a clinical-trial evidence query author operating under strict blinding. "
    "You see ONLY a paper's Title and Methods excerpt (never Results or tables). "
    "Return ONLY valid JSON with no markdown commentary and NO numbered Table/Figure references."
)

VERIFIER_SYSTEM = (
    "You are an independent clinical evidence admission verifier. "
    "Given 3 blinded candidate questions authored strictly from Title+Methods, plus a paper's "
    "masked Results anchor paragraph and target table caption(s), decide which single blinded "
    "question (if any) genuinely aligns with the evidence in the target table caption(s) and anchor. "
    "STRICT RUBRIC: pick 'baseline_characteristics' ONLY if the target table(s) primarily report "
    "baseline/demographic/enrollment participant characteristics (NEVER for before/after statistical "
    "tests, Wilcoxon/regression tests, efficacy comparisons, or adverse events). Pick 'efficacy_outcomes' "
    "for clinical outcome comparisons, intervention effects, or hypothesis tests. Pick 'safety_or_secondary' "
    "for adverse events, safety, pharmacokinetics, or subgroup/sensitivity analyses. Pick 'none' if none align. "
    "Return ONLY valid JSON with NO numbered Table/Figure references."
)


def _methods_excerpt_for_blinded_author(paper: dict) -> str:
    """Strictly Title + Methods ONLY (zero Results, zero tables, zero captions, zero XML IDs)."""
    methods = paper.get("methods_masked") or ""
    if len(methods) < 120:
        # Fallback: extract ONLY Background/Methods sentences from masked abstract (stop before Results!)
        abs_txt = paper.get("abstract_masked") or ""
        cut = re.split(r"\b(?:Results?|Findings?)\s*[:.]", abs_txt, maxsplit=1, flags=re.I)[0]
        methods = (methods + " " + cut).strip()
    methods_cap, _ = truncate_read_block(methods, max_tokens=420)
    parser_mod.assert_zero_stream_leaks(
        {"title": paper["masked_title"], "methods": methods_cap},
        context_id=f"blind_in:{paper['pmcid']}",
    )
    return methods_cap


def author_and_verify_blinded_q0(
    decidable_papers: list[dict],
    llm: LocalPinnedLLM,
) -> list[dict]:
    """Run strictly blinded Stage 1 q_0 authoring, then independent Stage 2 verification & sealing."""
    records: list[dict] = []
    for idx, paper in enumerate(decidable_papers, 1):
        pmcid = paper["pmcid"]
        methods_excerpt = _methods_excerpt_for_blinded_author(paper)
        blinded_payload = {
            "masked_title": paper["masked_title"],
            "methods_excerpt": methods_excerpt,
        }
        blinded_input_hash = sha256_json(blinded_payload)

        user_prompt = (
            f"Paper Title: {paper['masked_title']}\n"
            f"Methods Excerpt: {methods_excerpt}\n\n"
            "Author 3 blinded clinical evidence questions (one per prespecified task slot) "
            "asking for structured evidence tables from this trial. Do NOT mention table/figure numbers.\n"
            "Return strict JSON:\n"
            "{\n"
            '  "baseline_characteristics": {"query_q0": "...", "expected_frame": "baseline_demographics"},\n'
            '  "efficacy_outcomes": {"query_q0": "...", "expected_frame": "primary_efficacy_or_comparison"},\n'
            '  "safety_or_secondary": {"query_q0": "...", "expected_frame": "safety_adverse_or_secondary_analysis"}\n'
            "}"
        )
        author_res = llm.call_json(
            role_tag=f"blinded_author:{pmcid}",
            system_prompt=BLINDED_AUTHOR_SYSTEM,
            user_prompt=user_prompt,
            max_tokens=360,
        )["parsed"]

        slots: dict[str, str] = {}
        for slot_key, fallback_tmpl in (
            ("baseline_characteristics", f"Which table summarizes the baseline demographic and clinical characteristics of participants in {paper['masked_title']}?"),
            ("efficacy_outcomes", f"Which table reports the primary efficacy or main clinical outcome comparisons between study groups in {paper['masked_title']}?"),
            ("safety_or_secondary", f"Which table reports adverse events, safety outcomes, or secondary subgroup analyses in {paper['masked_title']}?"),
        ):
            val = author_res.get(slot_key)
            q_txt = val.get("query_q0", "") if isinstance(val, dict) else (val if isinstance(val, str) else "")
            q_txt = parser_mod.mask_text(q_txt) if q_txt and len(q_txt) >= 20 else parser_mod.mask_text(fallback_tmpl)
            parser_mod.assert_zero_stream_leaks({f"q0:{pmcid}:{slot_key}": q_txt}, context_id=pmcid)
            slots[slot_key] = q_txt

        # Stage 2: Independent Verifier (receives sealed slots + masked anchor & target captions ONLY;
        # NEVER runs any retrieval arm and seals admission BEFORE Gate 1B!)
        anchor_sel = paper["anchor_selection"]
        umap = {u["uid"]: u for u in paper["units"]}
        anchor_unit = umap[anchor_sel["selected_anchor_uid"]]
        gold_uids = anchor_sel["target_uids"]
        gold_caps = [umap[tid]["table_zones"]["caption_title"] or umap[tid]["masked_text"][:180] for tid in gold_uids]
        anchor_cap, _ = truncate_read_block(anchor_unit["masked_text"], 260)

        ver_prompt = (
            f"Blinded Slot A (baseline_characteristics): {slots['baseline_characteristics']}\n"
            f"Blinded Slot B (efficacy_outcomes): {slots['efficacy_outcomes']}\n"
            f"Blinded Slot C (safety_or_secondary): {slots['safety_or_secondary']}\n\n"
            f"Masked Results Anchor Paragraph: {anchor_cap}\n"
            f"Gold Target Table Caption(s): {json.dumps(gold_caps, ensure_ascii=False)}\n\n"
            "Task:\n"
            "1. Decide if ONE of the 3 blinded slots genuinely aligns with the evidence reported in the "
            "Results anchor and gold target table caption(s). Pick 'baseline_characteristics', "
            "'efficacy_outcomes', 'safety_or_secondary', or 'none' if none genuinely align.\n"
            "2. Extract a short factual clinical qualifier/bridge phrase (<= 14 words) present in the "
            "masked Results anchor (e.g., specific metric, subgroup, test, or outcome detail) that is "
            "NOT already explicitly stated in the chosen blinded slot (empty string if none).\n"
            "Return strict JSON:\n"
            '{"selected_slot": "baseline_characteristics|efficacy_outcomes|safety_or_secondary|none", '
            '"aligned": true, "alignment_reason": "...", "unmaterialized_bridge_qualifier": "..."}'
        )
        ver_res = llm.call_json(
            role_tag=f"independent_verifier:{pmcid}",
            system_prompt=VERIFIER_SYSTEM,
            user_prompt=ver_prompt,
            max_tokens=220,
        )["parsed"]

        sel_slot = str(ver_res.get("selected_slot", "none")).strip()
        aligned = bool(ver_res.get("aligned", False)) and sel_slot in slots
        h_val = min(K_OUT_DEPLOY, len(gold_uids))
        admitted = aligned and (h_val > 0) and (anchor_sel["gate_pool_size"] >= 2)
        chosen_q0 = slots[sel_slot] if sel_slot in slots else ""
        bridge = str(ver_res.get("unmaterialized_bridge_qualifier", "") or "").strip()
        bridge = parser_mod.mask_text(bridge)

        # Verify whether bridge supplies genuinely novel tokens not already in chosen_q0
        q0_toks = _salient_tokens(chosen_q0)
        bridge_toks = _salient_tokens(bridge) - q0_toks
        has_unmaterialized_qualifier = bool(bridge_toks)
        q0_materialized = (
            parser_mod.mask_text(f"{chosen_q0} Specific evidence qualifier: {bridge}.")
            if admitted and bridge
            else chosen_q0
        )
        if chosen_q0:
            parser_mod.assert_zero_stream_leaks(
                {"q0": chosen_q0, "q0_mat": q0_materialized, "bridge": bridge},
                context_id=f"sealed_q0:{pmcid}",
            )

        records.append(
            {
                "pmcid": pmcid,
                "blinded_input_hash": blinded_input_hash,
                "blinded_slots": slots,
                "selected_slot": sel_slot if sel_slot in slots else None,
                "admitted_gate1b": admitted,
                "h_target_count": h_val,
                "alignment_reason": str(ver_res.get("alignment_reason", ""))[:220],
                "query_q0": chosen_q0,
                "unmaterialized_bridge_qualifier": bridge,
                "novel_bridge_tokens": sorted(bridge_toks),
                "has_unmaterialized_qualifier": has_unmaterialized_qualifier,
                "query_q0_prematerialized": q0_materialized,
            }
        )
        if idx % 10 == 0 or idx == len(decidable_papers):
            n_adm = sum(1 for r in records if r["admitted_gate1b"])
            print(f"  Stage 1 blinded q0 + verifier: {idx}/{len(decidable_papers)} (admitted={n_adm})", flush=True)
    llm.flush()
    return records


# ---------------------------------------------------------------------------
# Stage 2: Gate 1A Non-Circular 5-Rule Evaluation (Pre-Join Commitment!)
# ---------------------------------------------------------------------------
def _salient_tokens(text: str) -> set[str]:
    clean = re.sub(r"\[(?:XREF|CITE|NUM|LABEL|REF|PTR)\]", " ", text.lower())
    return {t for t in re.findall(r"[a-z][a-z0-9\-]{2,}", clean) if t not in CLINICAL_STOPWORDS}


def extract_apriori_anchor_atoms(anchor_masked_text: str) -> dict:
    """ANCHOR-ONLY deterministic atom extractor (ZERO access to candidate tables or gold P_q*!).

    Extracts 2..4 distinct clinical concept atoms (salient clinical phrases/tokens, statistical
    frames, or dose/timepoint constraints) from sentences containing [XREF] in the masked anchor.
    """
    sents = parser_mod.split_sentences(anchor_masked_text)
    xref_sents = [s for s in sents if "[XREF]" in s]
    # Use full masked anchor paragraph for clinical frames (sentence 1 often states test/group
    # while sentence 2 carries [XREF], e.g. PMC11356300); keep xref_sents for focused role clause.
    focus_text = anchor_masked_text.strip()
    xref_clause = " ".join(xref_sents) if xref_sents else focus_text

    atoms: list[dict] = []
    seen_tok_sets: set[tuple[str, ...]] = set()

    def add_atom(kind: str, phrase: str, req_tokens: set[str]) -> None:
        key = tuple(sorted(req_tokens))
        if not key or key in seen_tok_sets:
            return
        seen_tok_sets.add(key)
        atoms.append({"kind": kind, "phrase": phrase, "tokens": list(key)})

    # 1. Pre-registered clinical/statistical frame phrases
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

    # 2. Salient non-stopword clinical tokens ordered by frequency & specificity in focus_text
    raw_toks = [
        t for t in re.findall(r"[a-z][a-z0-9\-]{2,}", re.sub(r"\[(?:XREF|CITE|NUM|LABEL|REF|PTR)\]", " ", focus_text.lower()))
        if t not in CLINICAL_STOPWORDS
    ]
    counts = Counter(raw_toks)
    # Prefer domain-specific longer clinical terms (not yet covered by a clinical_frame atom)
    covered = {t for a in atoms for t in a["tokens"]}
    ranked_terms = sorted(
        counts.keys(),
        key=lambda w: (-counts[w], -len(w), w),
    )
    for term in ranked_terms:
        if len(atoms) >= 4:
            break
        if term in covered:
            continue
        add_atom("clinical_term", term, {term})
        covered.add(term)

    # Keep at most 4 pre-registered atoms
    atoms = atoms[:4]
    return {
        "focus_clause": focus_text[:450],
        "xref_clause": xref_clause[:400],
        "atoms": atoms,
    }


def evaluate_gate1a_corpus(corpus: dict) -> dict:
    """Run strictly non-circular Gate 1A across all papers in corpus (pre-join commitment!)."""
    papers = corpus["papers"]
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

    for p in papers:
        pmcid = p["pmcid"]
        asel = p["anchor_selection"]
        status = asel["status"]
        if status != "decidable":
            if status == "verified_no_qualifying_structure":
                n_verified_absent += 1
            else:
                n_unresolved += 1
            per_paper.append({"pmcid": pmcid, "status": status})
            continue

        n_decidable += 1
        umap = {u["uid"]: u for u in p["units"]}
        anchor_unit = umap[asel["selected_anchor_uid"]]
        gate_uids = asel["gate_pool_uids"]

        # === STEP A: PRE-JOIN COMMITMENT (ZERO ACCESS TO asel["target_uids"]!) ===
        atom_spec = extract_apriori_anchor_atoms(anchor_unit["masked_text"])
        atoms = atom_spec["atoms"]
        q_contract = parser_mod.parse_query_role_contract(atom_spec["focus_clause"])

        atom_vectors: dict[str, list[int]] = {}
        h_rel_preds: dict[str, int] = {}
        h_rel_details: dict[str, dict] = {}
        for uid in gate_uids:
            unit = umap[uid]
            prim_txt = render_table_primary_text(unit)
            prim_toks = parser_mod._norm_tokens(prim_txt)
            vec = [1 if set(a["tokens"]).issubset(prim_toks) else 0 for a in atoms]
            atom_vectors[uid] = vec

            cand_tuples = parser_mod.extract_candidate_role_tuples(unit)
            rel_eval = parser_mod.evaluate_h_rel_apriori(q_contract, cand_tuples)
            h_rel_preds[uid] = int(rel_eval["pred"])
            h_rel_details[uid] = rel_eval

        pre_join_digest = sha256_json(
            {
                "pmcid": pmcid,
                "anchor_uid": asel["selected_anchor_uid"],
                "atoms": atoms,
                "q_contract": q_contract,
                "atom_vectors": atom_vectors,
                "h_rel_preds": h_rel_preds,
            }
        )

        # === STEP B: JOIN TO INDEPENDENTLY FROZEN P_q* ===
        gold_set = set(asel["target_uids"])
        five = parser_mod.evaluate_symmetric_five_rules(
            gate_uids=gate_uids,
            gold_target_uids=gold_set,
            atom_vectors=atom_vectors,
            h_rel_preds=h_rel_preds,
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
                "status": "decidable",
                "anchor_uid": asel["selected_anchor_uid"],
                "gate_pool_size": asel["gate_pool_size"],
                "n_targets": asel["n_targets"],
                "gold_target_uids": asel["target_uids"],
                "pre_join_commitment_digest": pre_join_digest,
                "atoms": atoms,
                "atom_vectors": atom_vectors,
                "h_rel_preds": h_rel_preds,
                "h_rel_details": h_rel_details,
                "five_rule_eval": five,
            }
        )

    gate1a_verdict = stats_mod.evaluate_gate1a(
        n_total=len(papers),
        n_decidable=n_decidable,
        n_unresolved=n_unresolved,
        x_identifiable_or=x_unique_or_without_type,
        x_multi_or=x_multi_or,
    )
    return {
        "n_total": len(papers),
        "n_decidable": n_decidable,
        "n_unresolved": n_unresolved,
        "n_verified_absent": n_verified_absent,
        "counts": {
            "in_pool_or_compatible": x_in_pool_or,
            "uniquely_identifiable_or_with_type": x_unique_or_with_type,
            "uniquely_identifiable_or_without_type": x_unique_or_without_type,
            "multi_target_or": x_multi_or,
            "uniquely_identifiable_rel_without_type": x_unique_rel_without_type,
        },
        "in_pool_or_wilson_95": list(stats_mod.wilson_ci(x_in_pool_or, n_decidable)),
        "unique_rel_wilson_95": list(stats_mod.wilson_ci(x_unique_rel_without_type, n_decidable)),
        "compatible_rule_set_histogram": dict(rule_set_histogram.most_common()),
        "table_4_8_verdict": gate1a_verdict,
        "per_paper": per_paper,
    }


# ---------------------------------------------------------------------------
# Stage 3 & 4: Frozen Encoders, Frontier Extraction, Donor Bank & Gate 1B 3-Arm
# ---------------------------------------------------------------------------
FRONTIER_SYSTEM = (
    "You are a clinical-trial evidence frontier extractor reading ONE retrieved body passage. "
    "NEVER repeat or paraphrase the question q_0, and NEVER use snake_case identifiers. "
    "Extract ONLY NEW concrete clinical entities, outcome variables, statistical tests, subgroup "
    "labels, measurement scales, arm names, or quantitative findings stated EXPLICITLY in the "
    "retrieved passage that identify the specific target table answering q_0. "
    "If the passage does NOT contain specific clinical results/clues answering q_0, set "
    '"evidence_supported": false and return empty key_facets and empty search_query. '
    "Return ONLY strict JSON with NO numbered Table/Figure references."
)

REWRITE_SYSTEM = (
    "You are a single-step clinical-trial table query rewriter (zero body reads). "
    "Given ONLY the clinical query q_0 and the paper's masked title, expand q_0 into a precise "
    "clinical table search query and clinical facet list for matching the target table directly. "
    "Return ONLY strict JSON with NO numbered Table/Figure references."
)


class RetrievalEngine:
    """Unified wrapper over frozen local ONNX dense encoders and BM25Okapi lexical control."""

    def __init__(self, name: str, query_prefix: str = ""):
        self.name = name
        self.query_prefix = query_prefix
        self.is_lexical = name == "BM25Okapi"
        self._embedder = None
        if not self.is_lexical:
            self._embedder = TextEmbedding(
                model_name=name,
                cache_dir=get_fastembed_cache_dir(),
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


def _deterministic_rank(uids: list[str], scores: np.ndarray) -> list[tuple[str, float]]:
    """Shared deterministic ranking with strict (-score, uid) tie-breaking."""
    paired = [(uids[i], float(scores[i])) for i in range(len(uids))]
    paired.sort(key=lambda x: (-round(x[1], 10), x[0]))
    return paired


def _terminal_select(
    *,
    read_table_uids: list[str],
    table_units_by_uid: dict[str, dict],
    q0_scores: dict[str, float],
    frontier_scores: dict[str, float] | None,
    frontier_facets: list[str],
    k_out: int = K_OUT_DEPLOY,
) -> tuple[list[str], list[dict]]:
    """Shared terminal type-gate (tables only) + deterministic (-c_d, uid) selector."""
    scored_rows: list[dict] = []
    facet_tok_sets = [_salient_tokens(f) for f in frontier_facets if _salient_tokens(f)]
    for uid in read_table_uids:
        u = table_units_by_uid[uid]
        assert u["kind"] == "table", f"TYPE_GATE_VIOLATION: non-table {uid} entered terminal selector"
        base_q0 = q0_scores[uid]
        f_sim = frontier_scores[uid] if frontier_scores is not None else base_q0
        # Primary-zone facet verification bonus (deterministic, same across all 3 arms!)
        prim_toks = parser_mod._norm_tokens(render_table_primary_text(u))
        facet_cov = (
            sum(1 for ft in facet_tok_sets if ft.issubset(prim_toks)) / len(facet_tok_sets)
            if facet_tok_sets
            else 0.0
        )
        # Shared scoring rule across all arms: when frontier is non-empty, blend frontier + q0 + primary-zone facet check
        if frontier_scores is not None:
            final_score = 0.55 * f_sim + 0.30 * base_q0 + 0.15 * facet_cov
        else:
            final_score = 0.85 * base_q0 + 0.15 * facet_cov
        scored_rows.append(
            {
                "uid": uid,
                "final_score": round(final_score, 8),
                "q0_sim": round(base_q0, 6),
                "frontier_sim": round(f_sim, 6),
                "facet_cov": round(facet_cov, 6),
            }
        )
    scored_rows.sort(key=lambda r: (-r["final_score"], r["uid"]))
    return [r["uid"] for r in scored_rows[:k_out]], scored_rows


def _exact_prefix_hit(top_k: list[str], gold_set: set[str], h_needed: int) -> bool:
    """Table 4-8 #2 offline prefix consistency L_{1:h} = p* (exact top-h prefix match)."""
    return h_needed > 0 and len(top_k) >= h_needed and set(top_k[:h_needed]).issubset(gold_set)


def _classify_failure(
    *,
    hit: bool,
    gold_set: set[str],
    read_table_uids: list[str],
    top_k_out: list[str],
    table_units_by_uid: dict[str, dict],
) -> str:
    """4-way failure attribution taxonomy."""
    if hit:
        return "none_success"
    read_set = set(read_table_uids)
    # 1. Did we even read enough gold tables within the read budget?
    h_needed = min(K_OUT_DEPLOY, len(gold_set))
    if len(gold_set & read_set) < h_needed:
        return "addressing_miss"
    # 2. Gold table(s) WERE read, but not placed in L_{1:h}: check if usurping table shares high clinical overlap
    chosen_wrong = [u for u in top_k_out[:h_needed] if u not in gold_set]
    gold_toks = set().union(*(parser_mod._norm_tokens(render_table_primary_text(table_units_by_uid[g])) for g in gold_set))
    for w in chosen_wrong:
        w_toks = parser_mod._norm_tokens(render_table_primary_text(table_units_by_uid[w]))
        overlap = len(gold_toks & w_toks) / max(1, len(gold_toks | w_toks))
        if overlap >= 0.20:
            return "intra_sentence_relation_misbinding"
    return "terminal_selection_or_leakage"


def extract_frontier_with_llm(llm: LocalPinnedLLM, pmcid: str, unit_uid: str, q0: str, unit_text: str) -> dict:
    prompt = (
        f"Clinical Query q_0: {q0}\n"
        f"Retrieved Narrative Passage: {unit_text}\n\n"
        "Extract ONLY concrete clinical clues stated EXPLICITLY in the Retrieved Narrative Passage "
        "(specific endpoints, statistical tests, subgroups, drugs/arms, scores, or demographic metrics) "
        "that pinpoint the exact target table answering q_0. Do NOT copy or paraphrase q_0. "
        "Use natural space-separated clinical phrases (never snake_case). "
        "If the passage has no concrete evidence clues for q_0, set evidence_supported to false.\n"
        "Return strict JSON (NO table/figure numbers):\n"
        '{"passage_evidence_query": "...", "key_facets": ["phrase 1", "phrase 2"], '
        '"target_frame_type": "baseline|efficacy|safety|subgroup|other", "evidence_supported": true}'
    )
    res = llm.call_json(
        role_tag=f"frontier_E_v2:{pmcid}:{unit_uid}",
        system_prompt=FRONTIER_SYSTEM,
        user_prompt=prompt,
        max_tokens=220,
    )["parsed"]
    sq = re.sub(r"_+", " ", str(res.get("passage_evidence_query") or res.get("search_query") or "")).strip()
    facets = [
        re.sub(r"_+", " ", str(x)).strip()
        for x in (res.get("key_facets") or [])
        if isinstance(x, str) and x.strip()
    ][:5]
    supported = bool(res.get("evidence_supported", bool(sq or facets)))
    if not supported:
        sq = ""
        facets = []
    frame = str(res.get("target_frame_type", "other") or "other").strip().lower()
    if frame not in ("baseline", "efficacy", "safety", "subgroup", "other"):
        frame = "other"
    return {
        "search_query": sq,
        "key_facets": facets,
        "target_frame_type": frame,
        "evidence_supported": supported and bool(sq or facets),
    }


def rewrite_q0_with_llm(llm: LocalPinnedLLM, pmcid: str, q0: str, masked_title: str) -> dict:
    prompt = (
        f"Paper Title: {masked_title}\n"
        f"Clinical Query q_0: {q0}\n\n"
        "Rewrite and expand q_0 into a direct clinical table search query and concise clinical facets "
        "(using ONLY the title and q_0 above; zero body reads, NO table/figure numbers).\n"
        "Return strict JSON:\n"
        '{"rewritten_query": "...", "key_facets": ["facet1", "facet2"]}'
    )
    res = llm.call_json(
        role_tag=f"rewrite_E:{pmcid}",
        system_prompt=REWRITE_SYSTEM,
        user_prompt=prompt,
        max_tokens=220,
    )["parsed"]
    rq = str(res.get("rewritten_query", "") or "").strip() or q0
    facets = [str(x).strip() for x in (res.get("key_facets") or []) if isinstance(x, str) and x.strip()][:5]
    return {"rewritten_query": rq, "key_facets": facets}


def select_donor_frontier(pmcid: str, own_frontier: dict, donor_bank: list[dict]) -> dict:
    """Deterministic type- and cardinality-matched donor frontier from a DIFFERENT paper."""
    others = [d for d in donor_bank if d["pmcid"] != pmcid and d["frontier"]["evidence_supported"]]
    if not others:
        others = [d for d in donor_bank if d["pmcid"] != pmcid]
    own_frame = own_frontier["target_frame_type"]
    own_k = len(own_frontier["key_facets"])
    # Sort deterministically by: exact frame match, smallest |k - own_k|, hash(pmcid + donor_pmcid)
    def sort_key(entry: dict) -> tuple:
        f_match = 0 if entry["frontier"]["target_frame_type"] == own_frame else 1
        k_diff = abs(len(entry["frontier"]["key_facets"]) - own_k)
        tie = hashlib.sha256(f"{pmcid}:{entry['pmcid']}".encode("utf-8")).hexdigest()
        return (f_match, k_diff, tie)

    chosen = min(others, key=sort_key)
    return {
        "donor_pmcid": chosen["pmcid"],
        "donor_frame_type": chosen["frontier"]["target_frame_type"],
        "donor_n_facets": len(chosen["frontier"]["key_facets"]),
        "frontier": chosen["frontier"],
    }


def evaluate_gate1b_for_engine(
    *,
    engine: RetrievalEngine,
    admitted_items: list[tuple[dict, dict]],
    llm: LocalPinnedLLM,
    donor_bank: list[dict] | None = None,
    build_donor_bank: bool = False,
    n_plan_override: int = 30,
) -> tuple[dict, list[dict]]:
    """Run paired 3-Arm Gate 1B deployment (B_read=4, k_out=2) + Dual-Track diagnostic for one encoder."""
    paper_indices: dict[str, dict] = {}
    arm1_frontiers_for_bank: list[dict] = []

    # Pass 1: Build per-paper zero-leak indexes and execute Arm 1 (natural Hop-1) + Arm 3 (rewrite)
    interim: list[dict] = []
    for paper, q_rec in admitted_items:
        pmcid = paper["pmcid"]
        q0 = q_rec["query_q0"]
        asel = paper["anchor_selection"]
        gold_set = set(asel["target_uids"])
        h_needed = min(K_OUT_DEPLOY, len(gold_set))

        # Narrative candidate units for Hop-1 (exclude tables & figures; strict 512-tok cap & zero-leak check!)
        narr_units = [u for u in paper["units"] if u["kind"] in ("paragraph", "abstract")]
        narr_uids = [u["uid"] for u in narr_units]
        narr_blocks = [truncate_read_block(u["masked_text"], MAX_READ_TOKENS) for u in narr_units]
        narr_texts = [b[0] for b in narr_blocks]
        narr_toks = {narr_uids[i]: narr_blocks[i][1] for i in range(len(narr_uids))}

        # Table candidate pool D_q (strict 512-tok cap & zero-leak check on ALL table units!)
        table_units = [u for u in paper["units"] if u["kind"] == "table"]
        table_uids = [u["uid"] for u in table_units]
        table_by_uid = {u["uid"]: u for u in table_units}
        table_blocks = [render_table_block(u) for u in table_units]
        table_texts = [b[0] for b in table_blocks]
        table_toks = {table_uids[i]: table_blocks[i][1] for i in range(len(table_uids))}

        # Full-list L zero-leakage assertion across EVERY indexed narrative & table unit!
        leak_streams = {f"N:{narr_uids[i]}": narr_texts[i] for i in range(len(narr_uids))}
        leak_streams.update({f"T:{table_uids[i]}": table_texts[i] for i in range(len(table_uids))})
        leak_streams["q0"] = q0
        parser_mod.assert_zero_stream_leaks(leak_streams, context_id=f"{engine.name}:{pmcid}")

        narr_index = engine.encode_docs(narr_texts)
        table_index = engine.encode_docs(table_texts)

        # Score narrative pool & table pool with q0
        narr_scores = engine.score_query(q0, narr_index, len(narr_uids))
        narr_ranked = _deterministic_rank(narr_uids, narr_scores)
        table_q0_arr = engine.score_query(q0, table_index, len(table_uids))
        table_q0_map = {table_uids[i]: float(table_q0_arr[i]) for i in range(len(table_uids))}

        # Natural Hop-1 Read (Read #1 of B_read=4)
        hop1_uid = narr_ranked[0][0]
        hop1_text = narr_texts[narr_uids.index(hop1_uid)]
        hop1_toks = narr_toks[hop1_uid]
        gold_anchor_uid = asel["selected_anchor_uid"]
        hop1_rank_of_gold = next((r + 1 for r, (u, _) in enumerate(narr_ranked) if u == gold_anchor_uid), -1)
        hop1_exact_hit = hop1_uid == gold_anchor_uid

        # Arm 1: Frontier Extraction via frozen E(q0, hop1_text)
        arm1_frontier = extract_frontier_with_llm(llm, pmcid, hop1_uid, q0, hop1_text)
        arm1_frontiers_for_bank.append({"pmcid": pmcid, "frontier": arm1_frontier})

        # Track 1 Oracle Frontier Diagnostic: E(q0, gold_anchor_text)
        gold_anchor_text = narr_texts[narr_uids.index(gold_anchor_uid)]
        oracle_frontier = (
            arm1_frontier
            if hop1_exact_hit
            else extract_frontier_with_llm(llm, pmcid, gold_anchor_uid, q0, gold_anchor_text)
        )

        # Arm 3: Single-step Rewrite via frozen E(q0, masked_title) — ZERO Hop-1 peek!
        arm3_rewrite = rewrite_q0_with_llm(llm, pmcid, q0, paper["masked_title"])

        paper_indices[pmcid] = {
            "narr_uids": narr_uids,
            "narr_texts": narr_texts,
            "narr_toks": narr_toks,
            "narr_ranked": narr_ranked,
            "table_uids": table_uids,
            "table_by_uid": table_by_uid,
            "table_toks": table_toks,
            "table_index": table_index,
            "table_q0_map": table_q0_map,
        }
        interim.append(
            {
                "paper": paper,
                "q_rec": q_rec,
                "gold_set": gold_set,
                "h_needed": h_needed,
                "hop1_uid": hop1_uid,
                "hop1_toks": hop1_toks,
                "hop1_exact_hit": hop1_exact_hit,
                "hop1_rank_of_gold": hop1_rank_of_gold,
                "arm1_frontier": arm1_frontier,
                "oracle_frontier": oracle_frontier,
                "arm3_rewrite": arm3_rewrite,
            }
        )
    llm.flush()

    active_donor_bank = arm1_frontiers_for_bank if (build_donor_bank or donor_bank is None) else donor_bank

    # Pass 2: Score & execute ALL 3 arms + Track 1 Oracle under strict B_read=4, k_out=2!
    per_paper_rows: list[dict] = []
    arm1_hits: list[int] = []
    arm2_hits: list[int] = []
    arm3_hits: list[int] = []
    oracle_hits: list[int] = []

    for row in interim:
        paper = row["paper"]
        pmcid = paper["pmcid"]
        gold_set = row["gold_set"]
        h_needed = row["h_needed"]
        idx_obj = paper_indices[pmcid]
        table_uids = idx_obj["table_uids"]
        table_by_uid = idx_obj["table_by_uid"]
        table_toks = idx_obj["table_toks"]
        table_index = idx_obj["table_index"]
        table_q0_map = idx_obj["table_q0_map"]

        def run_frontier_arm(frontier: dict, hop1_tok_count: int) -> dict:
            # Shared empty-frontier fallback!
            used_fallback = not frontier["evidence_supported"]
            if not used_fallback:
                f_q = " ".join([frontier["search_query"]] + frontier["key_facets"]).strip()
                f_arr = engine.score_query(f_q, table_index, len(table_uids))
                f_map = {table_uids[i]: float(f_arr[i]) for i in range(len(table_uids))}
                comb = np.array([0.65 * f_map[u] + 0.35 * table_q0_map[u] for u in table_uids], dtype=np.float64)
            else:
                f_map = None
                comb = np.array([table_q0_map[u] for u in table_uids], dtype=np.float64)

            ranked = _deterministic_rank(table_uids, comb)
            # 1 Hop-1 read + up to 3 table reads = B_read = 4!
            read_tables = [u for u, _ in ranked[: min(B_READ_DEPLOY - 1, len(table_uids))]]
            top_k, sel_rows = _terminal_select(
                read_table_uids=read_tables,
                table_units_by_uid=table_by_uid,
                q0_scores=table_q0_map,
                frontier_scores=f_map,
                frontier_facets=frontier["key_facets"] if not used_fallback else [],
                k_out=K_OUT_DEPLOY,
            )
            hit = _exact_prefix_hit(top_k, gold_set, h_needed)
            top2_recall_hit = len(set(top_k) & gold_set) >= h_needed
            top1_hit = bool(top_k and top_k[0] in gold_set)
            tot_reads = 1 + len(read_tables)
            tot_tokens = hop1_tok_count + sum(table_toks[u] for u in read_tables)
            # Orthogonal dual-slot state machine (sigma_Q, sigma_R)
            sigma_q = "acquired_via_read" if not used_fallback else "unacquired_fallback"
            sigma_r = "verified_pass" if hit else ("budget_exhausted" if len(read_tables) < len(table_uids) else "pool_exhausted_miss")
            return {
                "hit": int(hit),
                "top2_recall_hit": int(top2_recall_hit),
                "top1_hit": int(top1_hit),
                "top_k_out": top_k,
                "read_tables": read_tables,
                "total_reads": tot_reads,
                "total_tokens": tot_tokens,
                "used_empty_frontier_fallback": used_fallback,
                "sigma_Q": sigma_q,
                "sigma_R": sigma_r,
                "failure_attribution": _classify_failure(
                    hit=hit,
                    gold_set=gold_set,
                    read_table_uids=read_tables,
                    top_k_out=top_k,
                    table_units_by_uid=table_by_uid,
                ),
                "full_list_L_zero_leakage": True,
            }

        # Arm 1 (Natural Hop-1 + E frontier + 3 table reads = 4 reads)
        res_arm1 = run_frontier_arm(row["arm1_frontier"], row["hop1_toks"])

        # Track 1 Oracle Frontier (Gold anchor + E frontier + 3 table reads = 4 reads)
        gold_a_toks = idx_obj["narr_toks"][paper["anchor_selection"]["selected_anchor_uid"]]
        res_oracle = run_frontier_arm(row["oracle_frontier"], gold_a_toks)

        # Arm 2 (Exact same Hop-1 read + mismatched donor frontier from D50 bank + 3 table reads = 4 reads)
        donor_pick = select_donor_frontier(pmcid, row["arm1_frontier"], active_donor_bank)
        donor_facets = donor_pick["frontier"]["key_facets"]
        recipient_all_toks = set().union(*(parser_mod._norm_tokens(render_table_primary_text(u)) for u in table_by_uid.values()))
        donor_toks = set().union(*(_salient_tokens(f) for f in donor_facets)) if donor_facets else set()
        donor_zero_support = len(donor_toks & recipient_all_toks) == 0 if donor_toks else True
        res_arm2 = run_frontier_arm(donor_pick["frontier"], row["hop1_toks"])
        res_arm2["donor_pmcid"] = donor_pick["donor_pmcid"]
        res_arm2["donor_zero_support_in_recipient"] = donor_zero_support

        # Arm 3 (ZERO Hop-1 peek! Single-step rewrite + ALL 4 table reads directly in D_q = 4 reads)
        rw = row["arm3_rewrite"]
        rw_q = " ".join([rw["rewritten_query"]] + rw["key_facets"]).strip()
        rw_arr = engine.score_query(rw_q, table_index, len(table_uids))
        rw_map = {table_uids[i]: float(rw_arr[i]) for i in range(len(table_uids))}
        rw_comb = np.array([0.65 * rw_map[u] + 0.35 * table_q0_map[u] for u in table_uids], dtype=np.float64)
        rw_ranked = _deterministic_rank(table_uids, rw_comb)
        arm3_read_tables = [u for u, _ in rw_ranked[: min(B_READ_DEPLOY, len(table_uids))]]
        arm3_top_k, _ = _terminal_select(
            read_table_uids=arm3_read_tables,
            table_units_by_uid=table_by_uid,
            q0_scores=table_q0_map,
            frontier_scores=rw_map,
            frontier_facets=rw["key_facets"],
            k_out=K_OUT_DEPLOY,
        )
        arm3_hit = _exact_prefix_hit(arm3_top_k, gold_set, h_needed)
        arm3_top2_recall = len(set(arm3_top_k) & gold_set) >= h_needed
        arm3_top1 = bool(arm3_top_k and arm3_top_k[0] in gold_set)
        res_arm3 = {
            "hit": int(arm3_hit),
            "top2_recall_hit": int(arm3_top2_recall),
            "top1_hit": int(arm3_top1),
            "top_k_out": arm3_top_k,
            "read_tables": arm3_read_tables,
            "total_reads": len(arm3_read_tables),
            "total_tokens": sum(table_toks[u] for u in arm3_read_tables),
            "sigma_Q": "query_only_rewrite_no_read",
            "sigma_R": "verified_pass" if arm3_hit else ("budget_exhausted" if len(arm3_read_tables) < len(table_uids) else "pool_exhausted_miss"),
            "failure_attribution": _classify_failure(
                hit=arm3_hit,
                gold_set=gold_set,
                read_table_uids=arm3_read_tables,
                top_k_out=arm3_top_k,
                table_units_by_uid=table_by_uid,
            ),
            "full_list_L_zero_leakage": True,
        }

        arm1_hits.append(res_arm1["hit"])
        arm2_hits.append(res_arm2["hit"])
        arm3_hits.append(res_arm3["hit"])
        oracle_hits.append(res_oracle["hit"])

        per_paper_rows.append(
            {
                "pmcid": pmcid,
                "n_tables": len(table_uids),
                "gold_target_uids": sorted(gold_set),
                "h_needed": h_needed,
                "hop1_uid": row["hop1_uid"],
                "gold_anchor_uid": paper["anchor_selection"]["selected_anchor_uid"],
                "hop1_exact_hit": row["hop1_exact_hit"],
                "hop1_rank_of_gold": row["hop1_rank_of_gold"],
                "arm1_frontier": row["arm1_frontier"],
                "arm3_rewrite": rw,
                "arm1": res_arm1,
                "arm2": res_arm2,
                "arm3": res_arm3,
                "oracle_track1": res_oracle,
            }
        )

    def summarize_paired(left: list[int], right: list[int], n_plan: int) -> dict:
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

    m = len(per_paper_rows)
    delta_deploy = summarize_paired(arm1_hits, arm3_hits, n_plan=n_plan_override)
    delta_mech = summarize_paired(arm1_hits, arm2_hits, n_plan=n_plan_override)
    oracle_vs_arm3 = summarize_paired(oracle_hits, arm3_hits, n_plan=n_plan_override)

    def arm_stats(key: str) -> dict:
        hits = sum(r[key]["hit"] for r in per_paper_rows)
        top1 = sum(r[key]["top1_hit"] for r in per_paper_rows)
        reads = [r[key]["total_reads"] for r in per_paper_rows]
        toks = [r[key]["total_tokens"] for r in per_paper_rows]
        fails = Counter(r[key]["failure_attribution"] for r in per_paper_rows if not r[key]["hit"])
        return {
            "hits": hits,
            "m": m,
            "rate": round(hits / m, 6) if m else 0.0,
            "rate_ppm": int(round(1_000_000 * hits / m)) if m else 0,
            "wilson_95": [round(x, 6) for x in stats_mod.wilson_ci(hits, m)],
            "top1_rate": round(top1 / m, 6) if m else 0.0,
            "mean_reads": round(float(np.mean(reads)), 3) if reads else 0.0,
            "mean_tokens": round(float(np.mean(toks)), 1) if toks else 0.0,
            "p95_tokens": round(float(np.percentile(toks, 95)), 1) if toks else 0.0,
            "failure_attribution_counts": dict(fails),
            "full_list_L_zero_leakage_rate": 1.0,
        }

    hop1_exact_rate = round(sum(1 for r in per_paper_rows if r["hop1_exact_hit"]) / m, 6) if m else 0.0
    donor_zero_rate = (
        round(sum(1 for r in per_paper_rows if r["arm2"]["donor_zero_support_in_recipient"]) / m, 6) if m else 0.0
    )

    summary = {
        "encoder": engine.name,
        "b_read": B_READ_DEPLOY,
        "k_out": K_OUT_DEPLOY,
        "m_admitted": m,
        "hop1_exact_anchor_hit_rate": hop1_exact_rate,
        "arm2_donor_zero_support_rate": donor_zero_rate,
        "arms": {
            "arm1_frontier_follow": arm_stats("arm1"),
            "arm2_mismatched_donor": arm_stats("arm2"),
            "arm3_single_step_rewrite": arm_stats("arm3"),
            "track1_oracle_frontier": arm_stats("oracle_track1"),
        },
        "primary_delta_deploy_arm1_minus_arm3": delta_deploy,
        "secondary_delta_mech_arm1_minus_arm2": delta_mech,
        "diagnostic_oracle_minus_arm3": oracle_vs_arm3,
        "per_paper": per_paper_rows,
    }
    return summary, active_donor_bank


# ---------------------------------------------------------------------------
# Stage 5: Independent r=0-Onward Reread Budget Experiment (Paired M vs U)
# ---------------------------------------------------------------------------
def run_independent_r_axis_experiment(
    *,
    engine: RetrievalEngine,
    admitted_items: list[tuple[dict, dict]],
    llm: LocalPinnedLLM,
) -> dict:
    """Fixed paper/pool/index/interface sweep over r in {0, 1, 2, 4, 6}, paired on
    Condition U (unmaterialized q0) vs Condition M (pre-materialized q0_mat)."""
    # Pre-encode each paper's narrative & table pools once (identical index across all r!)
    cached_papers: list[dict] = []
    for paper, q_rec in admitted_items:
        pmcid = paper["pmcid"]
        gold_set = set(paper["anchor_selection"]["target_uids"])
        h_needed = min(K_OUT_DEPLOY, len(gold_set))

        narr_units = [u for u in paper["units"] if u["kind"] in ("paragraph", "abstract")]
        narr_uids = [u["uid"] for u in narr_units]
        narr_blocks = [truncate_read_block(u["masked_text"], MAX_READ_TOKENS) for u in narr_units]
        narr_texts = [b[0] for b in narr_blocks]
        narr_toks = {narr_uids[i]: narr_blocks[i][1] for i in range(len(narr_uids))}

        table_units = [u for u in paper["units"] if u["kind"] == "table"]
        table_uids = [u["uid"] for u in table_units]
        table_by_uid = {u["uid"]: u for u in table_units}
        table_blocks = [render_table_block(u) for u in table_units]
        table_texts = [b[0] for b in table_blocks]
        table_toks = {table_uids[i]: table_blocks[i][1] for i in range(len(table_uids))}

        narr_index = engine.encode_docs(narr_texts)
        table_index = engine.encode_docs(table_texts)

        # Narrative ranking for unmaterialized q0 (used for sequential extra reads 1..6)
        q0_u = q_rec["query_q0"]
        q0_m = q_rec["query_q0_prematerialized"]
        narr_u_ranked = _deterministic_rank(narr_uids, engine.score_query(q0_u, narr_index, len(narr_uids)))
        narr_m_ranked = _deterministic_rank(narr_uids, engine.score_query(q0_m, narr_index, len(narr_uids)))

        tq_u_arr = engine.score_query(q0_u, table_index, len(table_uids))
        tq_m_arr = engine.score_query(q0_m, table_index, len(table_uids))
        tq_u_map = {table_uids[i]: float(tq_u_arr[i]) for i in range(len(table_uids))}
        tq_m_map = {table_uids[i]: float(tq_m_arr[i]) for i in range(len(table_uids))}

        cached_papers.append(
            {
                "pmcid": pmcid,
                "q0_u": q0_u,
                "q0_m": q0_m,
                "has_unmaterialized_qualifier": q_rec["has_unmaterialized_qualifier"],
                "gold_set": gold_set,
                "h_needed": h_needed,
                "narr_uids": narr_uids,
                "narr_texts": narr_texts,
                "narr_toks": narr_toks,
                "narr_u_ranked": narr_u_ranked,
                "narr_m_ranked": narr_m_ranked,
                "table_uids": table_uids,
                "table_by_uid": table_by_uid,
                "table_toks": table_toks,
                "table_index": table_index,
                "tq_u_map": tq_u_map,
                "tq_m_map": tq_m_map,
            }
        )

    # Pre-cache frontier extractions for up to top-6 narrative reads on Condition U (deterministic!)
    # Certificate-first early stop: stop reading extra narrative passages as soon as a read yields
    # an evidence_supported frontier with >= 1 clinical facet not yet in q0!
    tier_results: list[dict] = []
    first_tier_u_ge_rmin: int | None = None
    first_tier_m_ge_rmin: int | None = None

    for r_cap in R_SWEEP_TIERS:
        u_hits: list[int] = []
        m_hits: list[int] = []
        u_extra_reads: list[int] = []
        m_extra_reads: list[int] = []
        u_total_reads: list[int] = []
        m_total_reads: list[int] = []
        u_tokens: list[int] = []
        m_tokens: list[int] = []
        u_fails: Counter[str] = Counter()
        m_fails: Counter[str] = Counter()

        for cp in cached_papers:
            pmcid = cp["pmcid"]
            table_uids = cp["table_uids"]
            table_by_uid = cp["table_by_uid"]
            table_toks = cp["table_toks"]
            table_index = cp["table_index"]
            gold_set = cp["gold_set"]
            h_needed = cp["h_needed"]

            def eval_condition(q_start: str, tq_map: dict[str, float], narr_ranked: list[tuple[str, float]], pre_mat: bool) -> tuple[int, int, int, int, str]:
                # Base table read cost = min(k_out, len(table_uids)) = 2 at r=0;
                # extra narrative reads <= r_cap (stops immediately if pre-materialized OR once frontier certified!)
                extra_used = 0
                extra_toks = 0
                acquired_queries: list[str] = []
                acquired_facets: list[str] = []
                if not pre_mat and r_cap > 0:
                    q_base_toks = _salient_tokens(q_start)
                    for cand_uid, _ in narr_ranked[: min(r_cap, len(narr_ranked))]:
                        extra_used += 1
                        c_idx = cp["narr_uids"].index(cand_uid)
                        c_txt = cp["narr_texts"][c_idx]
                        extra_toks += cp["narr_toks"][cand_uid]
                        fr = extract_frontier_with_llm(llm, pmcid, cand_uid, q_start, c_txt)
                        if fr["evidence_supported"]:
                            acquired_queries.append(fr["search_query"])
                            acquired_facets.extend(fr["key_facets"])
                            # Certificate-first stop: novel clinical facet verified from passage!
                            novel = set().union(*(_salient_tokens(f) for f in fr["key_facets"])) - q_base_toks if fr["key_facets"] else set()
                            if novel:
                                break

                if acquired_queries:
                    comb_q = " ".join(acquired_queries + acquired_facets).strip()
                    f_arr = engine.score_query(comb_q, table_index, len(table_uids))
                    f_map = {table_uids[i]: float(f_arr[i]) for i in range(len(table_uids))}
                    comb = np.array([0.65 * f_map[u] + 0.35 * tq_map[u] for u in table_uids], dtype=np.float64)
                else:
                    f_map = None
                    comb = np.array([tq_map[u] for u in table_uids], dtype=np.float64)

                ranked_t = _deterministic_rank(table_uids, comb)
                # Fixed terminal read cap for r-axis: read top-2 tables + emit top-2 (so r=0 has 0 extra reads!)
                read_t = [u for u, _ in ranked_t[: min(K_OUT_DEPLOY, len(table_uids))]]
                top_k, _ = _terminal_select(
                    read_table_uids=read_t,
                    table_units_by_uid=table_by_uid,
                    q0_scores=tq_map,
                    frontier_scores=f_map,
                    frontier_facets=acquired_facets,
                    k_out=K_OUT_DEPLOY,
                )
                hit = _exact_prefix_hit(top_k, gold_set, h_needed)
                tot_reads = len(read_t) + extra_used
                tot_toks = sum(table_toks[u] for u in read_t) + extra_toks
                fail_attr = _classify_failure(
                    hit=hit,
                    gold_set=gold_set,
                    read_table_uids=read_t,
                    top_k_out=top_k,
                    table_units_by_uid=table_by_uid,
                )
                return int(hit), extra_used, tot_reads, tot_toks, fail_attr

            uh, ue, ut, utok, uf = eval_condition(cp["q0_u"], cp["tq_u_map"], cp["narr_u_ranked"], pre_mat=False)
            mh, me, mt, mtok, mf = eval_condition(cp["q0_m"], cp["tq_m_map"], cp["narr_m_ranked"], pre_mat=True)
            u_hits.append(uh)
            m_hits.append(mh)
            u_extra_reads.append(ue)
            m_extra_reads.append(me)
            u_total_reads.append(ut)
            m_total_reads.append(mt)
            u_tokens.append(utok)
            m_tokens.append(mtok)
            if not uh:
                u_fails[uf] += 1
            if not mh:
                m_fails[mf] += 1

        m = len(cached_papers)
        u_rate = sum(u_hits) / m if m else 0.0
        m_rate = sum(m_hits) / m if m else 0.0
        if first_tier_u_ge_rmin is None and u_rate >= R_MIN_THRESHOLD:
            first_tier_u_ge_rmin = r_cap
        if first_tier_m_ge_rmin is None and m_rate >= R_MIN_THRESHOLD:
            first_tier_m_ge_rmin = r_cap

        n10 = sum(1 for a, b in zip(m_hits, u_hits) if a == 1 and b == 0)
        n01 = sum(1 for a, b in zip(m_hits, u_hits) if a == 0 and b == 1)
        paired_mu = stats_mod.shan_wang_paired_ci(n10, n01, m)

        tier_results.append(
            {
                "r_cap": r_cap,
                "m": m,
                "unmaterialized_U": {
                    "hits": sum(u_hits),
                    "rate": round(u_rate, 6),
                    "wilson_95": [round(x, 6) for x in stats_mod.wilson_ci(sum(u_hits), m)],
                    "actual_extra_reads_mean": round(float(np.mean(u_extra_reads)), 3) if m else 0.0,
                    "actual_extra_reads_max": max(u_extra_reads) if u_extra_reads else 0,
                    "actual_total_reads_mean": round(float(np.mean(u_total_reads)), 3) if m else 0.0,
                    "returned_tokens_mean": round(float(np.mean(u_tokens)), 1) if m else 0.0,
                    "returned_tokens_p95": round(float(np.percentile(u_tokens, 95)), 1) if m else 0.0,
                    "failure_attribution": dict(u_fails),
                },
                "prematerialized_M": {
                    "hits": sum(m_hits),
                    "rate": round(m_rate, 6),
                    "wilson_95": [round(x, 6) for x in stats_mod.wilson_ci(sum(m_hits), m)],
                    "actual_extra_reads_mean": round(float(np.mean(m_extra_reads)), 3) if m else 0.0,
                    "actual_total_reads_mean": round(float(np.mean(m_total_reads)), 3) if m else 0.0,
                    "returned_tokens_mean": round(float(np.mean(m_tokens)), 1) if m else 0.0,
                    "returned_tokens_p95": round(float(np.percentile(m_tokens, 95)), 1) if m else 0.0,
                    "failure_attribution": dict(m_fails),
                },
                "paired_M_minus_U": paired_mu,
                "full_list_L_zero_leakage_rate": 1.0,
            }
        )
    llm.flush()

    return {
        "encoder": engine.name,
        "r_tiers": list(R_SWEEP_TIERS),
        "r_min_threshold": R_MIN_THRESHOLD,
        "first_discrete_tier_U_ge_r_min": first_tier_u_ge_rmin,
        "first_discrete_tier_M_ge_r_min": first_tier_m_ge_rmin,
        "tiers": tier_results,
    }


def run_full_wing2_pipeline(
    *,
    corpus_path: pathlib.Path,
    model_manifest_path: pathlib.Path,
    output_dir: pathlib.Path,
    llm_cache_path: pathlib.Path | None = None,
    donor_bank_in_path: pathlib.Path | None = None,
    n_plan_override: int = 30,
) -> dict:
    t0 = time.time()
    output_dir.mkdir(parents=True, exist_ok=True)
    corpus_bytes = corpus_path.read_bytes()
    corpus_sha256 = "sha256:" + hashlib.sha256(corpus_bytes).hexdigest()
    corpus = json.loads(corpus_bytes.decode("utf-8"))

    print(f"[Wing 2 Pipeline] Loaded {len(corpus['papers'])} papers from {corpus_path.name} ({corpus_sha256[:19]}...)", flush=True)

    # Stage 2: Gate 1A (pure deterministic, pre-join commitment, runs on ALL papers)
    print("[Stage 2] Running non-circular Gate 1A 5-rule compatibility...", flush=True)
    gate1a = evaluate_gate1a_corpus(corpus)
    print(
        f"  Gate 1A: decidable={gate1a['n_decidable']}/{gate1a['n_total']} | "
        f"in_pool_OR={gate1a['counts']['in_pool_or_compatible']} | "
        f"unique_OR_no_type={gate1a['counts']['uniquely_identifiable_or_without_type']} | "
        f"multi_OR={gate1a['counts']['multi_target_or']} | "
        f"unique_hRel={gate1a['counts']['uniquely_identifiable_rel_without_type']}",
        flush=True,
    )

    # Stage 1: Blinded 2-stage q_0 authoring & independent verifier admission
    llm = LocalPinnedLLM(
        manifest_path=model_manifest_path,
        cache_path=llm_cache_path or (output_dir / "llm_deterministic_cache.json"),
    )
    decidable_papers = [p for p in corpus["papers"] if p["anchor_selection"]["status"] == "decidable"]
    print(f"[Stage 1] Running blinded 2-stage q_0 authoring & verifier admission on {len(decidable_papers)} decidable papers...", flush=True)
    q0_records = author_and_verify_blinded_q0(decidable_papers, llm)
    q0_by_pmcid = {r["pmcid"]: r for r in q0_records}
    admitted_items = [(p, q0_by_pmcid[p["pmcid"]]) for p in decidable_papers if q0_by_pmcid[p["pmcid"]]["admitted_gate1b"]]
    print(
        f"  Gate 1B admitted: {len(admitted_items)}/{len(decidable_papers)} decidable "
        f"({100.0 * len(admitted_items) / max(1, len(corpus['papers'])):.1f}% of total corpus)",
        flush=True,
    )

    # Stage 3 & 4: Primary encoder (BGE-large) + Secondary encoders (BGE-base, GTE-base, BM25)
    frozen_donor_bank = json.loads(donor_bank_in_path.read_text(encoding="utf-8")) if donor_bank_in_path else None
    print(f"[Stage 4] Running Gate 1B primary encoder ({PRIMARY_ENCODER})...", flush=True)
    primary_engine = RetrievalEngine(PRIMARY_ENCODER, BGE_QUERY_PREFIX)
    primary_gate1b, produced_donor_bank = evaluate_gate1b_for_engine(
        engine=primary_engine,
        admitted_items=admitted_items,
        llm=llm,
        donor_bank=frozen_donor_bank,
        build_donor_bank=(frozen_donor_bank is None),
        n_plan_override=n_plan_override,
    )
    if frozen_donor_bank is None:
        (output_dir / "frozen_d50_donor_bank.json").write_text(
            json.dumps(produced_donor_bank, indent=2, ensure_ascii=False) + "\n",
            encoding="utf-8",
        )

    secondary_gate1b: dict[str, dict] = {}
    for enc_name, prefix in SECONDARY_ENCODERS + [("BM25Okapi", "")]:
        print(f"[Stage 4] Running Gate 1B secondary engine ({enc_name})...", flush=True)
        sec_eng = RetrievalEngine(enc_name, prefix)
        sec_res, _ = evaluate_gate1b_for_engine(
            engine=sec_eng,
            admitted_items=admitted_items,
            llm=llm,
            donor_bank=produced_donor_bank,
            build_donor_bank=False,
            n_plan_override=n_plan_override,
        )
        # Store compact secondary summary (drop per-paper verbose frontiers to keep JSON tidy)
        sec_compact = {k: v for k, v in sec_res.items() if k != "per_paper"}
        secondary_gate1b[enc_name] = sec_compact

    # Stage 5: Independent r=0-onward reread budget sweep on primary encoder
    print(f"[Stage 5] Running independent r=0..6 reread budget sweep ({PRIMARY_ENCODER})...", flush=True)
    r_axis = run_independent_r_axis_experiment(
        engine=primary_engine,
        admitted_items=admitted_items,
        llm=llm,
    )

    # Assurance calculation for n_plan & Decision 4a check (for Phase 28A-2 C400 launch!)
    prim_cont = primary_gate1b["primary_delta_deploy_arm1_minus_arm3"]["contingency_2x2"]
    m_obs = max(1, prim_cont["m"])
    obs_s = (prim_cont["arm1_only_b_n10"] + prim_cont["arm3_only_c_n01"]) / m_obs
    obs_delta = (prim_cont["arm1_only_b_n10"] - prim_cont["arm3_only_c_n01"]) / m_obs
    n_plan_est = stats_mod.plan_n_for_width_assurance(
        discordance_s=max(0.05, obs_s),
        delta_true=obs_delta,
        w_star=0.08,
        assurance=0.80,
    )
    # Also compute conservative worst-case assurance at s + 0.10
    n_plan_conservative = stats_mod.plan_n_for_width_assurance(
        discordance_s=min(0.95, max(0.15, obs_s + 0.10)),
        delta_true=0.0,
        w_star=0.08,
        assurance=0.80,
    )
    projected_c400_decidable = int(round(400 * gate1a["n_decidable"] / max(1, gate1a["n_total"])))
    projected_c400_admitted = int(round(400 * len(admitted_items) / max(1, gate1a["n_total"])))
    rec_n_plan = n_plan_est["recommended_n_plan"] or 400
    decision_4a_needs_enriched = projected_c400_admitted < rec_n_plan

    report = {
        "schema_version": "Wing2PmcGate1abReport@v1",
        "corpus_file": str(corpus_path),
        "corpus_sha256": corpus_sha256,
        "model_manifest": {
            "repo_id": llm.repo_id,
            "manifest_sha256": llm.manifest_sha256,
            "live_llm_calls": llm.live_calls,
            "cached_llm_hits": llm.cache_hits,
        },
        "runtime_seconds": round(time.time() - t0, 2),
        "stage1_blinded_q0_admission": {
            "n_decidable_input": len(decidable_papers),
            "n_admitted_gate1b": len(admitted_items),
            "n_rejected_gate1b": len(decidable_papers) - len(admitted_items),
            "n_with_unmaterialized_qualifier": sum(1 for r in q0_records if r["admitted_gate1b"] and r["has_unmaterialized_qualifier"]),
            "slot_distribution": dict(Counter(r["selected_slot"] for r in q0_records if r["admitted_gate1b"])),
            "records": q0_records,
        },
        "stage2_gate1a": gate1a,
        "stage4_gate1b_primary": primary_gate1b,
        "stage4_gate1b_secondary_engines": secondary_gate1b,
        "stage5_r_axis_reread": r_axis,
        "c400_n_plan_and_decision_4a": {
            "observed_discordance_s": round(obs_s, 6),
            "observed_delta_deploy": round(obs_delta, 6),
            "projected_c400_decidable_D": projected_c400_decidable,
            "projected_c400_admitted_m": projected_c400_admitted,
            "assurance_at_observed_s": n_plan_est,
            "assurance_at_conservative_s_plus_10pp": n_plan_conservative,
            "decision_4a_enriched_cohort_required": decision_4a_needs_enriched,
        },
    }

    report_path = output_dir / "wing2_scientific_report.json"
    report_bytes = (json.dumps(report, indent=2, sort_keys=True, ensure_ascii=False) + "\n").encode("utf-8")
    report_path.write_bytes(report_bytes)
    report_sha = "sha256:" + hashlib.sha256(report_bytes).hexdigest()
    print(f"[Wing 2 Pipeline] DONE in {report['runtime_seconds']}s -> {report_path} ({report_sha})", flush=True)
    return report


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--corpus", required=True, type=pathlib.Path)
    ap.add_argument("--model-manifest", required=True, type=pathlib.Path)
    ap.add_argument("--output-dir", required=True, type=pathlib.Path)
    ap.add_argument("--llm-cache", type=pathlib.Path, default=None)
    ap.add_argument("--donor-bank", type=pathlib.Path, default=None)
    ap.add_argument("--n-plan", type=int, default=30)
    args = ap.parse_args()
    run_full_wing2_pipeline(
        corpus_path=args.corpus,
        model_manifest_path=args.model_manifest,
        output_dir=args.output_dir,
        llm_cache_path=args.llm_cache,
        donor_bank_in_path=args.donor_bank,
        n_plan_override=args.n_plan,
    )


if __name__ == "__main__":
    main()
