"""Disjoint-article control. Multiple requests share one supplied pool, across all roles."""
from pathlib import Path
from collections import Counter,defaultdict
from random import Random
from hashlib import sha256
import sys
import os

import author
import swap_author
import extra
import frames
import hotpot
import grounded
from singletons import standalone
from public_sample import as_bytes,write_once,sha,require,stamp,inspect_book
from collect import read,audited

TOPICS={"P54":48,"P39":48,"P108":32,"P69":16}


def prior(root,rows):
    seen=hotpot.known(root)
    previous,_=grounded.choose(rows)
    for i,_,x in previous:
        seen.update(resources(x,rows[i]["link"]))
    for c in read(root/"private/hotpot/private/iirc/canonical.json").values():
        seen.update(hotpot.fields(dict(question=c["question"],pool=[(p["title"],p["body"])
                                                                   for p in c["pool"].values()])))
    return seen


def resources(x,key):
    return {hotpot.compact("link",key),hotpot.compact("title",x["title"]),
            *(hotpot.compact("body",s) for s in x["pool"])}


def draw(root):
    data=read(extra.verified(root,"time.train.json"))
    previous=prior(root,data)
    participants=set()
    chosen=[]
    tally={}
    for j,(topic,count) in enumerate(TOPICS.items()):
        keys=[i for i,r in enumerate(data) if r["type"]==topic]
        Random(51615701+j).shuffle(keys)
        metrics=Counter(released=len(keys))
        for i in keys:
            entry=data[i]
            z=grounded.section(entry)
            if not z or len(z["pool"])<4:
                continue
            occurrence=Counter(v for para in z["pool"] for v in author.years(para))
            if sum(n>=2 for n in occurrence.values())<2:
                continue
            metrics["format"]+=1
            attr=resources(z,entry["link"])
            if not previous.isdisjoint(attr):
                metrics["past"]+=1
                continue
            metrics["available"]+=1
            if metrics["issued"]<count and attr.isdisjoint(participants):
                participants.update(attr)
                chosen.append((i,topic,z))
                metrics["issued"]+=1
        require(metrics["issued"]==count,"insufficient supply")
        tally[topic]=metrics
    rng=Random(51615705)
    rng.shuffle(chosen)
    rows,idx=[],{}
    for i,t,d in chosen:
        name=f"{rng.getrandbits(96):024x}"
        require(name not in idx,"alias collision")
        idx[name]=dict(index=i,category=t)
        rows.append(dict(d,id=name))
    return rows,idx,dict(groups=tally,past=frames.key(sorted(previous)))


def visible(docs,families):
    require(set(docs)==set(families),"incomplete batch")
    cases,sel={},{}
    for k,r in families.items():
        if "skip" in r:
            continue
        needed={u[a]["quote"][0] for u in r["requests"] for a in ("a","b")}
        pool={f"d{i:02}":dict(title=docs[k]["title"],body=v) for i,v in enumerate(docs[k]["pool"],1)}
        rng=Random(int(sha256(("family-order-v1/"+k).encode()).hexdigest(),16))
        spare=sorted(set(pool)-needed)
        rng.shuffle(spare)
        use=sorted(needed)+spare[:max(0,4-len(needed))]
        rng.shuffle(use)
        require(4<=len(use)<=6 and needed<=set(use)<=set(pool),"missing original")
        for j,u in enumerate(r["requests"]):
            name=k+"."+str(j)
            cases[name]=dict(id=name,question=u["question"],steps=u["steps"],pool={p:pool[p] for p in use})
            sel[name]=use[:4]
    return cases,sel


