"""Authenticate public-document authors and assign an independent, masked source review."""
from collections import Counter
from pathlib import Path
import json
import os
import argparse
import author
import collect
import frames
import grounded
from collect import read, audited
from measures import agreement, decision_pair
from public_sample import HERE, READER, sha, require, stamp, packets, inspect_book, as_bytes, write_once

REGISTERS = {"iris":51615106,"jade":51615107}


def contexts(documents, completed):
    out={}
    require(set(documents)==set(completed),"incomplete author coverage")
    for k,doc in documents.items():
        answer=completed[k]
        require(k==answer["id"]==doc["id"],"mixed authors")
        if "skip" in answer:
            continue
        source=answer["proof"]["b"]["quote"][0]
        pool={f"d{i:02}":dict(title=doc["title"],body=p) for i,p in enumerate(doc["pool"],1)}
        require(source in pool,"missing target source")
        for side in (0,1):
            alias=k+"."+str(side)
            out[alias]=dict(id=alias,question=answer["question"],steps=answer["steps"],
                            pool={p:v for p,v in pool.items() if side==0 or p!=source})
    return out


def verify_author(p,inputs,head,ready):
    require(set(q.name for q in p.iterdir())==set(inputs)|{"work.json","attempts","sealed.json"},
            "unexpected files in author packet")
    require(all(sha((p/name).read_bytes())==v for name,v in inputs.items()),"changed packet")
    docs=read(p/"articles.json")
    files=sorted((p/"attempts").glob("*.raw"))
    require(files and len(files)==len(list((p/"attempts").glob("*.json"))),"unpaired attempts")
    events=[]
    for i,f in enumerate(files,1):
        raw=f.read_bytes()
        meta=read(f.with_suffix(".json"))
        require(f.stem==f"{i:03d}" and meta["digest"]==sha(raw) and meta["stamp"]>=ready,
                "wrong digest or timing")
        require(meta["operation"] in ("seal","check"),"unknown operation")
        try:
            rows=author.parse(docs,raw.decode(),partial=meta["operation"]=="check")
        except ValueError as exc:
            require(str(exc)==meta.get("error"),"replaced error")
        else:
            require("error" not in meta and meta["rows"]==len(rows),"wrong row count")
            require(meta["operation"]!="seal" or len(files)==i,"multiple seals")
        events.append(meta)
    require(meta["operation"]=="seal" and "error" not in meta,"absent final seal")
    require((p/"work.json").read_bytes()==raw and (p/"sealed.json").read_bytes()==author.encoded(rows)
            and sha(author.encoded(rows))==head,"delivery mismatch")
    return rows,dict(sha256=head,attempts=len(events),blocked=sum("error" in e for e in events),
                     log=frames.key(events),start=events[0]["stamp"],end=meta["stamp"])


def authors(root,capture=False):
    issue=read(root/"checks/issue-grounded.json")
    base=root/"private/grounded"
    selected,counts=grounded.material(root)
    files=[root/"protocol/grounded.md",root/"protocol/author.md",Path(grounded.__file__),
           Path(author.__file__),HERE/"reading.py",HERE/"extra.py"]
    require(counts==issue["stats"] and {p.name:sha(p.read_bytes()) for p in files}==issue["files"],
            "grounded frame mismatch")
    index=read(base/"lookup.json")
    require(index=={d["id"]:dict(pos=i,category=t) for i,t,d in selected} and
            issue["mapping"]==sha((base/"lookup.json").read_bytes()),"wrong page identity")
    heads=read(root/"checks/author-delivery.json")
    require(set(heads)==set(issue["packets"]),"missing author receipt")
    receipt,done={},{}
    for j,name in enumerate(sorted(heads)):
        path=base/name
        require(read(path/"articles.json")==[d for _,_,d in selected[j*8:j*8+8]],"page substitution")
        rows,receipt[name]=verify_author(path, issue["packets"][name], heads[name], issue["ready"])
        for doc in rows:
            require(doc["id"] not in done,"duplicate article")
            done[doc["id"]]=doc
    cases=contexts({d["id"]:d for _,_,d in selected},done)
    audited(base/"constructions.json",done,capture)
    audited(base/"canonical.json",cases,capture)
    audited(root/"checks/author-receipt.json",receipt,capture)
    return index,done,cases


