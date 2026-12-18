#!/usr/bin/env python3
"""Build a deterministic, label-free TREC-CT 2022 Stage-4a blind Colab bundle.

Requires verified pre-registration SHA-256 and researcher signoff JSON before reading
`topics2022.xml` or `qrels2022.txt` from Paper 1's read-only frozen archive.
Strictly double-blind clean: zero personal paths, zero grades uploaded to Colab.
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

EXPECTED_FROZEN_INPUT_SHA256 = "339b74b5b4a53144be95d93c88b71d02437f2b556124d415bda5e6fb4cd1024c"
EXPECTED_TOPICS_2022_SHA256 = "c5d37709ba14f6cb341b0bea35a7f43bd1cf93647f939659667975229a7abe91"
EXPECTED_QRELS_2022_SHA256 = "e569a531489e03f7b1fab03fe169c8ea66f4a59e8180fa9858b1a6e4bdcb0c5c"
EXPECTED_TRIALS_SHA256 = "8d6014f49ec68286ffe165a1a301247ffa6fc47e99df5e8cf66a2b0e3f88adfb"

# Exact Paper 1 run_trec_ct_remote.py instructions (verbatim)
TOPICAL_INSTRUCT = (
    "Retrieve clinical trials whose target condition and intervention are "
    "relevant to the patient's medical presentation."
)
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
    return dict(sorted(topics.items()))


def parse_qrels_bytes(data: bytes) -> dict[int, list[tuple[str, int]]]:
    by_q: dict[int, dict[str, int]] = {}
    for raw in data.decode("utf-8").splitlines():
        parts = raw.split()
        if not parts:
            continue
        if len(parts) != 4:
            raise ValueError(f"Malformed qrel line: {raw!r}")
        qid = int(parts[0])
        did = parts[2].strip()
        grade = int(parts[3])
        if grade not in (0, 1, 2):
            raise ValueError(f"Unexpected grade {grade} for ({qid}, {did})")
        qmap = by_q.setdefault(qid, {})
        if did in qmap:
            raise ValueError(f"Duplicate qrel ({qid}, {did})")
        qmap[did] = grade
    return {qid: sorted(dmap.items(), key=lambda kv: kv[0]) for qid, dmap in sorted(by_q.items())}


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


def build_stage4a_bundle(
    frozen_input_tar: Path,
    pre_reg_path: Path,
    signoff_path: Path,
    out_dir: Path,
    *,
    bundle_name: str = "p2-anchor-a-s4a",
) -> dict[str, Any]:
    pre_sha = sha256_file(pre_reg_path)
    signoff = json.loads(signoff_path.read_text(encoding="utf-8"))
    if signoff.get("pre_registration_sha256") != pre_sha:
        raise ValueError(f"Signoff SHA mismatch: signoff={signoff.get('pre_registration_sha256')} != file={pre_sha}")
    if not signoff.get("authorized_utc") or not signoff.get("single_shot_rule"):
        raise ValueError("Invalid signoff.json: missing authorized_utc or single_shot_rule")

    actual_tar_sha = sha256_file(frozen_input_tar)
    if actual_tar_sha != EXPECTED_FROZEN_INPUT_SHA256:
        raise ValueError(f"frozen_input SHA mismatch: {actual_tar_sha}")

    topics_bytes: bytes | None = None
    qrels_bytes: bytes | None = None
    trials_bytes: bytes | None = None
    with tarfile.open(frozen_input_tar, "r:gz") as tf:
        for member in tf.getmembers():
            base = Path(member.name).name
            if base == "topics2022.xml":
                fh = tf.extractfile(member)
                assert fh is not None
                topics_bytes = fh.read()
            elif base == "qrels2022.txt":
                fh = tf.extractfile(member)
                assert fh is not None
                qrels_bytes = fh.read()
            elif base == "parsed_judged_trials.jsonl":
                fh = tf.extractfile(member)
                assert fh is not None
                trials_bytes = fh.read()

    assert topics_bytes is not None and sha256_bytes(topics_bytes) == EXPECTED_TOPICS_2022_SHA256
    assert qrels_bytes is not None and sha256_bytes(qrels_bytes) == EXPECTED_QRELS_2022_SHA256
    assert trials_bytes is not None and sha256_bytes(trials_bytes) == EXPECTED_TRIALS_SHA256

    topics22 = parse_topics_xml_bytes(topics_bytes)
    qrels22 = parse_qrels_bytes(qrels_bytes)

    qual_qids: list[int] = []
    excl_qids: list[int] = []
    for qid in sorted(topics22):
        items = qrels22.get(qid, [])
        n_g2 = sum(1 for _, g in items if g == 2)
        n_g1 = sum(1 for _, g in items if g == 1)
        if n_g2 >= 10 and n_g1 >= 1:
            qual_qids.append(qid)
        else:
            excl_qids.append(qid)

    if len(qual_qids) != 50 or excl_qids != []:
        raise ValueError(f"Unexpected 2022 qualifying count: {len(qual_qids)}, excl={excl_qids}")

    needed_dids = sorted({d for q in qual_qids for d, _ in qrels22[q]})
    if len(needed_dids) != 26585:
        raise ValueError(f"Expected 26,585 unique 2022 trials, got {len(needed_dids)}")
    needed_set = set(needed_dids)

    docs_obj: dict[str, dict[str, str]] = {}
    for raw_line in trials_bytes.splitlines():
        if not raw_line:
            continue
        rec = json.loads(raw_line.decode("utf-8"))
        nid = rec["nct_id"]
        if nid in needed_set:
            docs_obj[nid] = {
                "content_text": rec["content_text"],
                "elig_text": rec["elig_text"],
            }
    if len(docs_obj) != len(needed_dids):
        raise ValueError(f"Missing {len(needed_dids) - len(docs_obj)} 2022 trials")

    offsets = [0]
    blind_pairs: list[list[Any]] = []  # [pair_idx, qid, nct_id] — ZERO grades!
    private_dids: list[str] = []
    private_grades: list[int] = []
    private_qids_per_pair: list[int] = []
    pidx = 0
    for qid in qual_qids:
        for did, grade in qrels22[qid]:
            blind_pairs.append([pidx, qid, did])
            private_qids_per_pair.append(qid)
            private_dids.append(did)
            private_grades.append(int(grade))
            pidx += 1
        offsets.append(pidx)

    if pidx != 35394:
        raise ValueError(f"Expected 35,394 pairs, got {pidx}")

    payload = {
        "schema_version": "AnchorAS4ABlindEmbedInput@v1",
        "year": 2022,
        "pre_registration_sha256": pre_sha,
        "topical_instruct": TOPICAL_INSTRUCT,
        "elig_instruct": ELIG_INSTRUCT,
        "qids": qual_qids,
        "queries": {str(q): topics22[q] for q in qual_qids},
        "dids": needed_dids,
        "docs": {d: docs_obj[d] for d in needed_dids},
        "pairs": blind_pairs,
    }
    payload_bytes = (json.dumps(payload, ensure_ascii=False, sort_keys=True) + "\n").encode("utf-8")
    payload_sha = sha256_bytes(payload_bytes)
    bpath, mpath, bsha = write_deterministic_bundle(bundle_name, [("blind_s4a_input.json", payload_bytes)], out_dir)

    pm = {
        "schema_version": "AnchorAS4APrivateManifest@v1",
        "year": 2022,
        "pre_registration_sha256": pre_sha,
        "authorized_utc": signoff["authorized_utc"],
        "source_frozen_input_sha256": actual_tar_sha,
        "topics2022_sha256": EXPECTED_TOPICS_2022_SHA256,
        "qrels2022_sha256": EXPECTED_QRELS_2022_SHA256,
        "trials_sha256": EXPECTED_TRIALS_SHA256,
        "bundle_sha256": bsha,
        "blind_input_sha256": payload_sha,
        "n_topics": len(qual_qids),
        "n_unique_docs": len(needed_dids),
        "n_pairs": pidx,
        "qids": qual_qids,
        "offsets": offsets,
        "grade_counts": {str(g): int(sum(1 for x in private_grades if x == g)) for g in (0, 1, 2)},
        "pair_qids": private_qids_per_pair,
        "pair_dids": private_dids,
        "pair_grades": private_grades,
    }
    pm_path = out_dir / "private_s4a_manifest.json"
    pm_path.write_text(json.dumps(pm, indent=2) + "\n", encoding="utf-8")
    return {
        "bundle_path": str(bpath),
        "bundle_size_mb": round(bpath.stat().st_size / 1048576, 2),
        "bundle_sha256": bsha,
        "n_topics": len(qual_qids),
        "n_unique_docs": len(needed_dids),
        "n_pairs": pidx,
        "pre_registration_sha256": pre_sha,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--frozen-input-tar", type=Path, required=True)
    parser.add_argument("--pre-registration", type=Path, required=True)
    parser.add_argument("--signoff", type=Path, required=True)
    parser.add_argument("--out-dir", type=Path, required=True)
    args = parser.parse_args()
    print(json.dumps(build_stage4a_bundle(
        args.frozen_input_tar.expanduser().resolve(),
        args.pre_registration.expanduser().resolve(),
        args.signoff.expanduser().resolve(),
        args.out_dir.expanduser().resolve(),
    ), indent=2))


if __name__ == "__main__":
    main()
