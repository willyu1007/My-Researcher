"""Isolated authors, order-only readers, and an independent dual source check."""
from pathlib import Path
from random import Random
from math import ceil
from collections import Counter
import os,sys

import year_form
import year_words as w
import year_check
import frames
from collect import read,audited
from public_sample import require,as_bytes,write_once,sha,stamp

TONES=("brief reference desk","plain general English","school calendar","sports almanac",
       "historical archive","newsroom","informal explanation","formal description",
       "library catalog","museum guide","editor's note","introductory exercise",
       "reversed perspective","concise user request","biographical note","compact instruction")
SIZES={"nq":32,"tab":96}


def corpora(root):
    for tag,name,note in (("nq","annual","annual"),("tab","tab","tabel")):
        src=read(root/f"private/{name}/sequences.json")
        index=read(root/f"checks/{note}.json")
        other=read(root/f"checks/{note}-check.json")
        require(frames.key(src)==w.PINS[tag]==index["records"]==other.get("pin",other.get("input")),
                "stale source")
        yield tag,src


def phrases(authors):
    plan={}; index={}
    for t,role in enumerate("de"):
        rng=Random(51616201+t)
        seq=[(x,n) for x in sorted(authors) for n in w.SETS if type(authors[x][n])==list]
        rng.shuffle(seq)
        require(seq,"no wording produced")
        m=max(4,ceil(len(seq)/4))
        groups=[[] for _ in range(m)]
        for j,(a,k) in enumerate(seq):
            v=list(range(4))
            rng.shuffle(v)
            for h,i in enumerate(v):
                groups[(4*j+h)%m].append([a,k,i])
        rng.shuffle(groups)
        for z,group in enumerate(groups,1):
            rng.shuffle(group)
            require(1<=len(group)<=16 and len({(a,k) for a,k,i in group})==len(group),"cross-exposure")
            p=f"{role}{z:02d}"
            plan[p]=dict(kind="read",texts=[authors[a][k][i] for a,k,i in group])
            index[p]=group
    return plan,index


def draft(tag,r,displacement,seed):
    cfg=w.bind(tag,r)
    rng=Random(seed)
    key=list(range(len(r["rows"])))
    rng.shuffle(key)
    names={f"r{j:02d}":i for j,i in enumerate(key,1)}
    h=year_check.parse(r["header"]["raw"])
    cells={p:year_check.parse(r["rows"][i]["raw"]) for p,i in names.items()}
    s=w.structure(r,cfg)
    proof=dict(idx=names,tag=tag,key=cfg["key"],anchor=s["first"],target=s["adjacent"][displacement],
               delta=displacement)
    item=dict(w.question(r,cfg,w.conditions()[displacement]),rows=cells,header=h,
              year_index=r["year"],field_index=r["col"])
    return item,proof


def location(answer,proof):
    if answer=="?":
        return dict(first=False,last=False,rival=False,open=True)
    a,y,b,name,c,rival=answer
    return dict(first=proof["idx"][a]==proof["anchor"],last=proof["idx"][b]==proof["target"],
                rival=bool(c and proof["idx"][c]!=proof["target"] and name!=rival),open=False)


def draws(root):
    chosen=[]
    for j,(tag,src) in enumerate(corpora(root)):
        valid=sorted((r for r in src if len(r["rows"])>=5),key=lambda x:x["i"])
        chosen.extend((tag,r) for r in Random(51616203+j).sample(valid,SIZES[tag]))
    labels=list(w.DELTAS)*32
    Random(51616205).shuffle(labels)
    plan={}; index={}
    for t,role in enumerate("ab"):
        seed=51616206+t
        rng=Random(seed)
        seq=list(zip(chosen,labels,strict=True))
        rng.shuffle(seq)
        for i in range(0,len(seq),8):
            key=role+f"{i//8+1:02d}"
            views=[draft(tag,r,d,rng.getrandbits(96)) for (tag,r),d in seq[i:i+8]]
            plan[key]=dict(kind="lookup",cases=[d for d,v in views])
            index[key]=[v for d,v in views]
    return plan,index


