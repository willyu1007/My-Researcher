"""Replay seals and reissue blinded independent claim checks. No automatic repair."""
from pathlib import Path
import json
import os
import sys

import packets
from packets import chain, reader, require, blind, remap, verify_manifest
import verify_claims as review


def read(path):
    return json.loads(path.read_bytes())


def issue_judges(root,stage,cases,meta,tasks,records,seed):
    groups, views, index = blind(cases,meta,tasks,seed)
    folder = root/"private"/stage
    folder.mkdir(parents=True,mode=0o700)
    pins = {}
    for i, group in enumerate(groups,1):
        dst = folder/f"{stage[0]}{i:02d}"
        dst.mkdir(mode=0o700)
        rows = []
        for a in group:
            link = index[a]
            t = link["task"]
            k, _ = tasks[t]
            claim = review.anonymous(cases[k],records[t])
            rows.append(remap(claim,a,{v:p for p,v in link["to_source"].items()}))
        chain.write(dst/"claims.json",rows)
        chain.write(dst/"cases.json",[views[a] for a in group])
        reader.save(dst/"instructions.md",(root/"protocol"/(stage+".md")).read_bytes())
        reader.save(dst/"reader.py",(packets.reg.PRIOR/"reader.py").read_bytes())
        reader.save(dst/"verify_claims.py",Path(review.__file__).read_bytes())
        pins[dst.name] = chain.inputs(dst)
    log = dict(inputs=pins,index=index,seed=seed,time=chain.now())
    chain.write(root/"checks"/f"issued-{stage}.json",log)
    return log


def replay(root,stage,cases,tasks,original=None):
    log = read(root/"checks"/f"issued-{stage}.json")
    results, seals = {}, {}
    for name, pins in log["inputs"].items():
        p = root/"private"/stage/name
        seal = (chain if stage=="read" else review).inspect(p,pins)
        require(log["time"] <= seal["first_checked"] <= seal["sealed"],"receipt order")
        rows = seal.pop("records")
        seals[name] = seal
        for i,(c,row) in enumerate(zip(read(p/"cases.json"),rows,strict=True)):
            a = c["id"]
            link = log["index"][a]
            t,ids = link["task"],link["to_source"]
            k, pool = tasks[t]
            require(row["id"]==a and t not in results, "unexpected return")
            expected = dict(cases[k],pool={v:cases[k]["pool"][v] for v in pool})
            require(set(ids)==set(c["pool"]) and set(ids.values())==set(pool) and
                    remap(c,k,ids)==expected, "visible materials differ")
            if original is not None:
                item=read(p/"claims.json")[i]
                require(item["id"]==a and remap(item,k,ids)==review.anonymous(cases[k],original[t]),
                        "different assertion")
            results[t]=remap(row,k,ids)
            if stage=="read":
                review.anonymous(cases[k],results[t])
    require(set(tasks)==set(results) and len(results)==len(log["index"]),"missing tasks")
    return results,seals

def match(seals,log):
    require(set(log)==set(seals) and all(seals[name]["sha256"]==v[0] for name,v in log.items()),
            "delivered hashes do not match sealed packets")


def source(root,old):
    for phase in ("issued","reference","prejoin","score","design","start","blind"):
        verify_manifest(root/"protocol"/(phase+".sha256"))
    verify_manifest(old/"checksums.sha256")
    cases=read(old/"private/selected.json")
    meta=read(old/"private/plan.json")["rows"]
    tasks=packets.requests(read(root/"private/registry.json"),read(root/"private/score/paths.json"))
    return cases,meta,tasks


def receive(root,stage,cases,tasks,original=None,*,write=False):
    records,seals=replay(root,stage,cases,tasks,original)
    match(seals,read(root/"checks"/f"delivery-{stage}.json"))
    target=root/"checks"/f"receipt-{stage}.json"
    if write:
        chain.write(target,dict(time=chain.now(),seals=seals,rows=len(records)))
    receipt=read(target)
    require(seals==receipt["seals"] and len(records)==receipt["rows"] and
            max(s["sealed"] for s in seals.values())<=receipt["time"],"different receipt")
    return records


if __name__ == "__main__":
    root=Path(os.environ["P516_MECHANISM"])
    cases,meta,tasks=source(root,Path(os.environ["P516_AGENT_STUDY"]))
    require(sys.argv[1:] in (["read"],["judge"]),"choose the completed stage")
    first=sys.argv[1]=="read"
    records=receive(root,"read",cases,tasks,write=first)
    if first:
        issued=issue_judges(root,"judge",cases,meta,tasks,records,516121402)
        print({name:len(read(root/"private/judge"/name/"cases.json")) for name in issued["inputs"]})
    else:
        require(read(root/"checks/receipt-read.json")["time"]<=read(root/"checks/issued-judge.json")["time"],
                "premature judgment")
        print(len(receive(root,"judge",cases,tasks,records,write=True)),"judged")
