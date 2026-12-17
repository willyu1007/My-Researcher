#!/usr/bin/env python3
"""Build a deterministic, label-free Stage-2 union blind Colab bundle (coarse top-M U qwen3 top-M).

Strictly read-only toward Stage 1 and Paper 1; NEVER reads TREC-CT 2022 files.
"""
from __future__ import annotations

import argparse
import base64
import gzip
import hashlib
import io
import json
import sys
import tarfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np

PKG_DIR = Path(__file__).resolve().parent
if str(PKG_DIR) not in sys.path:
    sys.path.insert(0, str(PKG_DIR))

from clause_parser import (
    extract_patient_demographics,
    extract_trial_brief_header,
    extract_trial_conditions,
    parse_eligibility_clauses,
    parse_trial_meta,
)

EXPECTED_S1_BUNDLE_SHA256 = "1e5751261ea87bacda39d0a3940b9d5888a15c525b9116bc520929c1e9d4eb3b"
EXPECTED_S1_RESULT_SHA256 = "3cfc5ee86f229d5252345c2933d55691a054d87dd259a5c67efcb06f1014f9c6"


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def write_deterministic_bundle(bundle_name: str, entries: list[tuple[str, bytes]], out_dir: Path) -> tuple[Path, Path, str]:
    out_dir.mkdir(parents=True, exist_ok=True)
    raw_tar = io.BytesIO()
    members_meta: list[dict[str, Any]] = []
    with tarfile.open(fileobj=raw_tar, mode="w") as tf:
        for rel_name, data in sorted(entries, key=lambda x: x[0]):
            info = tarfile.TarInfo(name=rel_name)
            info.size = len(data)
            info.mtime = 0
            info.mode = 0o644
            info.uid = 0
            info.gid = 0
            tf.addfile(info, io.BytesIO(data))
            members_meta.append({"name": rel_name, "size_bytes": len(data), "sha256": sha256_bytes(data)})
    bname = f"{bundle_name}_bundle.tar.gz"
    bpath = out_dir / bname
    with bpath.open("wb") as raw_out:
        with gzip.GzipFile(filename="", mode="wb", fileobj=raw_out, compresslevel=6, mtime=0) as gz:
            gz.write(raw_tar.getvalue())
    bsha = sha256_file(bpath)
    manifest = {
        "schema_version": "ColabInputBundleManifest@v1",
        "bundle_name": bundle_name,
        "bundle_filename": bname,
        "bundle_size_bytes": bpath.stat().st_size,
        "bundle_sha256": bsha,
        "created_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "members": members_meta,
    }
    mpath = out_dir / f"{bundle_name}_bundle_manifest.json"
    mpath.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return bpath, mpath, bsha


