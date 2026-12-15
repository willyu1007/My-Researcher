"""Stage the fixed, anonymous P516 replay inputs locally. No EF commands."""
import argparse
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

WORKLOAD = Path(__file__).resolve().parents[1]
PINS = WORKLOAD / "authority-v2" / "pins.json"
TARGET = WORKLOAD / "data" / "replay-v2"


def checked(data, digest):
    if sha256(data).hexdigest() != digest:
        raise ValueError("Frozen development input digest mismatch")
    return data


def prepare(study, target):
    spec = PINS.read_bytes()
    pins = json.loads(spec)
    archive = checked((study / "P516-fact-checks.zip").read_bytes(), pins["archive_sha256"])
    files = {"code/pins.json": spec}
    for name in ("entrypoint.py", "run.sh"):
        files["code/" + name] = (WORKLOAD / "replay-v2" / name).read_bytes()
    with ZipFile(BytesIO(archive)) as z:
        for group in ("code", "corpus", "protocol"):
            for item in pins[group]:
                name = item["path"]
                if Path(name).name != name or name in ("", ".", ".."):
                    raise ValueError("Expected a flat file name")
                data = ((study / "checks" / name).read_bytes()
                        if name in ("summary.json", "locations.json") else z.read(name))
                files[group + "/" + name] = checked(data, item["checksum"])
    if target.is_symlink() or target.parent.is_symlink():
        raise ValueError("Staging directory must be local")
    if target.exists():
        paths = list(target.rglob("*"))
        if (any(p.is_symlink() for p in paths)
                or {p.relative_to(target).as_posix(): p.read_bytes()
                    for p in paths if p.is_file()} != files):
            raise FileExistsError("Local replay has changed. Preserve it before staging again.")
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=target.parent) as temporary:
        staged = Path(temporary) / "payload"
        for name, data in files.items():
            dest = staged / name
            dest.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            dest.write_bytes(data)
        staged.rename(target)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("study", type=Path, help="Frozen fact-review directory")
    prepare(parser.parse_args().study, TARGET)
    print("Verified local Paper 2 development materials in", TARGET)