def inspect(path,task,digest,ready):
    folder=path/"attempts"
    files=sorted(folder.glob("*.raw"))
    require(len(files)>=2 and len(files)==len(list(folder.glob("*.json"))),"missing checks")
    last=ready
    valid=None
    events=[]
    errors=0
    for j,f in enumerate(files,1):
        info=read(f.with_suffix(".json"))
        raw=f.read_bytes()
        require(f.stem==f"{j:03}" and last<=info["time"] and info["digest"]==sha(raw) and
                info["cmd"] in ("check","seal"),"broken chain")
        last=info["time"]
        try:
            year_form.parse(task,raw)
            if info["cmd"]=="seal":
                require(j>1 and files[j-2].read_bytes()==raw,"check this version first")
        except ValueError as e:
            require(str(e)==info.get("error"),"wrong diagnostic")
            errors+=1
        else:
            require("error" not in info and (info["cmd"]!="seal" or j==len(files)),"extra seal")
            if valid is None:
                valid=raw
            require(valid==raw,"edit after passing check")
        events.append(info)
    require(info["cmd"]=="seal" and "error" not in info and
            raw==(path/"sealed.json").read_bytes()==(path/"work.json").read_bytes() and
            digest==sha(raw),"seal mismatch")
    return year_form.parse(task,raw),dict(sealed=last,digest=digest,first=events[0]["time"],
                entries=len(files),errors=errors,history=frames.key(events))


def process(root,stage,mode):
    require(stage in ("author","read","lookup") and mode in ("issue","receive","check"),"stage")
    checks=root/"checks"
    who="year-"+stage
    folder=root/"private"/who
    issue=mode=="issue"
    bind=mode=="receive"
    if stage=="author":
        plan={f"w{i:02}":dict(kind="author",style=t) for i,t in enumerate(TONES,1)}
        idx=TONES
    elif stage=="read":
        offers,_,_=process(root,"author","check")
        plan,idx=phrases(offers)
    else:
        plan,idx=draws(root)
    path=checks/f"issue-{who}.json"
    if issue:
        folder.mkdir(mode=0o700)
    def verify(p,data):
        if issue:
            return write_once(p,data)
        require(p.read_bytes()==data,"changed file "+p.name)
        return sha(data)
    pins={}
    links=verify(folder/"index.json",as_bytes(idx))
    for key,task in plan.items():
        p=folder/key
        if issue:
            p.mkdir(mode=0o700)
        pins[key]={k:verify(p/k,v) for k,v in {"instructions.md":(root/f"protocol/{who}.md").read_bytes(),
                    "task.json":as_bytes(task),"year_form.py":Path(year_form.__file__).read_bytes()}.items()}
    ready=stamp() if issue else read(path)["ready"]
    manifest=dict(ready=ready,inputs=pins,links=links,material=frames.key(plan),code={
                    p.name:sha(p.read_bytes()) for p in [Path(__file__),Path(w.__file__),
                    root/"protocol/conditional-language.md",root/"protocol/conditional-order.md"]})
    audited(path,manifest,issue)
    if stage=="read":
        require(max(r["sealed"] for r in read(checks/"year-author-receipt.json").values())<=ready,"late author")
    if issue:
        print(stage,len(plan),"packets")
        return
    heads=read(checks/f"{who}-delivery.json")
    require(set(heads)==set(plan),"wrong packets")
    results,logs={},{}
    for key,task in plan.items():
        results[key],logs[key]=inspect(folder/key,task,heads[key],ready)
    audited(folder/"returned.json",results,bind)
    audited(checks/f"{who}-receipt.json",logs,bind)
    return results,idx,logs


if __name__=="__main__":
    out=process(Path(os.environ["P516_SUPPLY"]),*sys.argv[1:])
    if out:
        print("packets",len(out[0]),"mechanical exceptions",sum(r["errors"] for r in out[2].values()))
