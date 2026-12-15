"""Reconstruct the entire source-only pilot with the project's pre-existing literal parser."""
from collections import Counter
import json
import os
import sys
from pathlib import Path

import frames
from measures import verify_locations, aggregate
import public_sample as sample_public
from public_sample import HERE, READER, KEEPERS, sha, packets, inspect_book, remap, require

OLD = HERE.parent / "code-v2"
sys.path[:0] = [str(OLD/f) for f in ("agent-review", "mechanism", "fact-review")]
import chain
import verify_claims
import decide


def read(p):
    return json.loads(p.read_bytes())


def audited(path, expected, capture):
    if capture:
        frames.save(path,expected)
        path.chmod(0o400)
    require(path.is_file() and read(path)==json.loads(frames.pack(expected)), f"{path.name} is absent or changed")


def verify_stage(base,cases,role,record,ready,seals, *, judgments=None):
    book, lookup = packets(cases, record["seed"])
    inspect_book(cases,book,lookup)
    require(read(base/f"{role}.json")==lookup and sha((base/f"{role}.json").read_bytes())==record["mapping"],
            "wrong blinding map")
    require(len(book)==len(record["inputs"]), "wrong number of packets")
    table, receipts, totals = {}, {}, Counter()
    for i,batch in enumerate(book,1):
        name = role[0]+f"{i:02d}"
        p = base/name
        pins = record["inputs"][name]
        require(read(p/"cases.json")==batch and (p/"reader.py").read_bytes()==READER.read_bytes(),
                "changed task content")
        if judgments is not None:
            require(read(p/"claims.json")==[judgments(v,lookup) for v in batch], "changed claim")
            receipt = verify_claims.inspect(p,pins)
        else:
            receipt = chain.inspect(p,pins)
        require(ready<=receipt["first_checked"]<=receipt["sealed"],"out-of-order packet")
        require(seals[name]==receipt["sha256"], "does not match delivery")
        for view,row in zip(batch,receipt.pop("records"),strict=True):
            alias = view["id"]
            info = lookup[alias]
            k = info["k"]
            require(row["id"]==alias and k not in table,"misaligned or duplicate row")
            table[k] = remap(row,k,info["names"])
            if judgments is None:
                refs, steps = verify_locations(cases[k],table[k])
                totals["locators"]+=refs
                totals["steps_with_locators"]+=steps
        receipts[name] = receipt
        for stat in ("attempts","edits","blocked_checks"):
            totals[stat]+=receipt[stat]
    require(set(table)==set(cases),"not all rows arrived")
    return table,dict(receipts=receipts,counts=totals)


def intake(root, *, reconstruct=False, capture=False):
    base = root/"private/public"
    issue = read(root/"checks/issue-public.json")
    for path in (root/"protocol/registrations.md",root/"protocol/instructions.md",
                 Path(sample_public.__file__),READER,root/"checks/packing-both-0.json"):
        require(sha(path.read_bytes()) == issue["files"][path.name],"changed plan")
    require(sha((base/"draw.json").read_bytes())==issue["draw"] and
            sha((base/"canonical.json").read_bytes())==issue["canonical"], "changed sample")
    cases, draw = read(base/"canonical.json"), read(base/"draw.json")
    if reconstruct:
        original, schedule = sample_public.build(root)
        require(cases==original and frames.pack(schedule)==frames.pack(draw),"changed allocation")
    seals = read(root/"checks/public-delivery.json")
    require(set(seals)=={p for s in issue["roles"].values() for p in s["inputs"]}, "absent delivery")
    tables, logs = [], {}
    for role,seed in KEEPERS.items():
        src = issue["roles"][role]
        require(src["seed"]==seed and all(v["instructions.md"]==issue["files"]["instructions.md"]
                                         for v in src["inputs"].values()),"role mismatch")
        table, logs[role] = verify_stage(base,cases,role,src,issue["ready"],seals)
        audited(base/f"register-{role}.json",table,capture)
        tables.append(table)
    audited(root/"checks/registration-receipt.json",logs,capture)
    metrics = aggregate(draw,*tables)
    audited(root/"checks/registration-metrics.json",metrics,capture)
    return cases, draw, tables, metrics


if __name__=="__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--capture",action="store_true")
    parser.add_argument("--reconstruct",action="store_true")
    args = parser.parse_args()
    _, _, _, metrics = intake(Path(os.environ["P516_SUPPLY"]), capture=args.capture, reconstruct=args.reconstruct)
    print(metrics["agreement"]["Q"], metrics["Q_bounds"])
    print({k:v["counts"] for k,v in metrics["strata"].items()})
