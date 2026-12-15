"""Single-context IIRC registration, upstream map losses and conditional yield."""
from collections import Counter
from fractions import Fraction
from pathlib import Path
import os
import sys

import mapping
import frames
from public_sample import sha,require,write_once,as_bytes,READER,stamp,inspect_book,remap
from singletons import standalone
from measures import agreement,decision_pair,hypergeom,verify_locations
from collect import read,audited,chain

REGISTERS={"north":51615205,"ocean":51615206}


def assess(draw,population,first,second):
    require(set(first)==set(second)<=set(draw),"missing registry")
    n=sum(t["N"] for t in population.values())
    weights={k:Fraction(t["N"],t["n"]) for k,t in population.items() if t["n"]}
    stats={k:Counter(N=m["N"],n=m["n"]) for k,m in population.items()}
    votes=dict(C=[],Q=[])
    tables=Counter()
    for k,v in draw.items():
        layer=v["stratum"]
        s=stats[layer]
        if k not in first:
            s["failed_map"]+=1
            continue
        s["screened"]+=1
        a,b=first[k],second[k]
        tables[a["tier"]+"|"+b["tier"]]+=1
        for typ in ("C","Q"):
            lo,hi=decision_pair(a,b,typ)
            s[typ+"_both"]+=int(lo)
            s[typ+"_possible"]+=int(hi)
            votes[typ].append((decision_pair(a,a,typ)[0],decision_pair(b,b,typ)[0],weights[layer]))
        def overlap(j,name):
            p,q=(set(tuple(z["pins"]["value"]) for z in t["steps"][j][name]) for t in (a,b))
            return bool(p&q)
        h=len(a["steps"])
        c=all(overlap(i,"accepted") for i in range(h))
        s["C_agree_occurrence"]+=int(c and decision_pair(a,b,"C")[0])
        s["Q_agree_occurrence"]+=int(c and decision_pair(a,b,"Q")[0] and
                                     any(overlap(i,"incompatible") for i in range(h)))
    narrow=broad=0
    for st in stats.values():
        narrow+=hypergeom(st["N"],st["n"],st["Q_both"])[0]
        broad+=hypergeom(st["N"],st["n"],st["Q_possible"])[1]
    rates={name:float(sum(weights[k]*stats[k][name] for k in weights)/n)
           for name in ("C_both","Q_both","Q_possible","Q_agree_occurrence","screened")}
    ag={k:dict(raw=agreement((a,b,1) for a,b,w in v),adjusted=agreement(v)) for k,v in votes.items()}
    return dict(attempted=len(draw),screened=len(first),strata=stats,screen_rates=rates,
                agreement=ag,table=tables,conditional_screen_count_interval=[narrow,broad])


def canonical(root):
    cases=read(root/"private/iirc/canonical.json")
    require(frames.key(cases)==read(root/"checks/iirc-pool.json")["pool"],"pool mismatch")
    return cases


def issue(root):
    cases=canonical(root)
    base=root/"private/iirc/register"
    base.mkdir(mode=0o700)
    rubric=(root/"protocol/instructions.md").read_bytes()
    info={}
    for role,seed in REGISTERS.items():
        book,idx=standalone(cases,seed,8)
        inspect_book(cases,book,idx)
        digest=write_once(base/f"{role}.json",as_bytes(idx))
        inputs={}
        for i,batch in enumerate(book,1):
            p=base/(role[0]+f"{i:02d}")
            p.mkdir(mode=0o700)
            inputs[p.name]={n:write_once(p/n,data) for n,data in {
                "cases.json":as_bytes(batch),"reader.py":READER.read_bytes(),"instructions.md":rubric}.items()}
        info[role]=dict(seed=seed,mapping=digest,inputs=inputs)
    frames.save(root/"checks/issue-iirc-register.json",dict(roles=info,ready=stamp(),cases=frames.key(cases)))
    print("cases",len(cases),"per role",len(info["north"]["inputs"]))


def receive(root,capture=False):
    base=root/"private/iirc/register"
    cases=canonical(root)
    issued=read(root/"checks/issue-iirc-register.json")
    heads=read(root/"checks/iirc-register-delivery.json")
    require(issued["cases"]==frames.key(cases) and
            set(heads)=={p for d in issued["roles"].values() for p in d["inputs"]},"packet mismatch")
    require(max(v["sealed"] for v in read(root/"checks/review-receipts.json").values())<=issued["ready"],
            "premature book")
    logs={}
    tables=[]
    for role,seed in REGISTERS.items():
        book,idx=standalone(cases,seed,8)
        inspect_book(cases,book,idx)
        spec=issued["roles"][role]
        require(read(base/f"{role}.json")==idx and spec["mapping"]==sha(as_bytes(idx))
                and spec["seed"]==seed,"wrong links")
        out={}
        counts=Counter()
        for i,batch in enumerate(book,1):
            p=base/(role[0]+f"{i:02d}")
            pins=spec["inputs"][p.name]
            require(read(p/"cases.json")==batch and pins["reader.py"]==sha(READER.read_bytes())
                    and pins["instructions.md"]==sha((root/"protocol/instructions.md").read_bytes()),"edited task")
            seal=chain.inspect(p,pins)
            require(seal["sha256"]==heads[p.name] and issued["ready"]<=seal["first_checked"]<=seal["sealed"],
                    "incorrect delivery")
            for c,row in zip(batch,seal.pop("records"),strict=True):
                k=idx[c["id"]]["k"]
                require(k not in out and row["id"]==c["id"],"misaligned")
                out[k]=remap(row,k,idx[c["id"]]["names"])
                refs,num=verify_locations(cases[k],out[k])
                counts["locators"]+=refs
                counts["steps_with_locators"]+=num
            logs[p.name]=seal
        logs[role]=counts
        require(set(out)==set(cases),"unreviewed")
        audited(base/f"register-{role}.json",out,capture)
        tables.append(out)
    audited(root/"checks/iirc-register-receipt.json",logs,capture)
    stats=assess(mapping.examples(root,"propose"),read(root/"checks/iirc-draw.json")["strata"],*tables)
    audited(root/"checks/iirc-register-metrics.json",stats,capture)
    return cases,tables,stats


if __name__=="__main__":
    root=Path(os.environ["P516_SUPPLY"])
    if sys.argv[1:]==["stage"]:
        issue(root)
    else:
        vals=receive(root,sys.argv[1:]==["receive"])[2]
        print(vals["strata"],vals["agreement"]["Q"])
