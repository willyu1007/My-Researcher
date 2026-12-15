"""Prospective review of untouched questions on heterogeneous source sets."""
from collections import Counter
from itertools import product
from pathlib import Path
from random import Random
import os
import sys

import hybrid
import hybrid_frame
import iirc_register
import mapping
import frames
from public_sample import require,write_once
from collect import read,audited
from iirc_frame import role
from measures import decision_pair

DIGEST="16c531e46108097f8ed93cc63e216a5ad0a35d895a5e544cd513f98aedf2cfb3"


def draw(questions,idx,tables,quota=(84,60)):
    require(len(set(idx))==len(idx),"repeated index")
    results=[]
    groups={}
    for i,(key,n) in enumerate(zip(("cue","other"),quota,strict=True)):
        items=[j for j in sorted(idx) if role(questions[j][1])==key]
        groups[key]=dict(N=len(items),n=n,pi=n/len(items))
        for j in Random(51615801+i).sample(items,n):
            k,q=questions[j]
            results.append(dict(i=j,title=tables[k]["title"],question=q,stratum=key))
    require(sum(g["N"] for g in groups.values())==len(idx),"wrong sample frame")
    return results,groups


def cross(record):
    paths=set()
    for seq in product(*(r["accepted"] for r in record["steps"])):
        if {r[0]=="a01" for w in seq for r in w["refs"]}=={False,True}:
            paths.add(tuple(tuple(w["pins"]["value"]) for w in seq))
    return paths


def inspect(a,b):
    x,y=map(cross,(a,b))
    def rivals(row):
        return [(j,tuple(w["pins"]["value"]),any(z[0]=="a01" for z in w["refs"]))
                for j,t in enumerate(row["steps"]) for w in t["incompatible"]]
    r,t=map(rivals,(a,b))
    q=decision_pair(a,b,"Q")[0]
    table=lambda pairs:{(j,k) for j,k,z in pairs if z}
    common={v[:2] for v in r}&{v[:2] for v in t}
    return dict(both_cross=bool(x and y),same_cross=bool(x&y),Q_same_cross=q and bool(x&y),
                Q_same_cross_rival=q and bool(x&y) and bool(common),
                Q_table_rival=q and bool(table(r)&table(t)),rival_table=bool(table(r) and table(t)),
                only_table_rivals=bool(q and r and t and all(v[-1] for v in r+t)),
                tables_in_rivals=sum(v[-1] for v in r+t),rivals=len(r+t))


def screen(root,capture):
    base=root/"private/hybrid"
    cert=read(base/"cert-9.json")
    require(frames.key(cert)==DIGEST,"wrong index")
    qs,texts,tables=hybrid.load(root)
    sample,stats=draw(qs,cert["chosen"],tables)
    require([stats[k]["N"] for k in ("cue","other")]==[2386,1748],"wrong strata")
    if capture:
        for p in ("private","checks","protocol"):
            (base/p).mkdir(mode=0o700)
    for name in ("map.md","map-check.md","instructions.md"):
        body=(root/"protocol"/name).read_text()
        if name=="instructions.md":
            body=body.replace("Record all clear rivals,","For prose record all clear rivals,")
            body+="\n"+(root/"protocol/table-instructions.md").read_text()
        path=base/"protocol"/name
        if capture:
            write_once(path,body.encode())
        require(path.read_text()==body,"instructions drift")
    prior=hybrid_frame.past(root)
    pools={}
    for t in sample:
        i=t["i"]
        key,q=qs[i]
        r=hybrid_frame.release(tables[key],texts[key],i,q,9)
        ids=hybrid_frame.seen(r)
        require(prior.isdisjoint(ids) and not any(hybrid_frame.SAFETY.search(z) for z,s in r["pool"]),
                "dependency check")
        prior.update(ids)
        pools[f"p{i:04d}"]={f"a{j:02d}":dict(title=z,body=s) for j,(z,s) in enumerate(r["pool"],1)}
    audited(base/"private/visible.json",pools,capture)
    audited(base/"private/iirc-draw.json",sample,capture)
    audited(base/"checks/iirc-draw.json",dict(strata=stats,sample=frames.key(sample),
            instrument="HybridQA",pools=frames.key(pools),index=DIGEST),capture)
    if capture:
        mapping.issue(base,"propose")


def register(root,capture):
    base=root/"private/hybrid"
    kept=mapping.kept(base,capture)
    pools=read(base/"private/visible.json")
    require(frames.key(pools)==read(base/"checks/iirc-draw.json")["pools"],"changed source display")
    cases={k:dict(id=k,question=r["question"],steps=r["steps"],pool=pools[k]) for k,r in kept.items()}
    audited(base/"private/iirc/canonical.json",cases,capture)
    audited(base/"checks/iirc-pool.json",dict(pool=frames.key(cases),instrument="HybridQA",contexts=len(cases)),capture)
    if capture:
        iirc_register.issue(base)


def finish(root,capture):
    base=root/"private/hybrid"
    cases,(a,b),stats=iirc_register.receive(base,capture)
    tags=mapping.examples(base,"propose")
    table={t:Counter() for t in ("cue","other","all")}
    for k in cases:
        values=inspect(a[k],b[k])
        for s in ("all",tags[k]["stratum"]):
            table[s].update(values)
    log=dict(stats,flow=read(base/"checks/iirc-map-flow.json"),frame=DIGEST,usage=table,
             sample=read(base/"checks/iirc-draw.json"))
    audited(root/"checks/hybrid-results.json",log,capture)
    print(stats["strata"],stats["conditional_screen_count_interval"],table["all"])


if __name__=="__main__":
    root=Path(os.environ["P516_SUPPLY"])
    stage=sys.argv[1]
    d=root/"private/hybrid"
    if stage=="draw":
        screen(root,True)
    elif stage=="review":
        results=mapping.receive(d,"propose",True)
        print(Counter("skip" if "skip" in x else "pair" for x in results.values()))
        mapping.issue(d,"review")
    elif stage=="register":
        votes=mapping.receive(d,"review",True)
        print(Counter(x["vote"] for x in votes.values()))
        register(root,True)
    elif stage=="receive":
        finish(root,True)
    elif stage=="verify":
        screen(root,False)
        register(root,False)
        finish(root,False)
    else:
        raise ValueError("unknown action")