def build_stage2_bundle(
    s1_bundle_tar: Path,
    s1_private_manifest: Path,
    s1_colab_result: Path,
    out_dir: Path,
    *,
    top_m: int = 20,
    max_clauses: int = 80,
    v2_clean: bool = False,
    include_topic_clause: bool = False,
    bundle_name: str = "p2-anchor-a-s2",
    verify_pins: bool = True,
) -> dict[str, Any]:
    s1_bsha = sha256_file(s1_bundle_tar)
    s1_rsha = sha256_file(s1_colab_result)
    if verify_pins:
        if s1_bsha != EXPECTED_S1_BUNDLE_SHA256:
            raise ValueError(f"S1 bundle SHA mismatch: {s1_bsha}")
        if s1_rsha != EXPECTED_S1_RESULT_SHA256:
            raise ValueError(f"S1 result SHA mismatch: {s1_rsha}")

    pm = json.loads(s1_private_manifest.read_text(encoding="utf-8"))
    if pm["bundle_sha256"] != s1_bsha:
        raise ValueError("S1 private manifest bundle SHA mismatch")
    res = json.loads(s1_colab_result.read_text(encoding="utf-8"))
    if res["input_bundle_sha256"] != s1_bsha:
        raise ValueError("S1 colab result bundle SHA mismatch")
    npz_bytes = base64.b64decode(res["scores_npz_b64"])
    if sha256_bytes(npz_bytes) != res["scores_npz_sha256"]:
        raise ValueError("S1 scores_npz SHA mismatch")
    s_npz = np.load(io.BytesIO(npz_bytes), allow_pickle=False)
    q_full = s_npz["qwen3_full_logit_diff"]
    q_abl = s_npz["qwen3_ablation_logit_diff"]
    b_full = s_npz["bge_full_logit"]

    rows = pm["rows"]
    by_q: dict[int, list[dict[str, Any]]] = {}
    for r in rows:
        by_q.setdefault(int(r["qid"]), []).append(r)

    selected_s1_idxs: list[int] = []
    meta_by_s1_idx: dict[int, dict[str, Any]] = {}
    for qid in sorted(by_q):
        qrows = by_q[qid]
        coarse_top = {r["pair_idx"] for r in qrows[:top_m]}
        q_order = sorted(qrows, key=lambda r: (-float(q_full[r["pair_idx"]]), r["coarse_rank"]))
        q_rank_map = {r["pair_idx"]: rank1 for rank1, r in enumerate(q_order, 1)}
        qwen_top = {r["pair_idx"] for r in q_order[:top_m]}
        union_rows = [r for r in qrows if r["pair_idx"] in coarse_top or r["pair_idx"] in qwen_top]
        for r in union_rows:
            pi = int(r["pair_idx"])
            selected_s1_idxs.append(pi)
            meta_by_s1_idx[pi] = {
                "in_coarse_top_m": pi in coarse_top,
                "in_qwen3_top_m": pi in qwen_top,
                "qwen3_rank": q_rank_map[pi],
            }

    with tarfile.open(s1_bundle_tar, "r:gz") as tf:
        s1_blind = json.loads(tf.extractfile("blind_input.json").read().decode("utf-8"))

    needed_qids = sorted({int(rows[pi]["qid"]) for pi in selected_s1_idxs})
    needed_dids = sorted({str(rows[pi]["nct_id"]) for pi in selected_s1_idxs})

    queries_obj = {str(qid): s1_blind["queries"][str(qid)] for qid in needed_qids}
    docs_obj: dict[str, Any] = {}
    trial_meta_map: dict[str, dict[str, Any]] = {}
    clause_counts: list[int] = []
    sec_totals = {"META": 0, "INC": 0, "EXC": 0}
    capped_docs = 0

    for nid in needed_dids:
        raw_d = s1_blind["docs"][nid]
        c_txt = raw_d["content_text"]
        e_txt = raw_d["elig_text"]
        topic_cond = extract_trial_conditions(c_txt) if include_topic_clause else None
        parsed = parse_eligibility_clauses(e_txt, max_clauses=max_clauses, v2_clean=v2_clean, topic_conditions=topic_cond)
        if len(parsed) == max_clauses:
            capped_docs += 1
        # Verify verbatim span offsets are within bounds
        for cl in parsed:
            if cl.char_start is not None and cl.char_end is not None:
                assert 0 <= cl.char_start <= cl.char_end <= len(e_txt)
        clause_counts.append(len(parsed))
        for cl in parsed:
            sec_totals[cl.section] = sec_totals.get(cl.section, 0) + 1
        docs_obj[nid] = {
            "brief_header": extract_trial_brief_header(c_txt),
            "content_text": c_txt,
            "elig_text": e_txt,
            "clauses": [cl.to_dict() for cl in parsed],
        }
        trial_meta_map[nid] = parse_trial_meta(e_txt)

    pairs_index: list[dict[str, Any]] = []
    private_rows: list[dict[str, Any]] = []
    total_pair_clauses = 0
    for s2_idx, s1_pi in enumerate(selected_s1_idxs):
        r = rows[s1_pi]
        nid = str(r["nct_id"])
        qid = int(r["qid"])
        n_cl = len(docs_obj[nid]["clauses"])
        total_pair_clauses += n_cl
        pairs_index.append({"s2_idx": s2_idx, "qid": qid, "nct_id": nid, "n_clauses": n_cl})
        m_info = meta_by_s1_idx[s1_pi]
        private_rows.append({
            "s2_idx": s2_idx,
            "s1_pair_idx": s1_pi,
            "qid": qid,
            "nct_id": nid,
            "coarse_rank": int(r["coarse_rank"]),
            "qwen3_rank": int(m_info["qwen3_rank"]),
            "in_coarse_top_m": bool(m_info["in_coarse_top_m"]),
            "in_qwen3_top_m": bool(m_info["in_qwen3_top_m"]),
            "grade": int(r["grade"]),
            "c_f32": float(r["c_f32"]),
            "m_f32": float(r["m_f32"]),
            "m_ablation_f32": float(r["m_ablation_f32"]),
            "qwen3_full_f32": float(q_full[s1_pi]),
            "qwen3_abl_f32": float(q_abl[s1_pi]),
            "bge_full_f32": float(b_full[s1_pi]),
            "n_clauses": n_cl,
            "clause_sections": [cl["section"] for cl in docs_obj[nid]["clauses"]],
            "trial_meta": trial_meta_map[nid],
        })

    patient_demos = {str(qid): extract_patient_demographics(queries_obj[str(qid)]) for qid in needed_qids}

    payload = {
        "schema_version": "AnchorAS2BlindInput@v1",
        "top_m": top_m,
        "n_topics": len(needed_qids),
        "n_unique_docs": len(needed_dids),
        "n_pairs": len(pairs_index),
        "total_pair_clauses": total_pair_clauses,
        "queries": queries_obj,
        "docs": docs_obj,
        "pairs": pairs_index,
    }
    payload_bytes = (json.dumps(payload, ensure_ascii=False, sort_keys=True) + "\n").encode("utf-8")
    payload_sha = sha256_bytes(payload_bytes)
    bpath, mpath, bsha = write_deterministic_bundle(bundle_name, [("blind_s2_input.json", payload_bytes)], out_dir)

    private_manifest = {
        "schema_version": "AnchorAS2PrivateManifest@v1",
        "source_s1_bundle_sha256": s1_bsha,
        "source_s1_result_sha256": s1_rsha,
        "bundle_sha256": bsha,
        "blind_input_sha256": payload_sha,
        "sealed_2022_untouched": True,
        "top_m": top_m,
        "max_clauses": max_clauses,
        "n_topics": len(needed_qids),
        "n_unique_docs": len(needed_dids),
        "n_pairs": len(private_rows),
        "total_pair_clauses": total_pair_clauses,
        "capped_docs": capped_docs,
        "doc_section_totals": sec_totals,
        "doc_clause_stats": {
            "min": int(min(clause_counts)),
            "median": int(np.median(clause_counts)),
            "mean": round(float(np.mean(clause_counts)), 2),
            "p90": int(np.percentile(clause_counts, 90)),
            "max": int(max(clause_counts)),
        },
        "patient_demographics": patient_demos,
        "rows": private_rows,
    }
    pm_path = out_dir / "private_s2_manifest.json"
    pm_path.write_text(json.dumps(private_manifest, indent=2) + "\n", encoding="utf-8")
    return {
        "bundle_path": str(bpath),
        "bundle_size_mb": round(bpath.stat().st_size / (1024 * 1024), 2),
        "bundle_sha256": bsha,
        "n_pairs": len(private_rows),
        "n_unique_docs": len(needed_dids),
        "total_pair_clauses": total_pair_clauses,
        "capped_docs": capped_docs,
        "doc_section_totals": sec_totals,
        "doc_clause_stats": private_manifest["doc_clause_stats"],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--s1-bundle-tar", type=Path, required=True)
    parser.add_argument("--s1-private-manifest", type=Path, required=True)
    parser.add_argument("--s1-colab-result", type=Path, required=True)
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--top-m", type=int, default=20)
    parser.add_argument("--max-clauses", type=int, default=80)
    parser.add_argument("--v2-clean", action="store_true")
    parser.add_argument("--include-topic-clause", action="store_true")
    parser.add_argument("--bundle-name", type=str, default="p2-anchor-a-s2")
    parser.add_argument("--skip-pins", action="store_true")
    args = parser.parse_args()
    summary = build_stage2_bundle(
        s1_bundle_tar=args.s1_bundle_tar.expanduser().resolve(),
        s1_private_manifest=args.s1_private_manifest.expanduser().resolve(),
        s1_colab_result=args.s1_colab_result.expanduser().resolve(),
        out_dir=args.out_dir.expanduser().resolve(),
        top_m=args.top_m,
        max_clauses=args.max_clauses,
        v2_clean=args.v2_clean,
        include_topic_clause=args.include_topic_clause,
        bundle_name=args.bundle_name,
        verify_pins=not args.skip_pins,
    )
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
