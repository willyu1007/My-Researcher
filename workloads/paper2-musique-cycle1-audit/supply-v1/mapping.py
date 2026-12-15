"""Two sealed, answer-free stages on untouched human IIRC training questions."""
from pathlib import Path
from random import Random
import os
import sys
from collections import Counter
import frames
import mapper
from public_sample import as_bytes, write_once, stamp, sha, require
from collect import read, audited

STAGES={"propose":("p",51615203,"map.md"),"review":("v",51615204,"map-check.md")}


def make_decks(examples,stage):
    rng=Random(STAGES[stage][1])
    keys=sorted(examples)
    rng.shuffle(keys)
    views,lookup=[],{}
    for k in keys:
        row=examples[k]
        alias=f"{rng.getrandbits(96):024x}"
        view=dict(id=alias,question=row["question"],title=row["title"])
        if stage=="review":
            view["map"]={n:v for n,v in row["map"].items() if n!="why"}
        views.append(view)
        lookup[alias]=k
    require(len(lookup)==len(keys),"id collision")
    return [views[i:i+12] for i in range(0,len(views),12)],lookup


def examples(root,stage):
    chosen=read(root/"private/iirc-draw.json")
    require(frames.key(chosen)==read(root/"checks/iirc-draw.json")["sample"],"changed draw")
    ex={f"p{item['i']:04d}":item for item in chosen}
    if stage=="review":
        proposals=receive(root,"propose")
        return {k:dict(ex[k],map=r) for k,r in proposals.items() if "skip" not in r}
    return ex


def issue(root,stage):
    source=examples(root,stage)
    book,ids=make_decks(source,stage)
    base=root/"private/iirc"/stage
    base.mkdir(mode=0o700,parents=True)
    prefix,seed,protocol=STAGES[stage]
    mapping=write_once(base/"index.json",as_bytes(ids))
    log=dict(inputs={},mapping=mapping,source=frames.key(source),seed=seed)
    for j,batch in enumerate(book,1):
        p=base/f"{prefix}{j:02d}"
        p.mkdir(mode=0o700)
        files={"task.json":as_bytes(dict(stage=stage,rows=batch)),
               "instructions.md":(root/"protocol"/protocol).read_bytes(),
               "mapper.py":Path(mapper.__file__).read_bytes()}
        log["inputs"][p.name]={n:write_once(p/n,data) for n,data in files.items()}
    frames.save(root/f"checks/issue-{stage}.json",dict(**log,ready=stamp()))
    print(stage,len(ids),"questions",len(book),"packets")


def receive(root,stage,capture=False):
    prefix,seed,protocol=STAGES[stage]
    base=root/"private/iirc"/stage
    source=examples(root,stage)
    book,ids=make_decks(source,stage)
    heads=read(root/f"checks/{stage}-delivery.json")
    log=read(root/f"checks/issue-{stage}.json")
    require(sha((base/"index.json").read_bytes())==log["mapping"] and read(base/"index.json")==ids
            and seed==log["seed"] and log["source"]==frames.key(source),"wrong map")
    require(set(heads)==set(log["inputs"]) and len(heads)==len(book),"absent packet")
    if stage=="review":
        require(max(r["sealed"] for r in read(root/"checks/propose-receipts.json").values())<=log["ready"],
                "review issued too early")
    out,receipt={},{}
    for j,batch in enumerate(book,1):
        p=base/f"{prefix}{j:02d}"
        require(read(p/"task.json")==dict(stage=stage,rows=batch) and
                (p/"mapper.py").read_bytes()==Path(mapper.__file__).read_bytes() and
                (p/"instructions.md").read_bytes()==(root/"protocol"/protocol).read_bytes(),"task drift")
        require(all(sha((p/name).read_bytes())==v for name,v in log["inputs"][p.name].items()),"pin drift")
        steps=sorted((p/"attempts").glob("*.raw"))
        require(steps and len(steps)==len(list((p/"attempts").glob("*.json"))),"missing draft")
        witness=[]
        for number,f in enumerate(steps,1):
            data=f.read_bytes()
            meta=read(f.with_suffix(".json"))
            require(meta["sha"]==sha(data) and meta["time"]>=log["ready"] and f.stem==f"{number:03d}"
                    and meta["cmd"] in ("check","seal"),"attempt drift")
            try:
                rows=mapper.parse(stage,data,len(batch))
            except ValueError as e:
                require(str(e)==meta.get("error"),"wrong error")
            else:
                require(meta.get("n")==len(rows) and not meta.get("error") and
                        (meta["cmd"]!="seal" or number==len(steps)),"attempt changed")
            witness.append(meta)
        require(meta["cmd"]=="seal" and not meta.get("error") and data==(p/"work.json").read_bytes()==
                (p/"sealed.json").read_bytes() and heads[p.name]==sha(data),"not sealed")
        receipt[p.name]=dict(sealed=meta["time"],digest=sha(data),attempts=len(witness),ledger=frames.key(witness),
                             errors=sum("error" in x for x in witness))
        for view,row in zip(batch,rows,strict=True):
            out[ids[view["id"]]]=row
    require(set(source)==set(out),"wrong join")
    audited(root/f"checks/{stage}-receipts.json",receipt,capture)
    audited(base/"complete.json",out,capture)
    return out


def kept(root,capture=False):
    facts=examples(root,"propose")
    maps=receive(root,"propose")
    votes=receive(root,"review")
    approved={}
    counts={}
    for k,r in facts.items():
        summary=counts.setdefault(r["stratum"],Counter())
        summary["attempted"]+=1
        if "skip" in maps[k]:
            summary["skip"]+=1
            continue
        v=votes[k]["vote"]
        summary[v]+=1
        if v=="V":
            approved[k]=dict(r,steps=maps[k]["steps"])
    audited(root/"checks/iirc-map-flow.json",counts,capture)
    audited(root/"private/iirc/kept.json",approved,capture)
    return approved


if __name__=="__main__":
    root=Path(os.environ["P516_SUPPLY"])
    stage,action=sys.argv[1:]
    if action=="issue":
        issue(root,stage)
    elif stage=="kept":
        print(len(kept(root,action=="receive")))
    else:
        received=receive(root,stage,action=="receive")
        print(Counter(r.get("vote","skip" if "skip" in r else "proposed") for r in received.values()))
