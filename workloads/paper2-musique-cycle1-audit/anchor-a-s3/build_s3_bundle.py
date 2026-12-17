#!/usr/bin/env python3
"""Build a deterministic, label-free Stage-3 FollowIR blind Colab bundle (104 strict-narrowing topics).

Covers robust04 (52), core17 (20), and news21 (32) with pinned HF dataset commit SHAs.
Verifies 100% strict unidirectional narrowing (nr -> rel == 0 on every topic).
Selects union pool: top_ranked[:50] U og_relevant per topic.
Writes blind_s3_input.json (ZERO qrels/labels) into deterministic .tar.gz bundle, and
private_s3_manifest.json strictly locally.
"""
from __future__ import annotations

import argparse
import difflib
import gzip
import hashlib
import io
import json
import re
import tarfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np

COLLECTIONS = (
    ("robust04", "jhu-clsp/robust04-instructions", "0e19bc4812d57bd41bb7f3ac6cfec3c9b59ac197"),
    ("core17", "jhu-clsp/core17-instructions", "d720233bc061d39c6618234123053a5cb8633d9b"),
    ("news21", "jhu-clsp/news21-instructions", "0aff1fb616d1b9e4a411caf7203dc746c9523907"),
)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def clean_ws(s: str) -> str:
    return re.sub(r"\s+", " ", s or "").strip()


def extract_instruction_delta(og: str, ch: str) -> dict[str, Any]:
    ow = clean_ws(og).split()
    cw = clean_ws(ch).split()
    sm = difflib.SequenceMatcher(None, ow, cw)
    added: list[str] = []
    removed: list[str] = []
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag in ("insert", "replace"):
            seg = " ".join(cw[j1:j2]).strip()
            if seg:
                added.append(seg)
        if tag in ("delete", "replace"):
            seg = " ".join(ow[i1:i2]).strip()
            if seg:
                removed.append(seg)
    return {
        "added_spans": added,
        "removed_spans": removed,
        "added_text": " ; ".join(added),
    }


def load_qrels_tsv(path: Path) -> dict[str, dict[str, int]]:
    out: dict[str, dict[str, int]] = {}
    for ln in path.read_text(encoding="utf-8").splitlines()[1:]:
        parts = ln.split("\t")
        if len(parts) < 3:
            parts = ln.split()
        if len(parts) < 3:
            continue
        out.setdefault(str(parts[0]), {})[str(parts[1])] = int(parts[2])
    return out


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


