#!/usr/bin/env python3
"""Paper 1 v4 Supplemental Checks:
1. Uncovered CLEF qrel_pos (243/1,184) distribution, taxonomy, and coverage-stratified
   unconditional vs conditional human nDCG@10 sensitivity.
2. Realistic zero-audit automatic discrete extractors (Auto-Unguarded & Auto-RawLabel)
   with real correlated FP/FN errors and measured extraction latency across BGE-L/BGE-B/GTE-B.
3. End-to-end N=100,000 (1024d) FAISS Filtered-HNSW vs Post-Filtered HNSW vs Exact Postings
   Pushdown vs Full Additive Fusion across selectivities s in {1%, 3.55%, 10%, 25%, 50%}
   and OR fan-out k in {3, 6, 12}, including index build time and memory footprint.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import statistics
import tarfile
import tempfile
import time
from pathlib import Path

import faiss
import numpy as np
from scipy.stats import spearmanr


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


def load_cached_v3_embeddings(docs: list[dict]) -> dict[str, tuple[np.ndarray, dict[str, np.ndarray]]]:
    cache_root = Path(tempfile.gettempdir()) / "my_researcher_paper1_emb_cache"
    result = {}
    mapping = {
        "primary_bge_large": "BAAI__bge-large-en-v1.5",
        "control_bge_base": "BAAI__bge-base-en-v1.5",
        "control_gte_base": "thenlper__gte-base",
    }
    for enc_key, prefix in mapping.items():
        matches = sorted(cache_root.glob(f"{prefix}_*.npz"))
        if not matches:
            continue
        loaded = np.load(matches[0], allow_pickle=False)
        doc_emb = loaded["doc_emb"].astype(np.float32)
        q_keys = [str(k) for k in loaded["q_keys"].tolist()]
        q_mat = loaded["q_mat"].astype(np.float32)
        if doc_emb.shape[0] != len(docs):
            raise RuntimeError(f"Cached doc_emb mismatch for {enc_key}: {doc_emb.shape[0]} != {len(docs)}")
        q_map = {k: q_mat[i] for i, k in enumerate(q_keys)}
        result[enc_key] = (doc_emb, q_map)
    return result


def evaluate_discrete_extractors_and_coverage_strata(
    docs: list[dict], voc: dict, v3_json: dict
) -> dict:
    """Evaluate Auto-Unguarded, Auto-RawLabel, and coverage-stratified unconditional/conditional nDCG."""
    emb_cache = load_cached_v3_embeddings(docs)
    texts = [f"{d['title']}\n{d['abstract']}" for d in docs]
    pmids = [int(d["pmid"]) for d in docs]
    pmid_to_idx = {str(d["pmid"]): i for i, d in enumerate(docs)}
    n_docs = len(docs)

    # Precompute oracle P* and two zero-audit automatic discrete extractors + measure extraction timing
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


def run_faiss_filtered_ann_benchmark(
    real_doc_emb: np.ndarray,
    real_q_emb: np.ndarray,
    n_docs: int = 100_000,
    n_queries: int = 100,
    top_k: int = 10,
    seed: int = 20261209,
) -> dict:
    """N=100,000 (1024d) selectivity & fan-out benchmark on realistic BGE-large manifold comparing:
       - Full-Pool Continuous Additive Scan
       - Post-Filtered HNSW (M=32, efSearch=128, 10x oversample k=100)
       - Pre-Filtered HNSW (FAISS SearchParametersHNSW + IDSelectorBitmap, efSearch=128)
       - Exact Postings Pushdown (postings union + exact slice inner product)
    """
    rng = np.random.default_rng(seed)
    dim = int(real_doc_emb.shape[1])

    # Expand real BGE-large PubMed abstract embeddings to N=100,000 while preserving intrinsic
    # semantic manifold geometry (unit-normalized convex blend with small Gaussian jitter).
    base_idx = rng.integers(0, real_doc_emb.shape[0], size=n_docs)
    noise = rng.standard_normal((n_docs, dim), dtype=np.float32)
    noise /= np.linalg.norm(noise, axis=1, keepdims=True)
    X = real_doc_emb[base_idx] + 0.18 * noise
    X /= np.linalg.norm(X, axis=1, keepdims=True)
    X = np.ascontiguousarray(X, dtype=np.float32)

    q_idx = rng.integers(0, real_q_emb.shape[0], size=n_queries)
    q_noise = rng.standard_normal((n_queries, dim), dtype=np.float32)
    q_noise /= np.linalg.norm(q_noise, axis=1, keepdims=True)
    Q = real_q_emb[q_idx] + 0.08 * q_noise
    Q /= np.linalg.norm(Q, axis=1, keepdims=True)
    Q = np.ascontiguousarray(Q, dtype=np.float32)

    # Auxiliary qualification vectors for continuous additive fusion baseline
    Q_qual = real_q_emb[rng.integers(0, real_q_emb.shape[0], size=n_queries)].copy()
    Q_qual = np.ascontiguousarray(Q_qual, dtype=np.float32)

    # Build HNSW index (multi-threaded offline build, single-threaded query timing)
    n_threads_build = faiss.omp_get_max_threads()
    faiss.omp_set_num_threads(n_threads_build)
    t0 = time.perf_counter()
    hnsw = faiss.IndexHNSWFlat(dim, 32, faiss.METRIC_INNER_PRODUCT)
    hnsw.hnsw.efConstruction = 100
    hnsw.add(X)
    hnsw_build_s = time.perf_counter() - t0

    raw_vec_mb = (X.nbytes) / (1024.0 * 1024.0)
    hnsw_graph_overhead_mb = (n_docs * 64 * 4 * 1.06) / (1024.0 * 1024.0)
    hnsw_total_mb = raw_vec_mb + hnsw_graph_overhead_mb

    # Pre-index concept postings (150 concepts across realistic selectivities)
    t0 = time.perf_counter()
    postings_150 = [
        np.sort(rng.choice(n_docs, size=max(1, int(n_docs * 0.006)), replace=False)).astype(np.int32)
        for _ in range(150)
    ]
    postings_build_ms = (time.perf_counter() - t0) * 1000.0
    postings_mem_mb = sum(arr.nbytes for arr in postings_150) / (1024.0 * 1024.0)

    # Switch to 1 thread for deterministic apples-to-apples per-query latency measurement
    faiss.omp_set_num_threads(1)
    ef_search = 128
    hnsw.hnsw.efSearch = ef_search

    def union_postings(lists: list[np.ndarray]) -> np.ndarray:
        if len(lists) == 1:
            return lists[0]
        return np.unique(np.concatenate(lists))

    def pack_bitmap(legal_ids: np.ndarray, total_n: int) -> np.ndarray:
        mask = np.zeros(total_n, dtype=np.uint8)
        mask[legal_ids] = 1
        return np.packbits(mask, bitorder="little")

    selectivities = [0.01, 0.0355, 0.10, 0.25, 0.50]
    sel_results = []

    for sel in selectivities:
        k_or = 6
        p_single = 1.0 - (1.0 - sel) ** (1.0 / k_or)
        per_clause_size = max(10, int(round(n_docs * p_single)))
        clause_lists_per_q = [
            [np.sort(rng.choice(n_docs, size=per_clause_size, replace=False)).astype(np.int32) for _ in range(k_or)]
            for _ in range(n_queries)
        ]

        gt_top10 = []
        actual_sels = []
        t_push, t_fhnsw, t_post, t_full = [], [], [], []
        rec_fhnsw, ex_fhnsw = [], []
        rec_post, ex_post, emp_post = [], [], []

        for qi in range(3):
            leg = union_postings(clause_lists_per_q[qi])
            _ = X[leg] @ Q[qi]
            bm = pack_bitmap(leg, n_docs)
            sp = faiss.SearchParametersHNSW(efSearch=ef_search, sel=faiss.IDSelectorBitmap(bm))
            _ = hnsw.search(Q[qi : qi + 1], top_k, params=sp)

        for qi in range(n_queries):
            q_row = Q[qi : qi + 1]
            q_vec = Q[qi]
            q_qual = Q_qual[qi]
            clauses = clause_lists_per_q[qi]

            # 1) Exact Postings Pushdown (end-to-end: postings union + exact slice inner product + top-10)
            t0 = time.perf_counter()
            leg = union_postings(clauses)
            scores_leg = X[leg] @ q_vec
            if len(scores_leg) > top_k:
                part = np.argpartition(scores_leg, -top_k)[-top_k:]
                part = part[np.argsort(-scores_leg[part], kind="mergesort")]
                exact_ids = leg[part]
            else:
                order = np.argsort(-scores_leg, kind="mergesort")
                exact_ids = leg[order]
            t_push.append((time.perf_counter() - t0) * 1000.0)
            gt_top10.append(exact_ids.tolist())
            actual_sels.append(len(leg) / n_docs)

            # 2) Pre-Filtered HNSW (end-to-end: postings union + bitmap + SearchParametersHNSW)
            t0 = time.perf_counter()
            leg2 = union_postings(clauses)
            bm = pack_bitmap(leg2, n_docs)
            sp = faiss.SearchParametersHNSW(efSearch=ef_search, sel=faiss.IDSelectorBitmap(bm))
            _, idx_f = hnsw.search(q_row, top_k, params=sp)
            t_fhnsw.append((time.perf_counter() - t0) * 1000.0)
            got_f = [int(x) for x in idx_f[0] if x >= 0]
            gt = gt_top10[-1]
            rec_fhnsw.append(len(set(got_f) & set(gt)) / top_k)
            ex_fhnsw.append(1.0 if got_f == gt else 0.0)

            # 3) Post-Filtered HNSW (end-to-end: postings union + mask + HNSW k=100 + filter)
            t0 = time.perf_counter()
            leg3 = union_postings(clauses)
            mask3 = np.zeros(n_docs, dtype=bool)
            mask3[leg3] = True
            _, idx_p = hnsw.search(q_row, top_k * 10)
            got_p = [int(x) for x in idx_p[0] if x >= 0 and mask3[x]][:top_k]
            t_post.append((time.perf_counter() - t0) * 1000.0)
            rec_post.append(len(set(got_p) & set(gt)) / top_k)
            ex_post.append(1.0 if got_p == gt else 0.0)
            emp_post.append((top_k - len(got_p)) / top_k)

            # 4) Full-Pool Continuous Additive Fusion (full matvec rel + qual + add + top-10)
            t0 = time.perf_counter()
            s_rel = X @ q_vec
            s_qual = X @ q_qual
            fused = s_rel + 0.20 * s_qual
            part_f = np.argpartition(fused, -top_k)[-top_k:]
            _ = part_f[np.argsort(-fused[part_f], kind="mergesort")]
            t_full.append((time.perf_counter() - t0) * 1000.0)

        def pcts(arr: list[float]) -> dict:
            return {
                "p50_ms": round(float(np.percentile(arr, 50)), 3),
                "p95_ms": round(float(np.percentile(arr, 95)), 3),
            }

        sel_results.append({
            "target_selectivity": sel,
            "actual_selectivity_mean": round(float(np.mean(actual_sels)), 4),
            "exact_postings_pushdown": {
                **pcts(t_push),
                "recall10": 1.0,
                "exact_prefix_rate": 1.0,
                "l2_pct": 0.0,
                "l3_pct": 0.0,
            },
            "filtered_hnsw_ef128": {
                **pcts(t_fhnsw),
                "recall10": round(float(np.mean(rec_fhnsw)), 4),
                "exact_prefix_rate": round(float(np.mean(ex_fhnsw)), 4),
                "l2_pct": 0.0,
                "l3_pct": 0.0,
            },
            "post_filtered_hnsw_10x": {
                **pcts(t_post),
                "recall10": round(float(np.mean(rec_post)), 4),
                "exact_prefix_rate": round(float(np.mean(ex_post)), 4),
                "empty_slot_pct": round(100.0 * float(np.mean(emp_post)), 2),
                "l2_pct": 0.0,
                "l3_pct": 0.0,
            },
            "full_additive_scan": {
                **pcts(t_full),
            },
        })

    # OR-clause fan-out sensitivity at fixed clinical selectivity s=3.55% (k=3, 6, 12)
    fanout_latency = []
    for k_or in (3, 6, 12):
        p_single = 1.0 - (1.0 - 0.0355) ** (1.0 / k_or)
        per_clause = max(10, int(round(n_docs * p_single)))
        clauses_q = [
            [np.sort(rng.choice(n_docs, size=per_clause, replace=False)).astype(np.int32) for _ in range(k_or)]
            for _ in range(n_queries)
        ]
        t_union_only, t_e2e = [], []
        for qi in range(n_queries):
            t0 = time.perf_counter()
            leg = union_postings(clauses_q[qi])
            t1 = time.perf_counter()
            scores_leg = X[leg] @ Q[qi]
            part = np.argpartition(scores_leg, -top_k)[-top_k:]
            _ = leg[part[np.argsort(-scores_leg[part], kind="mergesort")]]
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

    return {
        "config": {
            "manifold_source": "real BGE-large-en-v1.5 PubMed abstract embeddings expanded to N=100,000 (+0.18 unit-norm jitter)",
            "n_docs": n_docs,
            "dim": dim,
            "n_queries": n_queries,
            "top_k": top_k,
            "seed": seed,
            "hnsw_M": 32,
            "hnsw_efConstruction": 100,
            "hnsw_efSearch": ef_search,
            "query_threads": 1,
            "build_threads": n_threads_build,
            "faiss_version": faiss.__version__,
        },
        "index_overhead": {
            "raw_vectors_mb": round(raw_vec_mb, 2),
            "hnsw_graph_overhead_est_mb": round(hnsw_graph_overhead_mb, 2),
            "hnsw_total_est_mb": round(hnsw_total_mb, 2),
            "hnsw_build_s": round(hnsw_build_s, 2),
            "postings_150_concepts_mb": round(postings_mem_mb, 3),
            "postings_150_build_ms": round(postings_build_ms, 2),
        },
        "selectivity_sweep": sel_results,
        "or_fanout_at_3p55pct": fanout_latency,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--bundle", type=Path, required=True)
    parser.add_argument("--v3-json", type=Path, required=True)
    parser.add_argument("--out-json", type=Path, required=True)
    args = parser.parse_args()

    t_start = time.perf_counter()
    docs, voc = load_clef_from_bundle(args.bundle)
    v3_json = json.loads(args.v3_json.read_text(encoding="utf-8"))

    print("[1/3] Analyzing 243 uncovered CLEF qrel_pos entries...")
    uncovered = analyze_uncovered_qrels(docs, voc)

    print("[2/3] Evaluating zero-audit Auto-Unguarded & Auto-RawLabel discrete extractors + coverage strata...")
    auto_ext = evaluate_discrete_extractors_and_coverage_strata(docs, voc, v3_json)

    print("[3/3] Running N=100,000 (1024d) FAISS Filtered-HNSW vs Post-Filtered HNSW vs Pushdown vs Full Additive on BGE-large manifold...")
    emb_cache = load_cached_v3_embeddings(docs)
    bge_doc_emb, bge_q_map = emb_cache["primary_bge_large"]
    bge_title_q = np.stack([v for k, v in bge_q_map.items() if "title" in k], axis=0).astype(np.float32)
    faiss_bench = run_faiss_filtered_ann_benchmark(bge_doc_emb, bge_title_q)

    out = {
        "schema_version": "Paper1V4SupplementEvidence@v1",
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