def stage(root):
    index,done,cases=authors(root,True)
    base=root/"private/grounded"
    log=dict(bodies=sha((base/"canonical.json").read_bytes()),roles={},
             review=sha((root/"protocol/instructions.md").read_bytes()))
    for role,seed in REGISTERS.items():
        book,lookup=packets(cases,seed)
        inspect_book(cases,book,lookup)
        mapping=write_once(base/f"{role}.json",as_bytes(lookup))
        inputs={}
        for i,batch in enumerate(book,1):
            name=role[0]+f"{i:02d}"
            path=base/name
            path.mkdir(mode=0o700)
            inputs[name]={file:write_once(path/file,data) for file,data in {
                "cases.json":as_bytes(batch),"instructions.md":(root/"protocol/instructions.md").read_bytes(),
                "reader.py":READER.read_bytes()}.items()}
        log["roles"][role]=dict(inputs=inputs,mapping=mapping,seed=seed)
    frames.save(root/"checks/issue-composed.json",dict(**log,ready=stamp()))
    print("pages",len(index),"submitted",len(cases)//2,"packets per register",
          len(log["roles"]["iris"]["inputs"]))


def match(row,a,b):
    if not decision_pair(a,b,"Q")[0]:
        return False,False
    literal=exact=True
    for name,num,kind in (("a",0,"accepted"),("b",1,"accepted"),("x",1,"incompatible")):
        expected=row["proof"][name]["value"]
        for v in (a,b):
            options=[r["pins"]["value"] for r in v["steps"][num][kind]]
            literal=literal and any(author.clean(o[-1])==author.clean(expected[-1]) for o in options)
            exact=exact and expected in options
    return literal,exact


def amounts(index,done,first,second):
    totals={}
    for k in index:
        for name in ("all",index[k]["category"]):
            dst=totals.setdefault(name,Counter())
            dst["pages"]+=1
            if "skip" in done[k]:
                dst["skipped"]+=1
                continue
            dst["authored"]+=1
            a,b=first[k+".0"],second[k+".0"]
            c,d=first[k+".1"],second[k+".1"]
            original=decision_pair(a,b,"Q")
            omission=decision_pair(c,d,"Q")
            literal,precise=match(done[k],a,b)
            for key,yes in (("original_Q",original[0]),("original_possible",original[1]),
                            ("original_C",decision_pair(a,b,"C")[0]),
                            ("omission_Q",omission[0]),("omission_possible",omission[1]),
                            ("omission_C",decision_pair(c,d,"C")[0]),
                            ("paired_both_Q",original[0] and omission[0]),
                            ("strict_literal",literal),("strict_occurrence",precise),
                            ("strict_and_omission_Q",precise and omission[0]),
                            ("strict_and_no_possible_Q_on_omission",precise and not omission[1])):
                dst[key]+=int(yes)
    return totals


def receive(root,capture=False):
    index,done,cases=authors(root)
    base=root/"private/grounded"
    issue=read(root/"checks/issue-composed.json")
    heads=read(root/"checks/composed-delivery.json")
    require(sha((base/"canonical.json").read_bytes())==issue["bodies"],"wrong source records")
    require(set(heads)=={k for v in issue["roles"].values() for k in v["inputs"]},"missing packet")
    require(max(x["end"] for x in read(root/"checks/author-receipt.json").values()) <= issue["ready"],
            "overlap")
    registers=[]
    logs={}
    for role,seed in REGISTERS.items():
        src=issue["roles"][role]
        require(seed==src["seed"] and all(p["instructions.md"]==issue["review"] for p in src["inputs"].values())
                and issue["review"]==sha((root/"protocol/instructions.md").read_bytes()),"changed review")
        table,logs[role]=collect.verify_stage(base,cases,role,src,issue["ready"],heads)
        audited(base/f"register-{role}.json",table,capture)
        registers.append(table)
    audited(root/"checks/composed-receipt.json",logs,capture)
    metrics=dict(counts=amounts(index,done,*registers),agreement={},cross={})
    for suffix in ("0","1","both"):
        chosen=[k for k in cases if suffix=="both" or k.endswith("."+suffix)]
        metrics["cross"][suffix]=Counter("|".join(t[k]["tier"] for t in registers) for k in chosen)
        metrics["agreement"][suffix]={target:agreement([(*(decision_pair(t[k],t[k],target)[0]
                                                for t in registers),1) for k in chosen]) for target in ("Q","C")}
    audited(root/"checks/composed-metrics.json",metrics,capture)
    return metrics


if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("action",choices=("stage","receive","check"))
    args=p.parse_args()
    home=Path(os.environ["P516_SUPPLY"])
    if args.action=="stage":
        stage(home)
    else:
        print(receive(home,args.action=="receive")["counts"]["all"])
