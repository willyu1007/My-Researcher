#!/usr/bin/env python3
"""Assemble Stage-4a 2022 embedding shards into scores_2022.npz and build Stage-4b top-50 bundle.

Produces:
  1. `scores_2022.npz` (exact schema parity with Paper 1 `scores_2021.npz`:
     `qid, offsets, did, grade, c, m, m_ablation`)
  2. `p2-anchor-a-s4b_bundle.tar.gz` + manifest + `private_manifest.json`
     (exact `AnchorAS1BlindInput@v1` schema so frozen `colab_rerank_runner.py`
      and `build_s2_bundle.py` run verbatim on 2022 without editing their hashes!)
Can also be invoked with `--cd-only` right after `4a-cd` finishes (with `m` temporarily zeroed
in `private_manifest.json` only if explicitly requested) — default requires ALL shards.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import io
import json
import sys
import tarfile
from pathlib import Path
from typing import Any

import numpy as np

PKG_DIR = Path(__file__).resolve().parent
S1_DIR = PKG_DIR.parent / "anchor-a-s1"
for d in (PKG_DIR, S1_DIR):
    if str(d) not in sys.path:
        sys.path.insert(0, str(d))

from build_bundle import ELIG_INSTRUCT, select_top_m_indices, write_deterministic_bundle  # type: ignore


def sha256_bytes(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def load_shard(path: Path, expected_bundle_sha: str) -> tuple[dict[str, Any], np.lib.npyio.NpzFile]:
    raw = path.read_bytes()
    obj = json.loads(raw.decode("utf-8"))
    if obj["input_bundle_sha256"] != expected_bundle_sha:
        raise ValueError(f"Bundle SHA mismatch in {path.name}")
    nb = base64.b64decode(obj["scores_npz_b64"])
    if sha256_bytes(nb) != obj["scores_npz_sha256"]:
        raise ValueError(f"NPZ SHA mismatch in {path.name}")
    return obj, np.load(io.BytesIO(nb), allow_pickle=False)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--s4a-bundle", type=Path, required=True)
    parser.add_argument("--s4a-private-manifest", type=Path, required=True)
    parser.add_argument("--cd-json", type=Path, required=True)
    parser.add_argument("--fd-json", type=Path, action="append", required=True)
    parser.add_argument("--out-scores-npz", type=Path, required=True)
    parser.add_argument("--out-s4b-dir", type=Path, required=True)
    parser.add_argument("--top-m", type=int, default=50)
    args = parser.parse_args()

    pm = json.loads(args.s4a_private_manifest.expanduser().resolve().read_text(encoding="utf-8"))
    bsha = pm["bundle_sha256"]
    n_pairs = int(pm["n_pairs"])
    qids = [int(q) for q in pm["qids"]]
    offsets = [int(x) for x in pm["offsets"]]
    dids = pm["pair_dids"]
    grades = pm["pair_grades"]

    cd_obj, cd_npz = load_shard(args.cd_json.expanduser().resolve(), bsha)
    assert cd_obj["view"] == "cd" and len(cd_npz["pair_idx"]) == n_pairs
    c_arr = np.full((n_pairs,), np.nan, dtype=np.float32)
    mab_arr = np.full((n_pairs,), np.nan, dtype=np.float32)
    seen_cd = np.zeros((n_pairs,), dtype=bool)
    pidx_cd = cd_npz["pair_idx"]
    if np.any(seen_cd[pidx_cd]):
        raise ValueError("Duplicate pair_idx in cd shard")
    seen_cd[pidx_cd] = True
    c_arr[pidx_cd] = cd_npz["c"]
    mab_arr[pidx_cd] = cd_npz["m_ablation"]
    assert seen_cd.all() and np.isfinite(c_arr).all() and np.isfinite(mab_arr).all()

    m_arr = np.full((n_pairs,), np.nan, dtype=np.float32)
    seen_fd = np.zeros((n_pairs,), dtype=bool)
    fd_trunc = 0
    for fp in args.fd_json:
        fobj, fnpz = load_shard(fp.expanduser().resolve(), bsha)
        assert fobj["view"] == "fd"
        fd_trunc += int(fobj["token_length_stats"]["docs"]["truncated_gt_8192"])
        pi = fnpz["pair_idx"]
        if len(pi) != len(np.unique(pi)) or np.any(seen_fd[pi]):
            raise ValueError(f"Duplicate pair_idx in fd shard {fp.name}")
        seen_fd[pi] = True
        m_arr[pi] = fnpz["m"]
    if not seen_fd.all() or not np.isfinite(m_arr).all():
        raise ValueError(f"Incomplete fd shards: {int(seen_fd.sum())}/{n_pairs} covered")

    scores_path = args.out_scores_npz.expanduser().resolve()
    scores_path.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(
        scores_path,
        qid=np.array(qids, dtype=np.int32),
        offsets=np.array(offsets, dtype=np.int32),
        did=np.array(dids, dtype="U16"),
        grade=np.array(grades, dtype=np.int8),
        c=c_arr,
        m=m_arr,
        m_ablation=mab_arr,
    )
    scores_sha = sha256_bytes(scores_path.read_bytes())

    # Select top-M per topic by descending c (stable mergesort, exact tie-break ascending did)
    selected_rows: list[dict[str, Any]] = []
    needed_dids: set[str] = set()
    pidx = 0
    for ti, qid in enumerate(qids):
        s, e = offsets[ti], offsets[ti + 1]
        top_loc = select_top_m_indices(c_arr[s:e], args.top_m)
        if len(top_loc) != args.top_m:
            raise ValueError(f"Topic {qid} has only {len(top_loc)} docs < {args.top_m}")
        for r0, loc in enumerate(top_loc.tolist()):
            gi = s + loc
            nid = str(dids[gi])
            needed_dids.add(nid)
            selected_rows.append({
                "pair_idx": pidx,
                "qid": qid,
                "nct_id": nid,
                "coarse_rank": r0 + 1,
                "pool_index": gi,
                "grade": int(grades[gi]),
                "c_f32": float(c_arr[gi]),
                "m_f32": float(m_arr[gi]),
                "m_ablation_f32": float(mab_arr[gi]),
            })
            pidx += 1

    with tarfile.open(args.s4a_bundle.expanduser().resolve(), "r:gz") as tf:
        fh = tf.extractfile("blind_s4a_input.json")
        assert fh is not None
        s4a_pay = json.loads(fh.read().decode("utf-8"))

    payload = {
        "schema_version": "AnchorAS1BlindInput@v1",
        "eligibility_instruction": ELIG_INSTRUCT,
        "top_m": args.top_m,
        "n_topics": len(qids),
        "n_unique_docs": len(needed_dids),
        "n_pairs": len(selected_rows),
        "queries": s4a_pay["queries"],
        "docs": {d: s4a_pay["docs"][d] for d in sorted(needed_dids)},
        "pairs": [{"pair_idx": r["pair_idx"], "qid": r["qid"], "nct_id": r["nct_id"]} for r in selected_rows],
    }
    pay_bytes = (json.dumps(payload, ensure_ascii=False, sort_keys=True) + "\n").encode("utf-8")
    pay_sha = sha256_bytes(pay_bytes)
    out_dir = args.out_s4b_dir.expanduser().resolve()
    bp, mp, s4b_sha = write_deterministic_bundle("p2-anchor-a-s4b", [("blind_input.json", pay_bytes)], out_dir)

    s4b_pm = {
        "schema_version": "AnchorAS1PrivateManifest@v1",
        "year": 2022,
        "pre_registration_sha256": pm["pre_registration_sha256"],
        "source_frozen_input_sha256": pm["source_frozen_input_sha256"],
        "source_scores_2022_sha256": scores_sha,
        "source_scores_2021_sha256": scores_sha,  # schema-compat key for frozen evaluate_s1.py (year=2022)
        "bundle_sha256": s4b_sha,
        "blind_input_sha256": pay_sha,
        "sealed_2022_untouched": False,
        "top_m": args.top_m,
        "n_topics": len(qids),
        "n_unique_docs": len(needed_dids),
        "n_pairs": len(selected_rows),
        "grade_counts": {str(g): sum(1 for r in selected_rows if r["grade"] == g) for g in (0, 1, 2)},
        "rows": selected_rows,
    }
    (out_dir / "private_manifest.json").write_text(json.dumps(s4b_pm, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({
        "scores_2022_npz": str(scores_path),
        "scores_2022_sha256": scores_sha,
        "cd_truncated_gt_8192": int(cd_obj["token_length_stats"]["docs"]["truncated_gt_8192"]),
        "fd_truncated_gt_8192": fd_trunc,
        "s4b_bundle": str(bp),
        "s4b_bundle_sha256": s4b_sha,
        "s4b_n_pairs": len(selected_rows),
        "s4b_n_unique_docs": len(needed_dids),
        "s4b_grade_counts": s4b_pm["grade_counts"],
    }, indent=2))


if __name__ == "__main__":
    main()
