"""Coordinator-side review only. Reader bundles do not contain this file or other submissions."""
from pathlib import Path
from collections import Counter,defaultdict
from hashlib import sha256
import argparse,json
from sample import READERS,HERE,prepare,pack
from analysis_q2 import preaudit,verify
from measurement import adjudicable


def raw_records(path):
    return [json.loads(l) for l in path.read_text().splitlines()]


def index(rows,ids):
    keys=[row.get("id") for row in rows]
    if len(keys)!=len(ids) or set(keys)!=set(ids):
        raise ValueError("a record is missing, duplicated or outside the packet")
    return {r["id"]:r for r in rows}


def gather(folder):
    verify("protocol/lock.sha256","eddc59bd658b3899b4a5f7a29c014e16957b5708185ba14b588e40b29c3f221e")
    data,links,_=prepare()
    blocked={line.split()[0] for line in (HERE/"private/receipts.sha256").read_text().splitlines()}
    commits={}
    records=defaultdict(list)
    pairs=defaultdict(list)
    for name,side in READERS.items():
        path=folder/(name+".jsonl")
        digest=sha256(path.read_bytes()).hexdigest()
        if digest in blocked:
            raise ValueError("pilot output cannot stand for new reader work")
        commits[name]=digest
        expected={u for u,r in links.items() if r["side"]==side}
        for u,row in index(raw_records(path),expected).items():
            pairs[u].append(adjudicable(data[u],row))
            records[u].append(row)
    # Pre-existing checksums cannot attest an individual's identity.
    return commits,data,links,pairs,records


def comparison(folder):
    commitments,data,links,pairs,records=gather(folder)
    stats=preaudit(pairs,links)
    body={"status":"structural_checks_only","human_provenance_verified":False,
          "commitments":commitments,"statistics":stats,
          "note":"Verify independent provenance, wording and exact evidence manually. No approval is generated."}
    lines=[pack({"case":data[u],"first":records[u][0],"second":records[u][1]}) for u in sorted(records)]
    return pack(body)+"\n","\n".join(lines)+"\n"


def compare_round(folder,out):
    stats,lines=comparison(folder)
    out.mkdir(exist_ok=False)
    (out/"pre-review.json").write_text(stats)
    (out/"review-input.jsonl").write_text(lines)


def collect_review(folder,out,decisions,dest):
    fields=raw_records(decisions)
    if not fields or not all(isinstance(q,dict) and set(q)=={"record","rationale"} and isinstance(q["record"],dict)
                             and isinstance(q["rationale"],str) and q["rationale"].strip() for q in fields):
        raise ValueError("submit a separate reasoned decision for every case")
    before,lines=comparison(folder)
    if before!=(out/"pre-review.json").read_text() or lines!=(out/"review-input.jsonl").read_text():
        raise ValueError("changed submission or comparison")
    data,links,_=prepare()
    returned=index([q["record"] for q in fields],set(data))
    reasons={q["record"]["id"]:q["rationale"] for q in fields}
    resolved=[adjudicable(data[u],returned[u])|{"rationale":reasons[u]} for u in sorted(data)]
    summary={"human_provenance_verified":False,"tiers":Counter(r["tier"] for r in resolved),
             "pre_review_sha256":sha256(before.encode()).hexdigest(),"source_sha256":sha256(decisions.read_bytes()).hexdigest(),
             "note":"Separate from pilot. Manual identity, independence and judgment checks are required. No PI, EF or sealed action."}
    dest.mkdir(exist_ok=False)
    (dest/"resolved.jsonl").write_text("".join(pack(r)+"\n" for r in resolved))
    (dest/"summary.json").write_text(pack(summary)+"\n")


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("returned",type=Path)
    parser.add_argument("comparison",type=Path)
    parser.add_argument("--decisions",type=Path)
    parser.add_argument("--destination",type=Path)
    a=parser.parse_args()
    if a.decisions and a.destination:
        collect_review(a.returned,a.comparison,a.decisions,a.destination)
    elif not a.decisions and not a.destination:
        compare_round(a.returned,a.comparison)
    else:
        parser.error("provide both decisions and destination, or neither")