def build_stage3_bundle(raw_dir: Path, out_dir: Path, *, top_m: int = 50, bundle_name: str = "p2-anchor-a-s3") -> dict[str, Any]:
    queries_obj: dict[str, Any] = {}
    docs_obj: dict[str, str] = {}
    pairs_index: list[dict[str, Any]] = []
    private_rows: list[dict[str, Any]] = []
    coll_stats: dict[str, Any] = {}

    s3_idx = 0
    for tag, repo, sha in COLLECTIONS:
        cdir = raw_dir / tag
        qs_list = [json.loads(ln) for ln in (cdir / "queries.jsonl").read_text(encoding="utf-8").splitlines() if ln.strip()]
        q_by_id = {str(q["_id"]): q for q in qs_list}
        qo = load_qrels_tsv(cdir / "qrels_og.tsv")
        qc = load_qrels_tsv(cdir / "qrels_changed.tsv")
        tr_by_q: dict[str, list[str]] = {}
        with (cdir / "top_ranked.jsonl").open("r", encoding="utf-8") as f:
            for ln in f:
                r = json.loads(ln)
                tr_by_q.setdefault(str(r["qid"]), []).append(str(r["pid"]))

        needed_pids: set[str] = set()
        topic_selections: dict[str, list[tuple[str, int, bool, bool]]] = {}
        n_flip = 0
        n_still = 0
        n_nr = 0
        for qid in sorted(qo, key=lambda x: (int(x) if x.isdigit() else 999999, x)):
            do = qo[qid]
            dc = qc.get(qid, {})
            # Verify strict unidirectional narrowing
            for pid in set(do) | set(dc):
                if do.get(pid, 0) <= 0 and dc.get(pid, 0) > 0:
                    raise ValueError(f"Non-narrowing flip nr->rel found in {tag} qid={qid} pid={pid}")
            tlist = tr_by_q.get(qid, [])
            rank_map = {pid: r1 for r1, pid in enumerate(tlist, 1)}
            top_set = set(tlist[:top_m])
            og_rel_set = {pid for pid, sc in do.items() if sc > 0}
            union_pids = sorted(top_set | og_rel_set, key=lambda pid: (rank_map.get(pid, 999999), pid))
            sel = []
            for pid in union_pids:
                in_top = pid in top_set
                in_og = pid in og_rel_set
                needed_pids.add(pid)
                sel.append((pid, rank_map.get(pid, 0), in_top, in_og))
                oscore = do.get(pid, 0)
                cscore = dc.get(pid, 0)
                if oscore > 0 and cscore <= 0:
                    n_flip += 1
                elif oscore > 0 and cscore > 0:
                    n_still += 1
                else:
                    n_nr += 1
            topic_selections[qid] = sel

        # Stream only needed corpus docs
        local_docs: dict[str, str] = {}
        with (cdir / "corpus.jsonl").open("r", encoding="utf-8") as f:
            for ln in f:
                r = json.loads(ln)
                pid = str(r["_id"])
                if pid in needed_pids:
                    title = clean_ws(r.get("title", ""))
                    body = clean_ws(r.get("text", ""))
                    local_docs[pid] = f"Title: {title}\n{body}" if title else body
        missing = needed_pids - set(local_docs)
        if missing:
            raise ValueError(f"Missing {len(missing)} docs in {tag}: {sorted(missing)[:5]}")

        for pid, txt in local_docs.items():
            docs_obj[f"{tag}::{pid}"] = txt

        c_pairs = 0
        for qid, sel in topic_selections.items():
            qrec = q_by_id[qid]
            g_qid = f"{tag}::{qid}"
            inst_og = clean_ws(qrec["instruction_og"])
            inst_ch = clean_ws(qrec["instruction_changed"])
            delta = extract_instruction_delta(inst_og, inst_ch)
            queries_obj[g_qid] = {
                "collection": tag,
                "raw_qid": qid,
                "query_text": clean_ws(qrec["text"]),
                "instruction_og": inst_og,
                "instruction_changed": inst_ch,
                "delta_added_text": delta["added_text"],
            }
            do = qo[qid]
            dc = qc.get(qid, {})
            for pid, tr_rank, in_top, in_og in sel:
                g_pid = f"{tag}::{pid}"
                oscore = int(do.get(pid, 0))
                cscore = int(dc.get(pid, 0))
                pairs_index.append({"s3_idx": s3_idx, "qid": g_qid, "pid": g_pid})
                private_rows.append({
                    "s3_idx": s3_idx,
                    "collection": tag,
                    "qid": g_qid,
                    "raw_qid": qid,
                    "pid": g_pid,
                    "raw_pid": pid,
                    "tr_rank": tr_rank,
                    "in_top_m": in_top,
                    "in_og_rel": in_og,
                    "og_rel": oscore,
                    "changed_rel": cscore,
                    "flipped_rel_to_nr": bool(oscore > 0 and cscore <= 0),
                    "still_rel": bool(oscore > 0 and cscore > 0),
                })
                s3_idx += 1
                c_pairs += 1

        coll_stats[tag] = {
            "repo": repo,
            "sha": sha,
            "n_topics": len(topic_selections),
            "n_pairs": c_pairs,
            "n_unique_docs": len(local_docs),
            "n_flip": n_flip,
            "n_still_rel": n_still,
            "n_nr_or_unjudged": n_nr,
            "strict_unidirectional_narrowing_verified": True,
        }

    payload = {
        "schema_version": "AnchorAS3FollowIRBlindInput@v1",
        "top_m": top_m,
        "n_topics": len(queries_obj),
        "n_unique_docs": len(docs_obj),
        "n_pairs": len(pairs_index),
        "queries": queries_obj,
        "docs": docs_obj,
        "pairs": pairs_index,
    }
    payload_bytes = (json.dumps(payload, ensure_ascii=False, sort_keys=True) + "\n").encode("utf-8")
    payload_sha = sha256_bytes(payload_bytes)
    bpath, mpath, bsha = write_deterministic_bundle(bundle_name, [("blind_s3_input.json", payload_bytes)], out_dir)

    pm = {
        "schema_version": "AnchorAS3FollowIRPrivateManifest@v1",
        "bundle_sha256": bsha,
        "blind_input_sha256": payload_sha,
        "top_m": top_m,
        "collections": coll_stats,
        "n_topics": len(queries_obj),
        "n_pairs": len(private_rows),
        "rows": private_rows,
    }
    (out_dir / "private_s3_manifest.json").write_text(json.dumps(pm, indent=2) + "\n", encoding="utf-8")
    return {
        "bundle_path": str(bpath),
        "bundle_size_mb": round(bpath.stat().st_size / (1024 * 1024), 2),
        "bundle_sha256": bsha,
        "n_topics": len(queries_obj),
        "n_unique_docs": len(docs_obj),
        "n_pairs": len(private_rows),
        "collections": coll_stats,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--raw-dir", type=Path, required=True)
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--top-m", type=int, default=50)
    args = parser.parse_args()
    print(json.dumps(build_stage3_bundle(args.raw_dir.expanduser().resolve(), args.out_dir.expanduser().resolve(), top_m=args.top_m), indent=2))


if __name__ == "__main__":
    main()
