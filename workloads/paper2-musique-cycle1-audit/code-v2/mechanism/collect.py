"""Stage 1. Exactly one approved, answer-free input. No access to eligibility or scores."""
from hashlib import sha256
from pathlib import Path
import gzip
import json
import os

from path_scan import atoms, enumerate_sets, lines, select
from audit_scan import crosscheck

INPUT = "c95d308b8b3d29156e942ad793c9543e99288f48cfa3100c93885d7eb3d8d738"


def archive(raw, expected, dest):
    if sha256(raw).hexdigest() != expected:
        raise ValueError("unverified input")
    dest.mkdir(mode=0o700, parents=True)
    cases = json.loads(raw)
    paths = {}
    join = ",".join
    with (dest/"sets.tsv.gz").open("xb") as file:
        with gzip.GzipFile(filename="", mode="wb", fileobj=file, mtime=0, compresslevel=6) as f:
            f.write(b"id\tr\tset\tslope\tconstant\tlo\thi\n")
            for k, c in sorted(cases.items()):
                if k != c["id"] or not 2 <= len(c["steps"]) <= 4:
                    raise ValueError("bad identity or denominator")
                values = lines(c)
                if any(not s.isalnum() for s in [k,*values]):
                    raise ValueError("ambiguous id")
                data = {}
                paths[k] = dict(scores=values, budgets=data)
                for r in (len(c["steps"]), len(c["steps"])+2):
                    bands = {}
                    for count, (ids, a, b, w) in enumerate(enumerate_sets(values,r),1):
                        u, v = w or ("", "")
                        if w:
                            bands[ids] = w
                        f.write(f"{k}\t{r}\t{join(ids)}\t{a}\t{b}\t{u}\t{v}\n".encode("ascii"))
                    probes = crosscheck(values, r, bands)
                    trace = atoms(bands)
                    data[r] = dict(bands={join(x):span for x,span in bands.items()},
                                   atoms=[(lo, hi, list(map(join,row))) for lo,hi,row in trace],
                                   request=list(map(join, select(trace))), count=count, probes=probes)
    (dest/"paths.json").write_text(json.dumps(paths, sort_keys=True, default=str,
                                              separators=(",",":"))+"\n")
    with (dest/"manifest.sha256").open("x") as f:
        for p in sorted([dest/"paths.json",dest/"sets.tsv.gz"]):
            print(sha256(p.read_bytes()).hexdigest(), p.name, sep="  ", file=f)
    for p in dest.iterdir():
        p.chmod(0o400)


if __name__ == "__main__":
    archive((Path(os.environ["P516_AGENT_STUDY"])/"private/selected.json").read_bytes(),
            INPUT, Path(os.environ["P516_MECHANISM"])/"private/score")
