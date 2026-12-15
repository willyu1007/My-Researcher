"""Nonpaired independent factual audits with extractive roles and a hidden per-step key."""
from collections import Counter
from random import Random
from pathlib import Path
import os
import sys

import kits
import worlds
import frames
from collect import read, audited, verify_claims
from evaluate import mask_claims
from measures import agreement
from public_sample import READER, sha, require, stamp, inspect_book, remap, as_bytes, write_once

READERS={"lapis":51615127,"mint":51615128}


def standalone(cases,seed,cap):
    rng=Random(seed)
    seq=sorted(cases)
    rng.shuffle(seq)
    views,lookup=[],{}
    for k in seq:
        c=cases[k]
        names=sorted(c["pool"])
        rng.shuffle(names)
        to_source={f"p{i:02}":p for i,p in enumerate(names,1)}
        alias=f"{rng.getrandbits(96):024x}"
        v=remap(c,alias,{p:a for a,p in to_source.items()})
        v["pool"]={p:v["pool"][p] for p in sorted(v["pool"])}
        views.append(v)
        lookup[alias]=dict(k=k,names=to_source)
    return [views[start:start+cap] for start in range(0,len(seq),cap)],lookup


def program(grammars):
    seq=sorted(f for f,d in grammars.items() if "skip" not in d["kit"])
    Random(51615126).shuffle(seq)
    cases,raw,truth={},{},{}
    for i,f in enumerate(seq):
        source=grammars[f]
        w=worlds.build_world(source["kit"],worlds.selection(f))
        t={e["kind"]:e for e in w["trials"]}
        trial=(("direct","paraphrase")[(i//2)%2] if i%2==0 else
               worlds.NEGATIVE[(i//2)%len(worlds.NEGATIVE)])
        rows=([t[trial],t["abstain"]] if trial=="bad_bridge" else
              [t["bad_bridge"] if trial=="predecessor" else t["link"],t[trial]])
        tag=f.replace(".","_")
        cases[tag]=dict(w["case"],id=tag)
        raw[tag]=[dict(claim=r["claim"]) if r["claim"] else {} for r in rows]
        truth[tag]=dict(kind=trial,intended=[r["target"] for r in rows],split=source["split"])
    return cases,raw,truth


def issue_check(root,cases,raw,roles,name,cap=8,rubric="examiner.md",*,packager=standalone):
    base=root/"private"/name
    base.mkdir(mode=0o700)
    instructions=(root/"protocol"/rubric).read_bytes()
    log=dict(frozen=frames.key(cases,raw),cap=cap,roles={},instructions=sha(instructions))
    for role,seed in roles.items():
        book,idx=packager(cases,seed,cap)
        inspect_book(cases,book,idx)
        digest=write_once(base/f"{role}.json",as_bytes(idx))
        pins={}
        for i,batch in enumerate(book,1):
            p=base/(role[0]+f"{i:02d}")
            p.mkdir(mode=0o700)
            claims=[mask_claims(c,idx,raw) for c in batch]
            pins[p.name]={file:write_once(p/file,data) for file,data in {
                "cases.json":as_bytes(batch),"claims.json":as_bytes(claims),"instructions.md":instructions,
                "reader.py":READER.read_bytes(),"verify_claims.py":Path(verify_claims.__file__).read_bytes()
                }.items()}
        log["roles"][role]=dict(inputs=pins,mapping=digest,seed=seed)
    frames.save(root/f"checks/issue-{name}.json",dict(**log,ready=stamp()))
    print("cases",len(cases),"packets per role",len(pins))


def collect_check(root,cases,raw,roles,name,capture=False,rubric="examiner.md",*,packager=standalone):
    base=root/"private"/name
    log=read(root/f"checks/issue-{name}.json")
    heads=read(root/f"checks/{name}-delivery.json")
    require(set(heads)=={k for r in log["roles"].values() for k in r["inputs"]},"incorrect packet count")
    require(log["frozen"]==frames.key(cases,raw) and log["instructions"]==
            sha((root/"protocol"/rubric).read_bytes()),"changed candidates")
    tables,receipts=[],{}
    for role,seed in roles.items():
        book,idx=packager(cases,seed,log["cap"])
        inspect_book(cases,book,idx)
        config=log["roles"][role]
        require(read(base/f"{role}.json")==idx and config["mapping"]==sha(as_bytes(idx))
                and config["seed"]==seed,"changed blinding")
        table={}
        for i,batch in enumerate(book,1):
            p=base/(role[0]+f"{i:02d}")
            pins=config["inputs"][p.name]
            require(read(p/"cases.json")==batch and read(p/"claims.json")==
                    [mask_claims(c,idx,raw) for c in batch],"wrong blinding")
            require(pins["instructions.md"]==log["instructions"] and pins["reader.py"]==sha(READER.read_bytes())
                    and pins["verify_claims.py"]==sha(Path(verify_claims.__file__).read_bytes()),"wrong rules")
            seal=verify_claims.inspect(p,pins)
            require(seal["sha256"]==heads[p.name] and log["ready"]<=seal["first_checked"]<=seal["sealed"],
                    "not the issued return")
            for row,c in zip(seal.pop("records"),batch,strict=True):
                k=idx[c["id"]]["k"]
                require(row["id"]==c["id"] and k not in table,"claim mixup")
                table[k]=dict(row,id=k)
            receipts[p.name]=seal
        require(set(table)==set(cases),"missing claims")
        tables.append(table)
        audited(base/f"votes-{role}.json",table,capture)
    audited(root/f"checks/{name}-receipt.json",receipts,capture)
    return tables


def audit_counts(truth,a,b):
    out={}
    for layer in ("all","train","stress"):
        stats=dict(omitted=0,intended_negative=Counter(),intended_positive=Counter(),votes=Counter(),detail={})
        ballots=[]
        for k,info in truth.items():
            if layer!="all" and info["split"]!=layer:
                continue
            for j,(expected,l,r) in enumerate(zip(info["intended"],a[k]["votes"],b[k]["votes"],strict=True)):
                if expected is None:
                    require(l==r=="-","vote on absence")
                    stats["omitted"]+=1
                    continue
                stats["votes"][l+r]+=1
                ballots.append((l=="V",r=="V",1))
                supported=l==r=="V"
                rejected=l in "LFX" and r in "LFX"
                outcome=("supported" if supported else "rejected" if rejected else "unresolved")
                bucket="intended_positive" if expected else "intended_negative"
                stats[bucket][outcome]+=1
                name=info["kind"] if j else "bridge" if expected else "wrong_bridge"
                stats["detail"].setdefault(name,Counter())[outcome]+=1
        out[layer]=dict(stats,agreement=agreement(ballots))
    return out


if __name__=="__main__":
    root=Path(os.environ["P516_SUPPLY"])
    cases,raw,truth=program(kits.completed(root))
    if sys.argv[1:]==["stage"]:
        issue_check(root,cases,raw,READERS,"intent-review")
    else:
        capture=sys.argv[1:]==["receive"]
        votes=collect_check(root,cases,raw,READERS,"intent-review",capture)
        totals=audit_counts(truth,*votes)
        audited(root/"checks/intent-review.json",totals,capture)
        print(totals["all"])