def decks(cases,seed,cap):
    singles,idx=standalone(cases,seed,1)
    groups=defaultdict(list)
    for (c,) in singles:
        groups[idx[c["id"]]["k"].split(".")[0]].append(c)
    n=max((len(cases)+cap-1)//cap,max(map(len,groups.values()),default=0))
    result=[[] for _ in range(n)]
    rng=Random(seed+771)
    start=0
    for v in groups.values():
        for c in v:
            result[start%n].append(c)
            start+=1
    for packet in result:
        rng.shuffle(packet)
        require(len(packet)<=cap,"bad capacity")
    inspect_book(cases,result,idx)
    return result,idx


def inputs(root,items):
    return {"author.py":Path(author.__file__).read_bytes(),
            "swap_author.py":Path(swap_author.__file__).read_bytes(),"articles.json":as_bytes(items),
            "instructions.md":(root/"protocol/swap-author.md").read_bytes()}


def issue(root):
    full,idx,frame=draw(root)
    base=root/"private/swaps"
    base.mkdir(mode=0o700)
    log=dict(design=frame,mapping=write_once(base/"index.json",as_bytes(idx)),inputs={})
    for i in range(0,len(full),6):
        folder=base/f"w{i//6+1:02d}"
        folder.mkdir(mode=0o700)
        log["inputs"][folder.name]={f:write_once(folder/f,b) for f,b in inputs(root,full[i:i+6]).items()}
    audited(root/"checks/issue-swaps.json",dict(log,ready=stamp()),True)
    print(frame["groups"],"packets",len(log["inputs"]))


def inspect(folder,docs,head,ready):
    attempts=sorted((folder/"attempts").glob("*.raw"))
    require(attempts and len(attempts)==len(list((folder/"attempts").glob("*.json"))),"attempt drift")
    ledger=[]
    seen={}
    changed=set()
    last=ready
    for n,p in enumerate(attempts,1):
        raw=p.read_bytes()
        header=read(p.with_suffix(".json"))
        op=header["operation"]
        require(header["digest"]==sha(raw) and p.stem==f"{n:03d}" and header["stamp"]>=last
                and op in ("check","seal"),"edited chronology")
        last=header["stamp"]
        try:
            parsed=swap_author.parse(docs,raw,op=="check")
        except ValueError as exc:
            require(str(exc)==header.get("error"),"mismatched error")
        else:
            require(len(parsed)==header["rows"] and not header.get("error") and
                    (op!="seal" or n==len(attempts)),"incorrect check")
            for item in parsed:
                k=item["id"]
                if seen.setdefault(k,item)!=item:
                    changed.add(k)
        ledger.append(header)
    require(op=="seal" and not header.get("error") and raw==(folder/"work.json").read_bytes() and
            (folder/"sealed.json").read_bytes()==author.encoded(parsed) and
            sha(author.encoded(parsed))==head,"seal drift")
    return parsed,dict(head=head,sealed=last,ledger=frames.key(ledger),attempts=len(ledger),
                       errors=sum("error" in r for r in ledger),changed_valid=len(changed))


def receive(root,capture=False):
    full,idx,frame=draw(root)
    base=root/"private/swaps"
    issued=read(root/"checks/issue-swaps.json")
    heads=read(root/"checks/swaps-delivery.json")
    require(issued["mapping"]==sha(as_bytes(idx))==sha((base/"index.json").read_bytes()) and
            set(heads)==set(issued["inputs"]) and issued["design"]==frame,"changed issue")
    families,receipts={},{}
    tally=defaultdict(Counter)
    for i in range(0,len(full),6):
        folder=base/f"w{i//6+1:02d}"
        batch=full[i:i+6]
        data=inputs(root,batch)
        require({k:sha(v) for k,v in data.items()}==issued["inputs"][folder.name] and
                all((folder/k).read_bytes()==v for k,v in data.items()),"materials changed")
        rows,receipts[folder.name]=inspect(folder,batch,heads[folder.name],issued["ready"])
        for z in rows:
            k=z["id"]
            require(k not in families,"repeat")
            families[k]=z
            size=len(z.get("requests",[]))
            for g in ("all",idx[k]["category"]):
                tally[g]["attempted"]+=1
                tally[g][f"m{size}"]+=1
                tally[g]["requests"]+=size
    docs={r["id"]:r for r in full}
    cases,sel=visible(docs,families)
    log=dict(receipts=receipts,groups=tally,links=frames.key(families),pool=frames.key(cases),selection=frames.key(sel))
    for f,x in (("families",families),("canonical",cases),("chosen",sel)):
        audited(base/(f+".json"),x,capture)
    audited(root/"checks/swaps-receipts.json",log,capture)
    return cases,sel,log


if __name__=="__main__":
    root=Path(os.environ["P516_SUPPLY"])
    if sys.argv[1:]==["issue"]:
        issue(root)
    else:
        print(receive(root,sys.argv[1:]==["receive"])[-1]["groups"])
