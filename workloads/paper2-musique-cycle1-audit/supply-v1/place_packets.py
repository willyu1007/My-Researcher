"""Isolated authors. Two blinded panels for each of two fixed local link worlds."""
from collections import Counter
from pathlib import Path
from random import Random
import os,sys,re

import frames,places,reading,place_form
from public_sample import require,write_once,as_bytes,stamp,sha
from collect import read,audited

VOICE=("informal instant message","correction to a memo","formal information request",
       "spreadsheet annotation","archival research note","help-desk conversation",
       "news editor request","data lookup in plain prose")
AIM=("preparing a single cell","correcting a mixing of notes","checking one figure",
     "updating a list","clarifying an ambiguous entry","choosing between two records",
     "writing a short report","reconciling conflicting requests","selecting one figure for a slide",
     "checking an earlier plan","looking up a statistic","dictating a brief reminder")


def writers():
    tasks={}
    cohort={}
    rng=Random(51616419)
    for i in range(96):
        a=f"w{i+1:02}"
        roles=list(range(4))
        rng.shuffle(roles)
        rows=[]
        for k in roles:
            n=["Rivergate town","Oakbrook city"]
            y=["2016","2019"]
            rng.shuffle(n)
            rng.shuffle(y)
            rows.append(dict(places=n,years=y,want=[n[k//2],y[k%2]]))
        tasks[a]=dict(kind="author",voice=VOICE[i%8],scenario=AIM[i//8],tasks=rows)
        cohort[a]="train" if i<32 else "cal" if i<48 else "test"
    return tasks,cohort


def indices(t):
    return t["places"].index(t["want"][0]),t["years"].index(t["want"][1])


def render(q,t,pair,z):
    table={}
    for values,idx,names,chosen in ((t["places"],indices(t)[0],[v["name"] for v in pair],z//2),
                                    (t["years"],indices(t)[1],places.Y,z%2)):
        for j,s in enumerate(values):
            table[s]=names[chosen^(j^idx)]
    new=re.sub("|".join(map(re.escape,table)),lambda m:table[m[0]],q)
    require(not reading.SAFETY.search(new),"restricted input")
    return new


def direct(pair,z):
    return f'What was the July 1 population estimate for {pair[z//2]["name"]} in {places.Y[z%2]}?'


def items(authors):
    tasks,tags=writers()
    return [dict(a=a,j=j,t=tasks[a]["tasks"][j],text=q,split=tags[a])
            for a in sorted(authors) for j,q in enumerate(authors[a])]


def source(root):
    deck=read(root/"private/places/pairs.json")
    require(frames.key(deck)==read(root/"checks/place-check.json")["source"],"raw check")
    return deck


def subset(deck,authors):
    rng=Random(51616421)
    positions=list(range(len(deck)))
    rng.shuffle(positions)
    select=[v for v in items(authors) if v["split"]=="test"]
    rng.shuffle(select)
    z=list(range(4))*48
    rng.shuffle(z)
    require(len(select)==len(z)==192 and len(deck)>=192,"frame")
    return [dict(**v,i=i,z=k) for v,i,k in zip(select,positions[:192],z,strict=True)]


def case(row,deck,flip,control=False):
    z,i=row["z"],row["i"]
    pair=deck[i]
    q=direct(pair,z) if control else render(row["text"],row["t"],pair,z)
    ledger=places.ledger(pair,i,flip)
    return dict(state=pair[0]["state"],question=q,records={f"r{k}":v for k,v in enumerate(ledger,1)})


def panels(deck,authors):
    selected=subset(deck,authors)
    tasks={}
    refs={}
    for h,name in enumerate("abcd"):
        rng=Random(51616422+h)
        book=sorted({v["a"] for v in selected})
        rng.shuffle(book)
        groups=[[] for i in range(16)]
        for m,a in enumerate(book):
            bundle=[v for v in selected if v["a"]==a]
            rng.shuffle(bundle)
            for j,v in enumerate(bundle):
                groups[(m*4+j)%16].append(v)
        rng.shuffle(groups)
        for k,group in enumerate(groups,1):
            rng.shuffle(group)
            require(len(group)==len({v["a"] for v in group})==12,"writer leakage")
            key=name+f"{k:02}"
            refs[key]=[]
            tests=[]
            for v in group:
                if type(v["text"])==str:
                    tests.append(case(v,deck,h>=2))
                    refs[key].append(dict(i=v["i"],a=v["a"],j=v["j"],z=v["z"],flip=h>=2))
            if tests:
                tasks[key]=dict(kind="read",cases=tests)
            else:
                refs.pop(key)
    return tasks,refs


def inspect(path,task,digest,ready):
    require({p.name for p in path.iterdir()}=={"instructions.md","place_form.py","task.json","attempts",
        "sealed.json","work.json"},"unexpected file "+path.name)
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
            place_form.parse(task,raw)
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
    return place_form.parse(task,raw),dict(sealed=last,digest=digest,first=events[0]["time"],
                entries=len(files),errors=errors,history=frames.key(events))


def process(root,stage,mode):
    require(stage in ("author","read") and mode in ("issue","receive","check"),"stage")
    checks=root/"checks"
    who="places-"+stage
    folder=root/"private"/who
    issue=mode=="issue"
    bind=mode=="receive"
    if stage=="author":
        plan,idx=writers()
    else:
        offers,_,_=process(root,"author","check")
        plan,idx=panels(source(root),offers)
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
                    "task.json":as_bytes(task),"place_form.py":Path(place_form.__file__).read_bytes()}.items()}
    ready=stamp() if issue else read(path)["ready"]
    manifest=dict(ready=ready,inputs=pins,links=links,material=frames.key(plan),code={
                    p.name:sha(p.read_bytes()) for p in [Path(__file__),Path(places.__file__),
                    *(root/("protocol/places-"+v+".md") for v in ["frame","language","policies","reader","noise"] )]})
    audited(path,manifest,issue)
    if stage=="read":
        require(max(r["sealed"] for r in read(checks/"places-author-receipt.json").values())<=ready,"late author")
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
