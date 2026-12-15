"""Two masked readings per unchanged or mechanically intervened utterance."""
from random import Random
from pathlib import Path
import os,sys

import card_form,frames,kopl_pairs
from public_sample import require,as_bytes,sha,stamp,write_once
from collect import read,audited


def issue(scenes,count=64,size=14):
    tasks={}
    traces={}
    for j,role in enumerate("gh"):
        rng=Random(51616341+j)
        seq=scenes.copy()
        rng.shuffle(seq)
        stack=[[] for _ in range(count)]
        cursor=0
        for scene in seq:
            parts=scene["items"].copy()
            rng.shuffle(parts)
            require(len(parts)<=count,"family leakage")
            for q in parts:
                stack[cursor].append((scene,q))
                cursor=(cursor+1)%count
        for i,group in enumerate(stack,1):
            rng.shuffle(group)
            name=role+f"{i:02}"
            require(size==len(group)==len({s["group"] for s,q in group}),"shared family")
            tasks[name]=[]
            traces[name]=[]
            for s,q in group:
                idx=list(range(len(s["cards"])))
                rng.shuffle(idx)
                table={f"r{k}":z for k,z in enumerate(idx,1)}
                cards={k:s["cards"][v] for k,v in table.items()}
                tasks[name].append(dict(question=q["question"],cards=cards))
                traces[name].append(dict(key=q["key"],ids=table,group=s["group"]))
    return tasks,traces


def inspect(path,task,digest,ready):
    require({p.name for p in path.iterdir()}=={"attempts","sealed.json","work.json","instructions.md",
                              "card_form.py","tasks.json"},"unregistered file "+path.name)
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
            card_form.parse(task,raw)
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
            digest==sha(raw),"seal mismatch "+path.name)
    return card_form.parse(task,raw),dict(sealed=last,digest=digest,first=events[0]["time"],
             entries=len(files),errors=errors,history=frames.key(events))


def perform(root,mode):
    require(mode in ("issue","receive","check"),"stage")
    started=mode=="issue"
    capture=mode=="receive"
    checks=root/"checks"
    scenes=read(root/"private/kopl/scenes.json")
    note=read(checks/"kopl-scene.json")
    require(note["key"]==frames.key(scenes) and note["code"]==sha(Path(kopl_pairs.__file__).read_bytes()),
            "changed inputs")
    folder=root/"private/card-review"
    if started:
        folder.mkdir(mode=0o700)
    plan,code=issue(scenes)
    def verify(path,data):
        if started:
            return write_once(path,data)
        require(path.read_bytes()==data,"unstable file "+str(path))
        return sha(data)
    table=verify(folder/"key.json",as_bytes(code))
    pins={}
    for key,tasks in plan.items():
        p=folder/key
        if started:
            p.mkdir(mode=0o700)
        pins[key]={k:verify(p/k,v) for k,v in {"instructions.md":(root/"protocol/kopl-cards.md").read_bytes(),
                   "tasks.json":as_bytes(tasks),"card_form.py":Path(card_form.__file__).read_bytes()}.items()}
    path=checks/"issue-card-review.json"
    time=stamp() if started else read(path)["ready"]
    scripts=[Path(__file__)]+[root/f"protocol/{t}.md" for t in ("kopl-source","kopl-rank","kopl-read","two-subjects")]
    audited(path,dict(ready=time,pins=pins,source=note["key"],table=table,
                       design={s.name:sha(s.read_bytes()) for s in scripts}),started)
    if started:
        print(len(plan),"packets",sum(len(t) for t in plan.values()),"readings")
        return
    marker=read(checks/"card-predictions.json")
    require(marker["source"]==note["key"] and marker["time"]<=stamp(),"predictions missing")
    heads=read(checks/"card-review-delivery.json")
    require(set(heads)==set(plan),"packet mismatch")
    receipts={}
    offers={}
    for key,tasks in plan.items():
        offers[key],receipts[key]=inspect(folder/key,tasks,heads[key],time)
    audited(folder/"returned.json",offers,capture)
    audited(checks/"card-review-receipt.json",receipts,capture)
    print(len(receipts),"valid",sum(d["errors"] for d in receipts.values()),"repairs")
    return offers,code


if __name__=="__main__":
    perform(Path(os.environ["P516_SUPPLY"]),sys.argv[1])
