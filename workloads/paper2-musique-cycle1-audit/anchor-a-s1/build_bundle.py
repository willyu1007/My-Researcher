#!/usr/bin/env python3
"""Build a deterministic, label-free TREC-CT 2021 top-50 blind Colab bundle for Paper 2 Anchor-A Stage 1.

Strictly double-blind clean and read-only toward Paper 1:
  - Verifies exact SHA-256 of the frozen input archive and scores_2021.npz before reading.
  - NEVER reads topics2022.xml or qrels2022.txt (TREC-CT 2022 stays 100% sealed).
  - Selects the exact top-M candidates per 2021 topic ranked by frozen coarse content score `c`
    (stable mergesort on descending float32 score, preserving NPZ order on exact ties).
  - Writes label-free `pairs.jsonl` into the deterministic .tar.gz bundle (ZERO grades/scores).
  - Writes `private_manifest.json` (with grades & baseline scores) strictly to the local directory.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import io
import json
import re
import tarfile
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np

EXPECTED_FROZEN_INPUT_SHA256 = "339b74b5b4a53144be95d93c88b71d02437f2b556124d415bda5e6fb4cd1024c"
EXPECTED_SCORES_2021_SHA256 = "a23d270f931a0ed84762b8d0b48b609209f4ff3c093394672922ce6391b4af8c"
ELIG_INSTRUCT = (
    "Retrieve clinical trials for which the patient appears eligible, "
    "considering the target condition, inclusion requirements, exclusion "
    "criteria, age, sex and clinical history."
)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def clean_ws(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


def compose_full_text(content_text: str, elig_text: str) -> str:
    return f"{content_text}\n\n{elig_text}".strip()


def parse_topics_xml_bytes(data: bytes) -> dict[int, str]:
    root = ET.fromstring(data.decode("utf-8"))
    topics: dict[int, str] = {}
    for elem in root.findall(".//topic"):
        num = int(elem.attrib["number"])
        if num in topics:
            raise ValueError(f"Duplicate topic number {num}")
        txt = clean_ws("".join(elem.itertext()))
        if not txt:
            raise ValueError(f"Empty topic {num}")
        topics[num] = txt
    if not topics:
        raise ValueError("No topics found in topics XML")
    return dict(sorted(topics.items()))


def select_top_m_indices(scores: np.ndarray, top_m: int) -> np.ndarray:
    order = np.argsort(-scores, kind="mergesort")
    return order[: min(top_m, len(order))]


def write_deterministic_bundle(
    bundle_name: str,
    entries: list[tuple[str, bytes]],
    out_dir: Path,
) -> tuple[Path, Path, str]:
    out_dir.mkdir(parents=True, exist_ok=True)
    sorted_entries = sorted(entries, key=lambda x: x[0])
    members_meta: list[dict[str, Any]] = []
    raw_tar = io.BytesIO()
    with tarfile.open(fileobj=raw_tar, mode="w") as tf:
        for rel_name, data in sorted_entries:
            info = tarfile.TarInfo(name=rel_name)
            info.size = len(data)
            info.mtime = 0
            info.mode = 0o644
            info.uid = 0
            info.gid = 0
            info.uname = ""
            info.gname = ""
            tf.addfile(info, io.BytesIO(data))
            members_meta.append({
                "name": rel_name,
                "size_bytes": len(data),
                "sha256": sha256_bytes(data),
            })

    bundle_filename = f"{bundle_name}_bundle.tar.gz"
    bundle_path = out_dir / bundle_filename
    with bundle_path.open("wb") as raw_out:
        with gzip.GzipFile(filename="", mode="wb", fileobj=raw_out, compresslevel=6, mtime=0) as gz:
            gz.write(raw_tar.getvalue())

    bundle_sha = sha256_file(bundle_path)
    manifest = {
        "schema_version": "ColabInputBundleManifest@v1",
        "bundle_name": bundle_name,
        "bundle_filename": bundle_filename,
        "bundle_size_bytes": bundle_path.stat().st_size,
        "bundle_sha256": bundle_sha,
        "created_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "members": members_meta,
    }
    manifest_path = out_dir / f"{bundle_name}_bundle_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return bundle_path, manifest_path, bundle_sha


def build_stage1_bundle(
    frozen_input_tar: Path,
    scores_2021_npz: Path,
    out_dir: Path,
    *,
    top_m: int = 50,
    bundle_name: str = "p2-anchor-a-s1",
    expected_frozen_sha: str = EXPECTED_FROZEN_INPUT_SHA256,
    expected_scores_sha: str = EXPECTED_SCORES_2021_SHA256,
) -> dict[str, Any]:
    actual_frozen_sha = sha256_file(frozen_input_tar)
    if expected_frozen_sha and actual_frozen_sha != expected_frozen_sha:
        raise ValueError(f"frozen_input SHA mismatch: expected={expected_frozen_sha}, got={actual_frozen_sha}")
    actual_scores_sha = sha256_file(scores_2021_npz)
    if expected_scores_sha and actual_scores_sha != expected_scores_sha:
        raise ValueError(f"scores_2021 SHA mismatch: expected={expected_scores_sha}, got={actual_scores_sha}")

    npz = np.load(scores_2021_npz, allow_pickle=False)
    qids = [int(x) for x in npz["qid"].tolist()]
    offsets = [int(x) for x in npz["offsets"].tolist()]
    dids = npz["did"]
    grades = npz["grade"]
    c_scores = npz["c"]
    m_scores = npz["m"]
    m_abl_scores = npz["m_ablation"]

    if len(qids) != 74 or len(offsets) != 75:
        raise ValueError(f"Unexpected 2021 topic count: len(qids)={len(qids)}, len(offsets)={len(offsets)}")

    selected_rows: list[dict[str, Any]] = []
    needed_dids: set[str] = set()
    needed_qids: set[int] = set(qids)

    pair_idx = 0
    for t_idx, qid in enumerate(qids):
        s, e = offsets[t_idx], offsets[t_idx + 1]
        sub_c = c_scores[s:e]
        top_local = select_top_m_indices(sub_c, top_m)
        if len(top_local) != top_m:
            raise ValueError(f"Topic {qid} has only {len(top_local)} judged docs < top_m={top_m}")
        for rank0, loc in enumerate(top_local.tolist()):
            g_idx = s + loc
            nct_id = str(dids[g_idx])
            needed_dids.add(nct_id)
            selected_rows.append({
                "pair_idx": pair_idx,
                "qid": qid,
                "nct_id": nct_id,
                "coarse_rank": rank0 + 1,
                "pool_index": g_idx,
                "grade": int(grades[g_idx]),
                "c_f32": float(c_scores[g_idx]),
                "m_f32": float(m_scores[g_idx]),
                "m_ablation_f32": float(m_abl_scores[g_idx]),
            })
            pair_idx += 1

    # Read ONLY topics2021.xml and needed nct_ids from parsed_judged_trials.jsonl (NEVER touch 2022 files!)
    topics_2021: dict[int, str] | None = None
    trials: dict[str, tuple[str, str]] = {}
    with tarfile.open(frozen_input_tar, "r:gz") as tf:
        for member in tf.getmembers():
            base = Path(member.name).name
            if base in ("topics2022.xml", "qrels2022.txt", "qrels2021.txt"):
                continue
            if base == "topics2021.xml":
                fh = tf.extractfile(member)
                assert fh is not None
                topics_2021 = parse_topics_xml_bytes(fh.read())
            elif base == "parsed_judged_trials.jsonl":
                fh = tf.extractfile(member)
                assert fh is not None
                for raw_line in fh:
                    rec = json.loads(raw_line.decode("utf-8"))
                    nid = rec["nct_id"]
                    if nid in needed_dids:
                        trials[nid] = (rec["content_text"], rec["elig_text"])

    if topics_2021 is None:
        raise ValueError("topics2021.xml not found inside frozen input tar")
    missing_q = needed_qids - set(topics_2021)
    if missing_q:
        raise ValueError(f"Missing 2021 topics: {sorted(missing_q)[:5]}")
    missing_d = needed_dids - set(trials)
    if missing_d:
        raise ValueError(f"Missing trial records: {sorted(missing_d)[:5]}")

    # Emit compact blind payload: deduped queries + deduped trials + ordered pair index table (ZERO labels!)
    queries_obj = {str(qid): topics_2021[qid] for qid in sorted(needed_qids)}
    docs_obj = {
        nid: {"content_text": trials[nid][0], "elig_text": trials[nid][1]}
        for nid in sorted(needed_dids)
    }
    pairs_index = [
        {"pair_idx": r["pair_idx"], "qid": r["qid"], "nct_id": r["nct_id"]}
        for r in selected_rows
    ]
    payload = {
        "schema_version": "AnchorAS1BlindInput@v1",
        "eligibility_instruction": ELIG_INSTRUCT,
        "top_m": top_m,
        "n_topics": len(qids),
        "n_unique_docs": len(needed_dids),
        "n_pairs": len(selected_rows),
        "queries": queries_obj,
        "docs": docs_obj,
        "pairs": pairs_index,
    }
    payload_bytes = (json.dumps(payload, ensure_ascii=False, sort_keys=True) + "\n").encode("utf-8")
    payload_sha = sha256_bytes(payload_bytes)

    bundle_path, manifest_path, bundle_sha = write_deterministic_bundle(
        bundle_name=bundle_name,
        entries=[("blind_input.json", payload_bytes)],
        out_dir=out_dir,
    )

    private_manifest = {
        "schema_version": "AnchorAS1PrivateManifest@v1",
        "source_frozen_input_sha256": actual_frozen_sha,
        "source_scores_2021_sha256": actual_scores_sha,
        "bundle_sha256": bundle_sha,
        "blind_input_sha256": payload_sha,
        "sealed_2022_untouched": True,
        "top_m": top_m,
        "n_topics": len(qids),
        "n_unique_docs": len(needed_dids),
        "n_pairs": len(selected_rows),
        "grade_counts": {
            "0": sum(1 for r in selected_rows if r["grade"] == 0),
            "1": sum(1 for r in selected_rows if r["grade"] == 1),
            "2": sum(1 for r in selected_rows if r["grade"] == 2),
        },
        "rows": selected_rows,
    }
    private_path = out_dir / "private_manifest.json"
    private_path.write_text(json.dumps(private_manifest, indent=2) + "\n", encoding="utf-8")

    return {
        "bundle_path": str(bundle_path),
        "manifest_path": str(manifest_path),
        "private_manifest_path": str(private_path),
        "bundle_sha256": bundle_sha,
        "blind_input_sha256": payload_sha,
        "n_pairs": len(selected_rows),
        "n_unique_docs": len(needed_dids),
        "grade_counts": private_manifest["grade_counts"],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--frozen-input-tar", type=Path, required=True)
    parser.add_argument("--scores-2021-npz", type=Path, required=True)
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--top-m", type=int, default=50)
    parser.add_argument("--bundle-name", type=str, default="p2-anchor-a-s1")
    parser.add_argument("--skip-source-sha-check", action="store_true")
    args = parser.parse_args()

    summary = build_stage1_bundle(
        frozen_input_tar=args.frozen_input_tar.expanduser().resolve(),
        scores_2021_npz=args.scores_2021_npz.expanduser().resolve(),
        out_dir=args.out_dir.expanduser().resolve(),
        top_m=args.top_m,
        bundle_name=args.bundle_name,
        expected_frozen_sha="" if args.skip_source_sha_check else EXPECTED_FROZEN_INPUT_SHA256,
        expected_scores_sha="" if args.skip_source_sha_check else EXPECTED_SCORES_2021_SHA256,
    )
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
