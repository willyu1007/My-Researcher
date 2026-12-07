#!/usr/bin/env python3
"""Pack frozen local experiment inputs into a deterministic single-file .tar.gz + SHA-256 manifest."""

from __future__ import annotations

import argparse
import gzip
import hashlib
import io
import json
import tarfile
from datetime import datetime, timezone
from pathlib import Path


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> None:
    parser = argparse.ArgumentParser(description="Create a deterministic single-file Colab input bundle.")
    parser.add_argument("--name", required=True, help="Bundle slug, e.g. paper1_colab_sprint")
    parser.add_argument("--out-dir", required=True, help="Local output directory for .tar.gz and manifest")
    parser.add_argument(
        "--file",
        action="append",
        required=True,
        help="Input mapping rel_path=local_path (may be passed multiple times)",
    )
    args = parser.parse_args()

    out_dir = Path(args.out_dir).expanduser().resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    entries: list[tuple[str, Path]] = []
    for spec in args.file:
        if "=" not in spec:
            raise SystemExit(f"Invalid --file '{spec}': expected rel_path=local_path")
        rel_name, src_str = spec.split("=", 1)
        rel_name = rel_name.strip().lstrip("/")
        src_path = Path(src_str).expanduser().resolve()
        if not src_path.is_file():
            raise SystemExit(f"Missing input file: {src_path}")
        entries.append((rel_name, src_path))
    entries.sort(key=lambda x: x[0])

    bundle_path = out_dir / f"{args.name}_bundle.tar.gz"
    members_meta: list[dict[str, object]] = []

    # Deterministic tar + gzip (mtime=0, uid=0, gid=0, gzip mtime=0)
    raw_tar = io.BytesIO()
    with tarfile.open(fileobj=raw_tar, mode="w") as tf:
        for rel_name, src_path in entries:
            data = src_path.read_bytes()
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

    with bundle_path.open("wb") as raw_out:
        with gzip.GzipFile(filename="", mode="wb", fileobj=raw_out, compresslevel=6, mtime=0) as gz:
            gz.write(raw_tar.getvalue())

    bundle_sha = sha256_file(bundle_path)
    bundle_size = bundle_path.stat().st_size

    manifest = {
        "schema_version": "ColabInputBundleManifest@v1",
        "bundle_name": args.name,
        "bundle_filename": bundle_path.name,
        "bundle_size_bytes": bundle_size,
        "bundle_sha256": bundle_sha,
        "created_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "members": members_meta,
    }
    manifest_path = out_dir / f"{args.name}_bundle_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    print(f"Packed {len(entries)} files -> {bundle_path} ({bundle_size / (1024*1024):.2f} MB)")
    print(f"Bundle SHA-256: {bundle_sha}")
    print(f"Manifest:       {manifest_path}")


if __name__ == "__main__":
    main()
