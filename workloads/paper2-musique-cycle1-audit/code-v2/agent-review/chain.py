"""Verify a model submission or a committed group. No human attestation."""
from pathlib import Path
from datetime import datetime,timezone
import json
import reader
from layout import digest,require,complete,STAGES,ALLOC

def now():
    return datetime.now(timezone.utc).isoformat()

def inputs(src):
    return {p.name:digest(p.read_bytes()) for p in sorted(src.iterdir())
            if p.is_file() and p.name not in ("return.jsonl","work.txt")}

def jsonl(rows):
    return "".join(reader.compact(r)+"\n" for r in rows).encode()

def inspect(src,pins):
    require(inputs(src)==pins,"changed packet")
    raw=(src/"return.jsonl").read_bytes()
    cases=json.loads((src/"cases.json").read_bytes())
    compare=json.loads((src/"comparison.json").read_bytes()) if "comparison.json" in pins else None
    steps=sorted((src/"attempts").glob("*.txt"))
    require(steps and len(steps)==len(list((src/"attempts").glob("*.json"))),"absent checks")
    events=[]
    for i,path in enumerate(steps,1):
        meta=json.loads(path.with_suffix(".json").read_bytes())
        draft=path.read_bytes()
        require(path.stem==f"{i:04d}" and meta["sha256"]==digest(draft),"changed attempt")
        require(meta["operation"] in ("seal","check"),"unknown attempt")
        try:
            items=reader.parse(cases,draft.decode(),partial=meta["operation"]=="check",comparison=compare)
        except ValueError as e:
            require(str(e)==meta.get("error"),"changed error")
        else:
            require(not meta.get("error") and meta["valid_rows"]==len(items),"changed checked count")
            if meta["operation"]=="seal":
                require(i==len(steps),"earlier seal")
        events.append(meta)
    require(events[-1]["operation"]=="seal" and not events[-1].get("error"),"not sealed")
    require((src/"work.txt").read_bytes()==draft and raw==jsonl(items),"change after seal")
    return dict(records=items,sha256=digest(raw),inputs=pins,attempts=len(steps),
                blocked_checks=sum("error" in x for x in events),edits=len({x["sha256"] for x in events})-1,
                first_checked=events[0]["time"],sealed=events[-1]["time"],
                event_hash=digest(jsonl(events)))

def disclose(plan,records):
    want=set(plan["rows"])
    require(set(records)==set(STAGES) and all(set(t)==want for t in records.values()),"incomplete readings")
    fingerprints=set()
    for role,rows in records.items():
        require(all(v["id"]==k for k,v in rows.items()),"record identity mismatch")
        fingerprints.add(digest(jsonl(rows[k] for k in sorted(rows))))
    require(len(fingerprints)==3,"complete sheet repeated, check authorship")
    both={}
    for k,r in plan["rows"].items():
        a,b=records["a"][k],records["b"][k]
        if r["swap"]:
            a,b=b,a
        both[k]=dict(id=k,self=records["j"][k],A=a,B=b)
    return both

def hashes(root,paths):
    import os
    return {os.path.relpath(p,root):digest(p.read_bytes()) for p in sorted(paths)}

def verify(root,lock):
    require(bool(lock),"empty manifest")
    for path,h in lock.items():
        require(digest((root/path).read_bytes())==h,"changed material "+path)

def write(p,obj):
    return reader.save(p,(json.dumps(obj,ensure_ascii=False,sort_keys=True,indent=2,allow_nan=False)+"\n").encode())
