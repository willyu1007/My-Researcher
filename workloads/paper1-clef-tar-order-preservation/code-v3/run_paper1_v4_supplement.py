#!/usr/bin/env python3
"""Paper 1 v4 Supplemental Checks (v3 clean benchmark):
1. Uncovered CLEF qrel_pos (243/1,184) distribution, deterministic rule-based taxonomy,
   and coverage-stratified unconditional vs conditional human nDCG@10 sensitivity.
2. Discrete extractor ablations: pre-audit guard ablation (Auto-Unguarded) and uncurated
   literal matching (Auto-RawLabel) with measured extraction latency across BGE-L/BGE-B/GTE-B.
3. End-to-end N=100,000 (1024d) FAISS Filtered-HNSW vs Post-Filtered HNSW vs Exact Postings
   Pushdown vs Executed Hybrid Selectors vs Calibrated & Linear-1-Matvec Full Additive Scans
   across selectivities s in {1%, 3.55%, 10%, 25%, 50%}, OR fan-out k in {3, 6, 12}, and
   correlated 24-review CLEF-24 workload (real 150-concept postings union inside timer,
   per-method isolated passes with balanced forward/reverse repeats, programmatic L2/L3 audit,
   exact deterministic (-score, doc_id) top-k tie-breaking, and single-threaded BLAS/OpenMP).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import platform
import re
import statistics
import tarfile
import tempfile
import time
from pathlib import Path

import faiss
import numpy as np
from scipy.stats import spearmanr
from sklearn.linear_model import LogisticRegression


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def rbo_at_k_norm(list_a: list[int], list_b: list[int], p: float = 0.85, k: int = 10) -> float:
    """Normalized finite-depth RBO@k in [0, 1] (equals 1.0 on identical prefixes)."""
    if not list_a and not list_b:
        return 1.0
    depth = min(k, max(len(list_a), len(list_b)))
    if depth == 0:
        return 1.0
    seen_a, seen_b = set(), set()
    acc = 0.0
    for d in range(1, depth + 1):
        if d <= len(list_a):
            seen_a.add(list_a[d - 1])
        if d <= len(list_b):
            seen_b.add(list_b[d - 1])
        acc += (p ** (d - 1)) * (len(seen_a & seen_b) / d)
    denom = 1.0 - (p ** depth)
    return float(((1.0 - p) * acc) / denom) if denom > 0 else 1.0


def ndcg_at_k(gains: list[float], ideal_gains: list[float], k: int = 10) -> float:
    idcg = sum(g / math.log2(i + 2) for i, g in enumerate(sorted(ideal_gains, reverse=True)[:k]))
    if idcg <= 0:
        return 0.0
    dcg = sum(g / math.log2(i + 2) for i, g in enumerate(gains[:k]))
    return float(dcg / idcg)


def wilson_ci(k: int, n: int, z: float = 1.959963984540054) -> tuple[float, float]:
    if n == 0:
        return (0.0, 0.0)
    phat = k / n
    denom = 1.0 + z * z / n
    center = (phat + z * z / (2.0 * n)) / denom
    half = (z / denom) * math.sqrt((phat * (1.0 - phat) + z * z / (4.0 * n)) / n)
    return (max(0.0, center - half), min(1.0, center + half))


def load_clef_from_bundle(bundle_path: Path) -> tuple[list[dict], dict]:
    with tarfile.open(bundle_path, "r:gz") as tf:
        abs_data = json.load(tf.extractfile("clef2017_shared_abstracts.json"))
        voc_data = json.load(tf.extractfile("clef2017_audited_vocab_v3.json"))
    return abs_data["documents"], voc_data


def build_unguarded_pattern(topic_id: str, concept: dict) -> str:
    """Mechanically remove the 7 manual negative-context acronym guards to measure pre-audit FP impact."""
    name = concept["name"]
    rx = concept["regex"]
    unguarded_overrides = {
        ("CD008803", "confocal scanning laser ophthalmoscopy HRT"): r"\b(?:heidelberg\s+retina\w*\s+tomograph\w*|confocal\s+scan\w*\s+laser\s+ophthalm\w*|hrt)\b",
        ("CD008803", "optical coherence tomography OCT"): r"\b(?:optical\s+coherence\s+tomograph\w*|oct)\b",
        ("CD010276", "optical coherence tomography"): r"\b(?:optical\s+coherence\s+tomograph\w*|oct)\b",
        ("CD009372", "magnetic resonance angiography MRA"): r"\b(?:magnetic\s+resonance\s+angiogra\w*|mr\s+angiogra\w*|mra)\b",
        ("CD008691", "magnetic resonance imaging MRA"): r"\b(?:magnetic\s+resonance|mri|mra)\b",
        ("CD009372", "computed tomography angiography CTA"): r"\b(?:computed\s+tomograph\w*\s+angiogra\w*|ct\s+angiogra\w*|cta)\b",
        ("CD008054", "cervical intraepithelial neoplasia CIN"): r"\b(?:cervical\s+intraepithelial\s+neoplasia|cin\s*[123]?|cin[123])\b",
        ("CD009135", "direct agglutination test DAT"): r"\b(?:direct\s+agglutination\s+test|dat)\b",
        ("CD011984", "chorionic villus sampling CVS"): r"\b(?:chorion\w*\s+vill\w*\s+sampling|cvs)\b",
    }
    return unguarded_overrides.get((topic_id, name), rx)


def build_raw_label_pattern(concept_name: str) -> str:
    """Zero-audit mechanical matcher built solely from the raw concept label string (zero hand regex)."""
    tokens = concept_name.strip().split()
    terms = []
    # If trailing token is an uppercase acronym (2-6 chars), match either full base phrase or raw acronym.
    if len(tokens) >= 2 and re.fullmatch(r"[A-Z0-9\-]{2,6}", tokens[-1]):
        acr = tokens[-1]
        base = " ".join(tokens[:-1])
        terms.append(re.escape(base))
        terms.append(re.escape(acr))
    else:
        terms.append(re.escape(concept_name.strip()))
    return r"\b(?:" + "|".join(terms) + r")\b"


def analyze_uncovered_qrels(docs: list[dict], voc: dict) -> dict:
    doc_by_pmid = {str(d["pmid"]): d for d in docs}
    umbrella_re = re.compile(
        r"\b(?:rotator\s+cuff|shoulder|aspergill\w*|impingement|dehydrat\w*|physical\s+exam\w*|"
        r"clinical\s+(?:test|exam|sign|assess)\w*|magnetic\s+resonance|mri|ultraso\w*|sonograph\w*|"
        r"echograph\w*|tomograph\w*|angiograph\w*|biomarker\w*|screening|diagnos\w*\s+(?:test|accuracy|imaging)|"
        r"radiograph\w*|endoscop\w*|biops\w*|assay|serolog\w*|scintigraph\w*|spect|pet|ct\s+scan|"
        r"arthrograph\w*|arthroscop\w*|radiculopath\w*|lumbar|pyelonephrit\w*|alzheimer|dementia|"
        r"glaucoma|endometrios\w*|cervical|leishman\w*|prenatal|aneuploid\w*)\b",
        re.IGNORECASE,
    )

    per_review = []
    uncovered_total = 0
    covered_total = 0
    cat_umbrella_en = 0
    cat_short_or_non_en = 0
    cat_fulltext_residual = 0

    for t in voc["topics"]:
        tid = t["topic_id"]
        pats = [re.compile(c["regex"], re.IGNORECASE) for c in t["concepts"]]
        qpos = [str(p) for p in t["qrel_pos_pmids_in_pool"]]
        hit = 0
        miss = 0
        for pmid in qpos:
            d = doc_by_pmid[pmid]
            title = d["title"] or ""
            abstract = d["abstract"] or ""
            txt = f"{title}\n{abstract}"
            if any(p.search(txt) for p in pats):
                hit += 1
            else:
                miss += 1
                is_bracketed_non_en = title.strip().startswith("[") and title.strip().endswith("].")
                is_short = len(abstract.strip()) < 350
                if is_bracketed_non_en or is_short:
                    cat_short_or_non_en += 1
                elif umbrella_re.search(txt):
                    cat_umbrella_en += 1
                else:
                    cat_fulltext_residual += 1
        covered_total += hit
        uncovered_total += miss
        rate = hit / len(qpos) if qpos else 0.0
        per_review.append({
            "topic_id": tid,
            "domain": t["domain"],
            "k_concepts": int(t["k_concepts"]),
            "pool_legal_count": int(t["pool_legal_count"]),
            "qrel_pos_in_pool": len(qpos),
            "covered": hit,
            "uncovered": miss,
            "coverage_rate": round(rate, 4),
        })

    rates = [r["coverage_rate"] for r in per_review]
    ks = [r["k_concepts"] for r in per_review]
    psizes = [r["pool_legal_count"] for r in per_review]
    q1, med, q3 = statistics.quantiles(rates, n=4)
    sp_k = spearmanr(rates, ks)
    sp_p = spearmanr(rates, psizes)
    sub60 = [r for r in per_review if r["coverage_rate"] < 0.60]
    sub60_uncov = sum(r["uncovered"] for r in sub60)

    return {
        "covered_total": covered_total,
        "uncovered_total": uncovered_total,
        "total_in_pool": covered_total + uncovered_total,
        "aggregate_rate": round(covered_total / (covered_total + uncovered_total), 4),
        "per_review_stats": {
            "min": round(min(rates), 4),
            "q1": round(q1, 4),
            "median": round(med, 4),
            "q3": round(q3, 4),
            "max": round(max(rates), 4),
            "count_ge_90pct": sum(r >= 0.90 for r in rates),
            "count_ge_80pct": sum(r >= 0.80 for r in rates),
            "count_lt_60pct": len(sub60),
            "spearman_vs_k": {"rho": round(float(sp_k.statistic), 4), "p": round(float(sp_k.pvalue), 4)},
            "spearman_vs_legal_size": {"rho": round(float(sp_p.statistic), 4), "p": round(float(sp_p.pvalue), 4)},
        },
        "sub60_concentration": {
            "reviews": [r["topic_id"] for r in sub60],
            "uncovered_count": sub60_uncov,
            "share_of_all_uncovered": round(sub60_uncov / uncovered_total, 4),
        },
        "uncovered_taxonomy_243": {
            "umbrella_parent_term_in_abstract": cat_umbrella_en,
            "umbrella_pct": round(cat_umbrella_en / uncovered_total, 4),
            "short_or_translated_non_english": cat_short_or_non_en,
            "short_non_en_pct": round(cat_short_or_non_en / uncovered_total, 4),
            "fulltext_only_or_residual": cat_fulltext_residual,
            "fulltext_residual_pct": round(cat_fulltext_residual / uncovered_total, 4),
        },
        "per_review": sorted(per_review, key=lambda x: x["coverage_rate"]),
    }


def normalize_sha256_hex(digest: str) -> str:
    """Normalize 'sha256:<hex>' or bare '<hex>' into lowercase 64-char hex."""
    h = digest.strip().lower()
    if h.startswith("sha256:"):
        h = h[len("sha256:") :]
    if len(h) < 16 or any(c not in "0123456789abcdef" for c in h):
        raise ValueError(f"Invalid SHA-256 digest: {digest!r}")
    return h


def load_cached_v3_embeddings(
    docs: list[dict],
    cache_dir: Path | None = None,
    expected_corpus_sha256: str | None = None,
    expected_q_keys: set[str] | None = None,
) -> dict[str, tuple[np.ndarray, dict[str, np.ndarray]]]:
    cache_root = cache_dir if cache_dir is not None else (Path(tempfile.gettempdir()) / "my_researcher_paper1_emb_cache")
    result = {}
    mapping = {
        "primary_bge_large": ("BAAI__bge-large-en-v1.5", "BAAI/bge-large-en-v1.5"),
        "control_bge_base": ("BAAI__bge-base-en-v1.5", "BAAI/bge-base-en-v1.5"),
        "control_gte_base": ("thenlper__gte-base", "thenlper/gte-base"),
    }
    corpus_hex = normalize_sha256_hex(expected_corpus_sha256) if expected_corpus_sha256 else None
    sha_prefix16 = corpus_hex[:16] if corpus_hex else None
    doc_pmids = [str(d["pmid"]) for d in docs]

    for enc_key, (prefix, model_name) in mapping.items():
        if sha_prefix16:
            matches = sorted(cache_root.glob(f"{prefix}_{sha_prefix16}_*.npz"))
            if not matches:
                any_existing = sorted(cache_root.glob(f"{prefix}_*.npz"))
                if any_existing:
                    raise RuntimeError(
                        f"Stale/mismatched cache for {enc_key} in {cache_root}: expected corpus hash "
                        f"prefix '{sha_prefix16}', found {[p.name for p in any_existing]}"
                    )
                continue
        else:
            matches = sorted(cache_root.glob(f"{prefix}_*.npz"))
            if not matches:
                continue
        if len(matches) > 1:
            raise RuntimeError(f"Multiple matching cache files for {enc_key} in {cache_root}: {[p.name for p in matches]}")
        chosen = matches[0]
        loaded = np.load(chosen, allow_pickle=False)
        doc_emb = loaded["doc_emb"].astype(np.float32)
        q_keys = [str(k) for k in loaded["q_keys"].tolist()]
        q_mat = loaded["q_mat"].astype(np.float32)
        if doc_emb.shape[0] != len(docs):
            raise RuntimeError(f"Cached doc_emb mismatch for {enc_key}: {doc_emb.shape[0]} != {len(docs)}")
        if "corpus_sha256" in loaded.files and corpus_hex:
            emb_hex = normalize_sha256_hex(str(loaded["corpus_sha256"].item()))
            if emb_hex != corpus_hex:
                raise RuntimeError(f"Embedded corpus_sha256 mismatch for {enc_key} in {chosen}: {emb_hex} != {corpus_hex}")
        if "model_name" in loaded.files and str(loaded["model_name"].item()) != model_name:
            raise RuntimeError(f"Embedded model_name mismatch for {enc_key} in {chosen}: {loaded['model_name'].item()} != {model_name}")
        if "pmids" in loaded.files:
            cached_pmids = [str(x) for x in loaded["pmids"].tolist()]
            if cached_pmids != doc_pmids:
                raise RuntimeError(f"Cached PMID ordering mismatch for {enc_key} in {chosen}")
        if expected_q_keys is not None and not expected_q_keys.issubset(set(q_keys)):
            missing = sorted(expected_q_keys - set(q_keys))
            raise RuntimeError(f"Cached query keys missing for {enc_key} in {chosen}: {missing[:5]}")
        q_map = {k: q_mat[i] for i, k in enumerate(q_keys)}
        result[enc_key] = (doc_emb, q_map)
    return result


def evaluate_discrete_extractors_and_coverage_strata(
    docs: list[dict], voc: dict, v3_json: dict, cache_dir: Path | None = None
) -> dict:
    """Evaluate Auto-Unguarded (pre-audit guard ablation), Auto-RawLabel, and coverage-stratified nDCG."""
    emb_cache = load_cached_v3_embeddings(
        docs, cache_dir=cache_dir, expected_corpus_sha256=v3_json.get("corpus_sha256")
    )
    texts = [f"{d['title']}\n{d['abstract']}" for d in docs]
    pmids = [int(d["pmid"]) for d in docs]
    pmid_to_idx = {str(d["pmid"]): i for i, d in enumerate(docs)}
    n_docs = len(docs)

    # Precompute audited P* and two automatic discrete extractor controls + measure extraction timing
    topic_masks = {}
    ext_stats = {
        "auto_unguarded": {"tp": 0, "fp": 0, "fn": 0, "tn": 0, "time_s": 0.0},
        "auto_raw_label": {"tp": 0, "fp": 0, "fn": 0, "tn": 0, "time_s": 0.0},
        "audited_oracle": {"time_s": 0.0},
    }

    for t in voc["topics"]:
        tid = t["topic_id"]
        oracle_pats = [re.compile(c["regex"], re.IGNORECASE) for c in t["concepts"]]
        unguarded_pats = [re.compile(build_unguarded_pattern(tid, c), re.IGNORECASE) for c in t["concepts"]]
        raw_pats = [re.compile(build_raw_label_pattern(c["name"]), re.IGNORECASE) for c in t["concepts"]]

        t0 = time.perf_counter()
        p_star = np.array([any(p.search(txt) for p in oracle_pats) for txt in texts], dtype=bool)
        ext_stats["audited_oracle"]["time_s"] += time.perf_counter() - t0

        t0 = time.perf_counter()
        p_ung = np.array([any(p.search(txt) for p in unguarded_pats) for txt in texts], dtype=bool)
        ext_stats["auto_unguarded"]["time_s"] += time.perf_counter() - t0

        t0 = time.perf_counter()
        p_raw = np.array([any(p.search(txt) for p in raw_pats) for txt in texts], dtype=bool)
        ext_stats["auto_raw_label"]["time_s"] += time.perf_counter() - t0

        for key, pred in (("auto_unguarded", p_ung), ("auto_raw_label", p_raw)):
            ext_stats[key]["tp"] += int(np.sum(pred & p_star))
            ext_stats[key]["fp"] += int(np.sum(pred & ~p_star))
            ext_stats[key]["fn"] += int(np.sum(~pred & p_star))
            ext_stats[key]["tn"] += int(np.sum(~pred & ~p_star))

        qpos_idx = {pmid_to_idx[str(p)] for p in t["qrel_pos_pmids_in_pool"] if str(p) in pmid_to_idx}
        cov_rate = sum(1 for i in qpos_idx if p_star[i]) / len(qpos_idx) if qpos_idx else 0.0
        topic_masks[tid] = {
            "p_star": p_star,
            "auto_unguarded": p_ung,
            "auto_raw_label": p_raw,
            "qpos_idx": qpos_idx,
            "cov_rate": cov_rate,
        }

    for key in ("auto_unguarded", "auto_raw_label"):
        s = ext_stats[key]
        tp, fp, fn, tn = s["tp"], s["fp"], s["fn"], s["tn"]
        s["precision"] = round(tp / (tp + fp), 4) if (tp + fp) else 0.0
        s["recall"] = round(tp / (tp + fn), 4) if (tp + fn) else 0.0
        s["fpr"] = round(fp / (fp + tn), 5) if (fp + tn) else 0.0
        s["fnr"] = round(fn / (tp + fn), 4) if (tp + fn) else 0.0
        s["latency_ms_per_doc_all24"] = round((s["time_s"] * 1000.0) / n_docs, 4)
        s["time_s"] = round(s["time_s"], 4)
    ext_stats["audited_oracle"]["latency_ms_per_doc_all24"] = round(
        (ext_stats["audited_oracle"]["time_s"] * 1000.0) / n_docs, 4
    )
    ext_stats["audited_oracle"]["time_s"] = round(ext_stats["audited_oracle"]["time_s"], 4)

    # Evaluate ranking metrics for Auto-Unguarded, Auto-RawLabel, C0, and C5* across cached encoders
    enc_results = {}
    for enc_key, (doc_emb, q_map) in emb_cache.items():
        # Match topic query key convention in run_paper1_v3.py
        sample_title_keys = [k for k in q_map.keys() if "title" in k or k.startswith("CD")]
        methods_out = {}
        for mode in ("C0_unfiltered", "auto_unguarded", "auto_raw_label", "C5_oracle"):
            exact10 = 0
            exact_fl = 0
            l1_rets, l1_survs, l2s, rbos, h_cndcgs, h_ndcgs = [], [], [], [], [], []
            high_cndcg, high_ndcg, low_cndcg, low_ndcg = [], [], [], []

            for t in voc["topics"]:
                tid = t["topic_id"]
                tm = topic_masks[tid]
                p_star = tm["p_star"]
                qpos_idx = tm["qpos_idx"]
                # Find topic title query vector in q_map
                q_vec = None
                for cand in (f"{tid}::title", f"title::{tid}", tid):
                    if cand in q_map:
                        q_vec = q_map[cand]
                        break
                if q_vec is None:
                    # Fallback: search prefix match
                    for k in q_map:
                        if tid in k and "title" in k:
                            q_vec = q_map[k]
                            break
                if q_vec is None:
                    raise KeyError(f"Could not find title query key for {tid}; sample keys: {sample_title_keys[:5]}")

                c_scores = doc_emb @ q_vec
                # Deterministic tie-breaker: (-score, int(pmid))
                order_all = sorted(range(n_docs), key=lambda i: (-float(c_scores[i]), pmids[i]))
                oracle_order = [i for i in order_all if p_star[i]]
                target_top10 = oracle_order[:10]
                target_set10 = set(target_top10)

                if mode == "C0_unfiltered":
                    ranked = order_all
                elif mode == "C5_oracle":
                    ranked = oracle_order
                else:
                    mask = tm[mode]
                    ranked = [i for i in order_all if mask[i]]

                top10 = ranked[:10]
                l1_ret = sum(1 for i in top10 if i in target_set10) / 10.0
                if mode in ("C0_unfiltered", "C5_oracle"):
                    l1_surv = 1.0
                else:
                    mask = tm[mode]
                    l1_surv = sum(1 for i in target_top10 if mask[i]) / 10.0
                l2 = sum(1 for i in top10 if not p_star[i]) / 10.0
                is_ex10 = (top10 == target_top10)
                is_ex_fl = (ranked == oracle_order)
                if is_ex10:
                    exact10 += 1
                if is_ex_fl:
                    exact_fl += 1
                rbo = rbo_at_k_norm(top10, target_top10, p=0.85, k=10)

                # Human conditional and unconditional nDCG@10
                uncond_gains = [1.0 if i in qpos_idx else 0.0 for i in top10]
                uncond_ideal = [1.0] * len(qpos_idx)
                cond_gains = [1.0 if (i in qpos_idx and p_star[i]) else 0.0 for i in top10]
                cond_ideal = [1.0] * sum(1 for i in qpos_idx if p_star[i])
                h_ndcg = ndcg_at_k(uncond_gains, uncond_ideal, k=10)
                h_cndcg = ndcg_at_k(cond_gains, cond_ideal, k=10)

                l1_rets.append(l1_ret)
                l1_survs.append(l1_surv)
                l2s.append(l2)
                rbos.append(rbo)
                h_ndcgs.append(h_ndcg)
                h_cndcgs.append(h_cndcg)
                if tm["cov_rate"] >= 0.80:
                    high_cndcg.append(h_cndcg)
                    high_ndcg.append(h_ndcg)
                else:
                    low_cndcg.append(h_cndcg)
                    low_ndcg.append(h_ndcg)

            ci_lo, ci_hi = wilson_ci(exact10, len(voc["topics"]))
            methods_out[mode] = {
                "l1_ret_pct": round(100.0 * float(np.mean(l1_rets)), 2),
                "l1_surv_pct": round(100.0 * float(np.mean(l1_survs)), 2),
                "l2_illegal_pct": round(100.0 * float(np.mean(l2s)), 2),
                "l3_inv_pct": 0.0,  # Pure discrete gating preserves base order identically!
                "rbo10_norm": round(float(np.mean(rbos)), 4),
                "exact_top10_n": exact10,
                "exact_top10_pct": round(100.0 * exact10 / len(voc["topics"]), 2),
                "exact_top10_wilson_95": [round(100.0 * ci_lo, 2), round(100.0 * ci_hi, 2)],
                "exact_fulllist_n": exact_fl,
                "human_cond_ndcg10": round(float(np.mean(h_cndcgs)), 4),
                "human_uncond_ndcg10": round(float(np.mean(h_ndcgs)), 4),
                "stratified_high_cov_ge80_n17": {
                    "human_cond_ndcg10": round(float(np.mean(high_cndcg)), 4),
                    "human_uncond_ndcg10": round(float(np.mean(high_ndcg)), 4),
                },
                "stratified_low_cov_lt80_n7": {
                    "human_cond_ndcg10": round(float(np.mean(low_cndcg)), 4),
                    "human_uncond_ndcg10": round(float(np.mean(low_ndcg)), 4),
                },
            }
        enc_results[enc_key] = methods_out

    return {
        "extractor_quality_and_speed": ext_stats,
        "encoder_evaluations": enc_results,
    }


def exact_topk_ids(scores: np.ndarray, doc_ids: np.ndarray, top_k: int) -> list[int]:
    """Exact deterministic top-k under (-score, doc_id), resolving boundary ties via lexsort."""
    n = len(scores)
    if n == 0:
        return []
    if n <= top_k:
        order = np.lexsort((doc_ids, -scores))
        return doc_ids[order].tolist()
    part_idx = np.argpartition(scores, -top_k)[-top_k:]
    thresh = scores[part_idx].min()
    cand_mask = scores >= thresh
    if int(np.count_nonzero(cand_mask)) == top_k:
        order = np.lexsort((doc_ids[part_idx], -scores[part_idx]))
        return doc_ids[part_idx[order]].tolist()
    cand_idx = np.flatnonzero(cand_mask)
    order = np.lexsort((doc_ids[cand_idx], -scores[cand_idx]))[:top_k]
    return doc_ids[cand_idx[order]].tolist()


def l3_micro_inversions(top_ids: list[int], base_scores: np.ndarray, legal_mask: np.ndarray) -> tuple[int, int]:
    """Count legal-side pairwise order inversions in top_ids under (-base_scores[i], i)."""
    leg_in_top = [i for i in top_ids if legal_mask[i]]
    inv, tot = 0, 0
    for a_idx in range(len(leg_in_top)):
        ia = leg_in_top[a_idx]
        for b_idx in range(a_idx + 1, len(leg_in_top)):
            ib = leg_in_top[b_idx]
            tot += 1
            if (float(base_scores[ib]) > float(base_scores[ia])) or (
                float(base_scores[ib]) == float(base_scores[ia]) and ib < ia
            ):
                inv += 1
    return inv, tot


def run_faiss_filtered_ann_benchmark(
    real_doc_emb: np.ndarray,
    bge_q_map: dict[str, np.ndarray],
    docs: list[dict],
    voc: dict,
    n_docs: int = 100_000,
    n_queries: int = 100,
    top_k: int = 10,
    seed: int = 20261209,
    n_repeats: int = 2,
) -> dict:
    """N=100,000 (1024d) selectivity, efSearch, hybrid-selector, and real-CLEF correlated benchmark
    on semi-synthetic jitter-expanded BGE-large-en-v1.5 PubMed manifold.
    Design controls:
      - Per-method isolated passes over all queries with balanced forward/reverse repeat order
        (eliminates intra-query L1/L2 cache warming across methods).
      - Real 150 CLEF concept postings indexed on the N=100k corpus and unioned inside Part C timers.
      - Calibrated Platt-sigmoid Full Additive primary baseline + 1-matvec folded linear reference.
      - Unified programmatic L2/L3 evaluator across ALL discrete and continuous methods.
      - Exact deterministic (-score, doc_id) top-k tie-breaking (exact_topk_ids).
      - Single-threaded query timing (FAISS OpenMP=1 + BLAS thread env vars logged).
    """
    rng = np.random.default_rng(seed)
    dim = int(real_doc_emb.shape[1])
    all_doc_ids = np.arange(n_docs, dtype=np.int32)
    real_title_q = np.stack([v for k, v in bge_q_map.items() if "title" in k], axis=0).astype(np.float32)

    # Expand real BGE-large PubMed abstract embeddings to N=100,000 while preserving intrinsic geometry.
    base_idx = rng.integers(0, real_doc_emb.shape[0], size=n_docs)
    noise = rng.standard_normal((n_docs, dim), dtype=np.float32)
    noise /= np.linalg.norm(noise, axis=1, keepdims=True)
    X = real_doc_emb[base_idx] + 0.18 * noise
    X /= np.linalg.norm(X, axis=1, keepdims=True)
    X = np.ascontiguousarray(X, dtype=np.float32)

    q_idx = rng.integers(0, real_title_q.shape[0], size=n_queries)
    q_noise = rng.standard_normal((n_queries, dim), dtype=np.float32)
    q_noise /= np.linalg.norm(q_noise, axis=1, keepdims=True)
    Q = real_title_q[q_idx] + 0.08 * q_noise
    Q /= np.linalg.norm(Q, axis=1, keepdims=True)
    Q = np.ascontiguousarray(Q, dtype=np.float32)

    Q_qual = real_title_q[rng.integers(0, real_title_q.shape[0], size=n_queries)].copy()
    Q_qual = np.ascontiguousarray(Q_qual, dtype=np.float32)

    # Build HNSW index (multi-threaded offline build, single-threaded query timing)
    n_threads_build = faiss.omp_get_max_threads()
    faiss.omp_set_num_threads(n_threads_build)
    t0 = time.perf_counter()
    hnsw = faiss.IndexHNSWFlat(dim, 32, faiss.METRIC_INNER_PRODUCT)
    hnsw.hnsw.efConstruction = 100
    hnsw.add(X)
    hnsw_build_s = time.perf_counter() - t0

    # Exact binary MiB memory measurements (using faiss.serialize_index for exact HNSW size)
    raw_vec_mib = X.nbytes / (1024.0 * 1024.0)
    hnsw_serialized = faiss.serialize_index(hnsw)
    hnsw_total_mib = hnsw_serialized.nbytes / (1024.0 * 1024.0)
    hnsw_graph_overhead_mib = hnsw_total_mib - raw_vec_mib
    hnsw_serialized_sha256 = hashlib.sha256(hnsw_serialized.tobytes()).hexdigest()

    # Pre-index REAL 150 CLEF concept postings on the N=100,000 corpus (actually queried in Part C!)
    texts = [f"{d['title']}\n{d['abstract']}" for d in docs]
    base_concept_masks: list[list[np.ndarray]] = []
    base_masks: list[np.ndarray] = []
    for t in voc["topics"]:
        c_masks = []
        m_union = np.zeros(len(docs), dtype=bool)
        for c in t["concepts"]:
            pat = re.compile(c["regex"], re.IGNORECASE)
            cm = np.array([bool(pat.search(txt)) for txt in texts], dtype=bool)
            c_masks.append(cm)
            m_union |= cm
        base_concept_masks.append(c_masks)
        base_masks.append(m_union)

    t0 = time.perf_counter()
    clef_concept_postings_100k: list[list[np.ndarray]] = []
    total_postings_bytes = 0
    total_concepts = 0
    for c_masks in base_concept_masks:
        rev_postings = []
        for cm in c_masks:
            arr = np.flatnonzero(cm[base_idx]).astype(np.int32)
            rev_postings.append(arr)
            total_postings_bytes += arr.nbytes
            total_concepts += 1
        clef_concept_postings_100k.append(rev_postings)
    postings_build_ms = (time.perf_counter() - t0) * 1000.0
    postings_mem_mib = total_postings_bytes / (1024.0 * 1024.0)

    # Single-threaded per-query latency measurement for clean apples-to-apples comparison
    faiss.omp_set_num_threads(1)

    def union_postings(lists: list[np.ndarray]) -> np.ndarray:
        non_empty = [lst for lst in lists if len(lst) > 0]
        if not non_empty:
            return np.empty(0, dtype=np.int32)
        if len(non_empty) == 1:
            return non_empty[0]
        return np.unique(np.concatenate(non_empty))

    def pack_bitmap(legal_ids: np.ndarray, total_n: int) -> np.ndarray:
        mask = np.zeros(total_n, dtype=np.uint8)
        mask[legal_ids] = 1
        return np.packbits(mask, bitorder="little")

    def pcts(arr: list[float]) -> dict:
        return {
            "p50_ms": round(float(np.percentile(arr, 50)), 3),
            "p95_ms": round(float(np.percentile(arr, 95)), 3),
        }

    def audit_outputs(
        outputs_per_q: list[list[int]],
        gt_per_q: list[list[int]],
        legal_masks_per_q: list[np.ndarray],
        base_scores_per_q: list[np.ndarray],
        measure_empty: bool = False,
    ) -> dict:
        recs, exs, l2s, emps = [], [], [], []
        inv_tot, pairs_tot = 0, 0
        for got, gt, lmask, bscores in zip(outputs_per_q, gt_per_q, legal_masks_per_q, base_scores_per_q):
            recs.append(len(set(got) & set(gt)) / top_k)
            exs.append(1.0 if got == gt else 0.0)
            l2s.append(sum(1 for i in got if not lmask[i]) / top_k)
            if measure_empty:
                emps.append((top_k - len(got)) / top_k)
            inv, tot = l3_micro_inversions(got, bscores, lmask)
            inv_tot += inv
            pairs_tot += tot
        res = {
            "recall10": round(float(np.mean(recs)), 4),
            "exact_prefix_rate": round(float(np.mean(exs)), 4),
            "l2_pct": round(100.0 * float(np.mean(l2s)), 2),
            "l3_micro_inv_pct": round(100.0 * inv_tot / max(1, pairs_tot), 2),
            "inv_pairs_total": inv_tot,
            "legal_pairs_total": pairs_tot,
        }
        if measure_empty:
            res["empty_slot_pct"] = round(100.0 * float(np.mean(emps)), 2)
        return res

    # --- PART A: Controlled Uniform-Selectivity Sweep (Per-Method Isolated Passes + Balanced Repeats) ---
    # Representative Platt parameters for realistic calibrated C1 full-pool scan (median CLEF LOO scale)
    platt_a_unif, platt_b_unif = 2.5, -1.0
    selectivities = [0.01, 0.0355, 0.10, 0.25, 0.50]
    ef_grid = [64, 128, 256, 512]
    sel_results = []

    # Precompute base relevance scores for programmatic L3 audit (outside timers)
    base_scores_unif = [X @ Q[qi] for qi in range(n_queries)]

    for sel in selectivities:
        k_or = 6
        p_single = 1.0 - (1.0 - sel) ** (1.0 / k_or)
        per_clause_size = max(10, int(round(n_docs * p_single)))
        clause_lists_per_q = [
            [np.sort(rng.choice(n_docs, size=per_clause_size, replace=False)).astype(np.int32) for _ in range(k_or)]
            for _ in range(n_queries)
        ]

        # Precompute exact ground truth & legal masks outside timers for programmatic auditing
        gt_top10: list[list[int]] = []
        legal_masks_q: list[np.ndarray] = []
        actual_sels: list[float] = []
        for qi in range(n_queries):
            leg = union_postings(clause_lists_per_q[qi])
            lm = np.zeros(n_docs, dtype=bool)
            lm[leg] = True
            legal_masks_q.append(lm)
            actual_sels.append(len(leg) / n_docs)
            gt_top10.append(exact_topk_ids(base_scores_unif[qi][leg], leg, top_k))

        def run_pushdown_q(qi: int) -> list[int]:
            leg = union_postings(clause_lists_per_q[qi])
            scores_leg = X[leg] @ Q[qi]
            return exact_topk_ids(scores_leg, leg, top_k)

        def make_fhnsw_fn(ef: int):
            def _fn(qi: int) -> list[int]:
                leg = union_postings(clause_lists_per_q[qi])
                bm = pack_bitmap(leg, n_docs)
                sp = faiss.SearchParametersHNSW(efSearch=ef, sel=faiss.IDSelectorBitmap(bm))
                _, idx_f = hnsw.search(Q[qi : qi + 1], top_k, params=sp)
                return [int(x) for x in idx_f[0] if x >= 0]
            return _fn

        def run_post_q(qi: int) -> list[int]:
            hnsw.hnsw.efSearch = 128
            leg = union_postings(clause_lists_per_q[qi])
            mask = np.zeros(n_docs, dtype=bool)
            mask[leg] = True
            _, idx_p = hnsw.search(Q[qi : qi + 1], top_k * 10)
            return [int(x) for x in idx_p[0] if x >= 0 and mask[x]][:top_k]

        def make_hybrid_fn(s_thresh: float):
            cutoff = int(s_thresh * n_docs)
            def _fn(qi: int) -> list[int]:
                leg = union_postings(clause_lists_per_q[qi])
                if len(leg) < cutoff:
                    sc = X[leg] @ Q[qi]
                    return exact_topk_ids(sc, leg, top_k)
                bm = pack_bitmap(leg, n_docs)
                sp = faiss.SearchParametersHNSW(efSearch=128, sel=faiss.IDSelectorBitmap(bm))
                _, idx_h = hnsw.search(Q[qi : qi + 1], top_k, params=sp)
                return [int(x) for x in idx_h[0] if x >= 0]
            return _fn

        def run_full_calibrated_q(qi: int) -> list[int]:
            s_rel = X @ Q[qi]
            z_q = X @ Q_qual[qi]
            p_hat = 1.0 / (1.0 + np.exp(-np.clip(platt_a_unif * z_q + platt_b_unif, -30.0, 30.0)))
            fused = s_rel + 0.20 * p_hat
            return exact_topk_ids(fused, all_doc_ids, top_k)

        def run_full_linear_1matvec_q(qi: int) -> list[int]:
            q_comb = Q[qi] + 0.20 * Q_qual[qi]
            fused = X @ q_comb
            return exact_topk_ids(fused, all_doc_ids, top_k)

        method_specs = [
            ("pushdown", run_pushdown_q),
            ("ef64", make_fhnsw_fn(64)),
            ("ef128", make_fhnsw_fn(128)),
            ("ef256", make_fhnsw_fn(256)),
            ("ef512", make_fhnsw_fn(512)),
            ("post10x", run_post_q),
            ("hybrid_a", make_hybrid_fn(0.08)),
            ("hybrid_b", make_hybrid_fn(0.20)),
            ("full_calibrated", run_full_calibrated_q),
            ("full_linear_1mv", run_full_linear_1matvec_q),
        ]

        timings: dict[str, list[float]] = {name: [] for name, _ in method_specs}
        outputs: dict[str, list[list[int]]] = {}

        # Balanced forward/reverse method order across repeats; each method runs its own full pass
        # over all n_queries (preceded by dedicated 3-query warmup) to eliminate intra-query cache bias.
        for rep in range(n_repeats):
            order_specs = method_specs if (rep % 2 == 0) else list(reversed(method_specs))
            for name, fn in order_specs:
                for qi in range(3):
                    _ = fn(qi)
                rep_outs = []
                for qi in range(n_queries):
                    t0 = time.perf_counter()
                    got = fn(qi)
                    timings[name].append((time.perf_counter() - t0) * 1000.0)
                    if rep == 0:
                        rep_outs.append(got)
                if rep == 0:
                    outputs[name] = rep_outs

        full_p = pcts(timings["full_calibrated"])
        full_lin_p = pcts(timings["full_linear_1mv"])
        push_p = pcts(timings["pushdown"])
        hyb_a_p = pcts(timings["hybrid_a"])
        hyb_b_p = pcts(timings["hybrid_b"])

        ef_summary = {}
        for ef in ef_grid:
            key = f"ef{ef}"
            ep = pcts(timings[key])
            ef_summary[key] = {
                **ep,
                "speedup_p50_vs_full_calibrated": round(full_p["p50_ms"] / ep["p50_ms"], 2),
                "speedup_p95_vs_full_calibrated": round(full_p["p95_ms"] / ep["p95_ms"], 2),
                "speedup_p50_vs_linear_1mv": round(full_lin_p["p50_ms"] / ep["p50_ms"], 2),
                **audit_outputs(outputs[key], gt_top10, legal_masks_q, base_scores_unif),
            }

        sel_results.append({
            "target_selectivity": sel,
            "actual_selectivity_mean": round(float(np.mean(actual_sels)), 4),
            "exact_postings_pushdown": {
                **push_p,
                "speedup_p50_vs_full_calibrated": round(full_p["p50_ms"] / push_p["p50_ms"], 2),
                "speedup_p95_vs_full_calibrated": round(full_p["p95_ms"] / push_p["p95_ms"], 2),
                "speedup_p50_vs_linear_1mv": round(full_lin_p["p50_ms"] / push_p["p50_ms"], 2),
                **audit_outputs(outputs["pushdown"], gt_top10, legal_masks_q, base_scores_unif),
            },
            "filtered_hnsw_ef_sweep": ef_summary,
            "filtered_hnsw_ef128": ef_summary["ef128"],
            "post_filtered_hnsw_10x": {
                **pcts(timings["post10x"]),
                **audit_outputs(outputs["post10x"], gt_top10, legal_masks_q, base_scores_unif, measure_empty=True),
            },
            "executed_hybrid_contract_a_s008_ef128": {
                **hyb_a_p,
                "speedup_p50_vs_full_calibrated": round(full_p["p50_ms"] / hyb_a_p["p50_ms"], 2),
                "speedup_p95_vs_full_calibrated": round(full_p["p95_ms"] / hyb_a_p["p95_ms"], 2),
                "speedup_p50_vs_linear_1mv": round(full_lin_p["p50_ms"] / hyb_a_p["p50_ms"], 2),
                **audit_outputs(outputs["hybrid_a"], gt_top10, legal_masks_q, base_scores_unif),
            },
            "executed_hybrid_contract_b_s020_ef128": {
                **hyb_b_p,
                "speedup_p50_vs_full_calibrated": round(full_p["p50_ms"] / hyb_b_p["p50_ms"], 2),
                "speedup_p95_vs_full_calibrated": round(full_p["p95_ms"] / hyb_b_p["p95_ms"], 2),
                "speedup_p50_vs_linear_1mv": round(full_lin_p["p50_ms"] / hyb_b_p["p50_ms"], 2),
                **audit_outputs(outputs["hybrid_b"], gt_top10, legal_masks_q, base_scores_unif),
            },
            "full_additive_calibrated_scan": full_p,
            "full_additive_linear_1matvec_ref": full_lin_p,
        })

    # --- PART B: OR-clause fan-out sensitivity at fixed clinical selectivity s=3.55% (k=3, 6, 12) ---
    fanout_latency = []
    for k_or in (3, 6, 12):
        p_single = 1.0 - (1.0 - 0.0355) ** (1.0 / k_or)
        per_clause = max(10, int(round(n_docs * p_single)))
        clauses_q = [
            [np.sort(rng.choice(n_docs, size=per_clause, replace=False)).astype(np.int32) for _ in range(k_or)]
            for _ in range(n_queries)
        ]
        for qi in range(3):
            leg = union_postings(clauses_q[qi])
            _ = exact_topk_ids(X[leg] @ Q[qi], leg, top_k)
        t_union_only, t_e2e = [], []
        for qi in range(n_queries):
            t0 = time.perf_counter()
            leg = union_postings(clauses_q[qi])
            t1 = time.perf_counter()
            scores_leg = X[leg] @ Q[qi]
            _ = exact_topk_ids(scores_leg, leg, top_k)
            t2 = time.perf_counter()
            t_union_only.append((t1 - t0) * 1000.0)
            t_e2e.append((t2 - t0) * 1000.0)
        fanout_latency.append({
            "k_clauses": k_or,
            "union_p50_ms": round(float(np.percentile(t_union_only, 50)), 3),
            "union_p95_ms": round(float(np.percentile(t_union_only, 95)), 3),
            "e2e_pushdown_p50_ms": round(float(np.percentile(t_e2e, 50)), 3),
            "e2e_pushdown_p95_ms": round(float(np.percentile(t_e2e, 95)), 3),
        })

    # --- PART C: Real-Predicate Correlated N=100,000 Benchmark (24 CLEF Reviews, REAL concept postings union INSIDE timer) ---
    base_sv_z = []
    title_vecs = []
    sv_vecs = []

    def lookup_q(tid: str, kind: str) -> np.ndarray:
        for cand in (f"{kind}:{tid}", f"{tid}::{kind}", f"{kind}::{tid}"):
            if cand in bge_q_map:
                return bge_q_map[cand].astype(np.float32)
        for k in bge_q_map:
            if tid in k and kind in k:
                return bge_q_map[k].astype(np.float32)
        raise KeyError(f"Missing {kind} vector for {tid}; keys sample: {list(bge_q_map.keys())[:6]}")

    for t in voc["topics"]:
        tid = t["topic_id"]
        q_t = lookup_q(tid, "title")
        q_sv = lookup_q(tid, "single")
        z_raw = real_doc_emb @ q_sv
        base_sv_z.append(z_raw)
        title_vecs.append(q_t)
        sv_vecs.append(q_sv)

    # Fit strict 24-fold LOO Platt parameters on the 3,134 base abstracts (zero leakage!)
    platt_params = []
    n_rev = len(voc["topics"])
    for r in range(n_rev):
        tr_z = np.concatenate([base_sv_z[j] for j in range(n_rev) if j != r])
        tr_y = np.concatenate([base_masks[j].astype(np.int32) for j in range(n_rev) if j != r])
        mu = float(np.mean(tr_z))
        sd = float(np.std(tr_z)) + 1e-12
        clf = LogisticRegression(C=1.0, max_iter=500)
        clf.fit(((tr_z - mu) / sd).reshape(-1, 1), tr_y)
        platt_params.append((mu, sd, float(clf.coef_[0, 0]), float(clf.intercept_[0])))

    # Precompute correlated ground truth & legal masks outside timers for programmatic auditing
    corr_base_scores = [X @ title_vecs[r] for r in range(n_rev)]
    corr_legal_masks = [base_masks[r][base_idx] for r in range(n_rev)]
    corr_sels = [float(np.mean(lm)) for lm in corr_legal_masks]
    corr_gt = [
        exact_topk_ids(corr_base_scores[r][np.flatnonzero(corr_legal_masks[r])],
                       np.flatnonzero(corr_legal_masks[r]).astype(np.int32), top_k)
        for r in range(n_rev)
    ]

    def corr_pushdown_r(r: int) -> list[int]:
        leg_ids = union_postings(clef_concept_postings_100k[r])
        sc_leg = X[leg_ids] @ title_vecs[r]
        return exact_topk_ids(sc_leg, leg_ids, top_k)

    def corr_fhnsw_r(r: int) -> list[int]:
        leg_ids = union_postings(clef_concept_postings_100k[r])
        bm = pack_bitmap(leg_ids, n_docs)
        sp = faiss.SearchParametersHNSW(efSearch=128, sel=faiss.IDSelectorBitmap(bm))
        _, idx_f = hnsw.search(title_vecs[r].reshape(1, -1), top_k, params=sp)
        return [int(x) for x in idx_f[0] if x >= 0]

    def corr_hybrid_a_r(r: int) -> list[int]:
        leg_ids = union_postings(clef_concept_postings_100k[r])
        if len(leg_ids) < int(0.08 * n_docs):
            sc_h = X[leg_ids] @ title_vecs[r]
            return exact_topk_ids(sc_h, leg_ids, top_k)
        bm_h = pack_bitmap(leg_ids, n_docs)
        sp_h = faiss.SearchParametersHNSW(efSearch=128, sel=faiss.IDSelectorBitmap(bm_h))
        _, idx_h = hnsw.search(title_vecs[r].reshape(1, -1), top_k, params=sp_h)
        return [int(x) for x in idx_h[0] if x >= 0]

    def corr_full_c1_r(r: int) -> list[int]:
        mu, sd, coef, inter = platt_params[r]
        c_all = X @ title_vecs[r]
        z_all = X @ sv_vecs[r]
        logits = coef * ((z_all - mu) / sd) + inter
        p_hat = 1.0 / (1.0 + np.exp(-np.clip(logits, -30.0, 30.0)))
        fused = c_all + 0.20 * p_hat
        return exact_topk_ids(fused, all_doc_ids, top_k)

    corr_specs = [
        ("pushdown", corr_pushdown_r),
        ("fhnsw128", corr_fhnsw_r),
        ("hybrid_a", corr_hybrid_a_r),
        ("full_c1", corr_full_c1_r),
    ]
    corr_timings: dict[str, list[float]] = {name: [] for name, _ in corr_specs}
    corr_outputs: dict[str, list[list[int]]] = {}
    for rep in range(n_repeats):
        order_specs = corr_specs if (rep % 2 == 0) else list(reversed(corr_specs))
        for name, fn in order_specs:
            for r in range(3):
                _ = fn(r)
            rep_outs = []
            for r in range(n_rev):
                t0 = time.perf_counter()
                got = fn(r)
                corr_timings[name].append((time.perf_counter() - t0) * 1000.0)
                if rep == 0:
                    rep_outs.append(got)
            if rep == 0:
                corr_outputs[name] = rep_outs

    corr_full_p = pcts(corr_timings["full_c1"])
    corr_push_p = pcts(corr_timings["pushdown"])
    corr_fhnsw_p = pcts(corr_timings["fhnsw128"])
    corr_hyb_p = pcts(corr_timings["hybrid_a"])

    corr_summary = {
        "n_reviews": n_rev,
        "timing_boundary": "includes real per-concept postings union + bitmap/selector + search + deterministic top-10",
        "selectivity_min_med_max": [
            round(float(min(corr_sels)), 4),
            round(float(np.median(corr_sels)), 4),
            round(float(max(corr_sels)), 4),
        ],
        "full_additive_calibrated_c1": {
            **corr_full_p,
            **audit_outputs(corr_outputs["full_c1"], corr_gt, corr_legal_masks, corr_base_scores),
        },
        "exact_postings_pushdown": {
            **corr_push_p,
            "speedup_p50_vs_full": round(corr_full_p["p50_ms"] / corr_push_p["p50_ms"], 2),
            "speedup_p95_vs_full": round(corr_full_p["p95_ms"] / corr_push_p["p95_ms"], 2),
            **audit_outputs(corr_outputs["pushdown"], corr_gt, corr_legal_masks, corr_base_scores),
        },
        "filtered_hnsw_ef128": {
            **corr_fhnsw_p,
            "speedup_p50_vs_full": round(corr_full_p["p50_ms"] / corr_fhnsw_p["p50_ms"], 2),
            "speedup_p95_vs_full": round(corr_full_p["p95_ms"] / corr_fhnsw_p["p95_ms"], 2),
            **audit_outputs(corr_outputs["fhnsw128"], corr_gt, corr_legal_masks, corr_base_scores),
        },
        "executed_hybrid_s008_ef128": {
            **corr_hyb_p,
            "speedup_p50_vs_full": round(corr_full_p["p50_ms"] / corr_hyb_p["p50_ms"], 2),
            "speedup_p95_vs_full": round(corr_full_p["p95_ms"] / corr_hyb_p["p95_ms"], 2),
            **audit_outputs(corr_outputs["hybrid_a"], corr_gt, corr_legal_masks, corr_base_scores),
        },
    }

    return {
        "config": {
            "manifold_source": "semi-synthetic expansion of 3,134 real BGE-large-en-v1.5 PubMed embeddings to N=100,000 (+0.18 unit-norm jitter)",
            "uniform_sweep_note": "Part A predicates are sampled uniformly independent of embedding geometry; primary continuous baseline applies nonlinear Platt sigmoid (plus folded 1-matvec linear reference).",
            "correlated_workload_note": "Part C inherits real audited CLEF masks on expanded copies and executes real 150-concept postings union inside the timer.",
            "isolation_protocol": f"per-method isolated passes over all queries with {n_repeats} balanced forward/reverse repeats and 3-query warmups per pass",
            "n_docs": n_docs,
            "dim": dim,
            "n_queries": n_queries,
            "n_repeats": n_repeats,
            "top_k": top_k,
            "seed": seed,
            "hnsw_M": 32,
            "hnsw_efConstruction": 100,
            "ef_search_grid": ef_grid,
            "warmup_queries": 3,
            "faiss_query_threads": 1,
            "faiss_build_threads": n_threads_build,
            "hnsw_build_determinism_note": "multi-threaded HNSW add() is non-deterministic across builds; exact serialized index hash is logged",
            "hnsw_serialized_sha256": hnsw_serialized_sha256,
            "blas_thread_env": {
                "VECLIB_MAXIMUM_THREADS": os.environ.get("VECLIB_MAXIMUM_THREADS"),
                "OMP_NUM_THREADS": os.environ.get("OMP_NUM_THREADS"),
                "OPENBLAS_NUM_THREADS": os.environ.get("OPENBLAS_NUM_THREADS"),
                "MKL_NUM_THREADS": os.environ.get("MKL_NUM_THREADS"),
            },
            "cpu_count": os.cpu_count(),
            "platform": platform.platform(),
            "python_version": platform.python_version(),
            "numpy_version": np.__version__,
            "faiss_version": faiss.__version__,
        },
        "index_overhead_mib": {
            "raw_vectors_mib": round(raw_vec_mib, 2),
            "hnsw_graph_overhead_mib": round(hnsw_graph_overhead_mib, 2),
            "hnsw_total_serialized_mib": round(hnsw_total_mib, 2),
            "hnsw_build_s": round(hnsw_build_s, 2),
            "postings_150_real_clef_concepts": total_concepts,
            "postings_150_concepts_mib": round(postings_mem_mib, 3),
            "postings_150_build_ms": round(postings_build_ms, 2),
        },
        "selectivity_sweep": sel_results,
        "or_fanout_at_3p55pct": fanout_latency,
        "correlated_clef_24reviews_100k": corr_summary,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--bundle", type=Path, required=True)
    parser.add_argument("--v3-json", type=Path, required=True)
    parser.add_argument("--out-json", type=Path, required=True)
    parser.add_argument("--cache-dir", type=Path, default=None, help="Optional directory containing cached v3 .npz embeddings")
    args = parser.parse_args()

    t_start = time.perf_counter()
    docs, voc = load_clef_from_bundle(args.bundle)
    v3_json = json.loads(args.v3_json.read_text(encoding="utf-8"))

    print("[1/3] Analyzing 243 uncovered CLEF qrel_pos entries (deterministic rule-based classifier)...")
    uncovered = analyze_uncovered_qrels(docs, voc)

    print("[2/3] Evaluating Auto-Unguarded (pre-audit guard ablation) & Auto-RawLabel discrete extractors + coverage strata...")
    auto_ext = evaluate_discrete_extractors_and_coverage_strata(docs, voc, v3_json, cache_dir=args.cache_dir)

    print("[3/3] Running N=100,000 (1024d) single-threaded isolated-pass FAISS benchmark & correlated CLEF-24 check...")
    emb_cache = load_cached_v3_embeddings(
        docs, cache_dir=args.cache_dir, expected_corpus_sha256=v3_json.get("corpus_sha256")
    )
    bge_doc_emb, bge_q_map = emb_cache["primary_bge_large"]
    faiss_bench = run_faiss_filtered_ann_benchmark(bge_doc_emb, bge_q_map, docs, voc)

    out = {
        "schema_version": "Paper1V4SupplementEvidence@v3",
        "bundle_sha256": sha256_file(args.bundle),
        "runtime_seconds": round(time.perf_counter() - t_start, 2),
        "uncovered_qrel_audit": uncovered,
        "realistic_auto_discrete_extractors": auto_ext,
        "faiss_filtered_ann_benchmark": faiss_bench,
    }
    args.out_json.parent.mkdir(parents=True, exist_ok=True)
    args.out_json.write_text(json.dumps(out, indent=2), encoding="utf-8")
    print(f"[DONE] Saved {args.out_json} in {out['runtime_seconds']}s (SHA-256: {sha256_file(args.out_json)})")


if __name__ == "__main__":
    main()
