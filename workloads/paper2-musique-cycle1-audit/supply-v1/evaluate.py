"""Blind examiner issue, replay and fixed-denominator evidence checks."""
import os
from pathlib import Path
import argparse
from collections import Counter
import re
import frames
import local_run
from collect import read, audited, decide, verify_claims, verify_stage, intake
from public_sample import (READER, sha, packets, inspect_book, remap, require, stamp, as_bytes, write_once)
from measures import ratio, decision_pair, agreement, verify_locations

EXAMINERS={"cranberry":51615016,"dune":51615017}


def mask_claims(view,lookup,raw):
    info=lookup[view["id"]]
    out=dict(id=info["k"],claims=[s.get("claim") for s in raw[info["k"]]])
    require(len(out["claims"])==len(view["steps"]),"claim length")
    return remap(out,view["id"],{name:alias for alias,name in info["names"].items()})


def sources(root):
    cases,jobs,outputs,_=local_run.replay(root)
    selected={}
    for k,c in cases.items():
        if jobs[k]["reason"]!="ok":
            require(all(x["type"]=="withheld" for x in outputs[k]),"withheld case read")
            continue
        selected[k]=dict(c,pool={p:c["pool"][p] for p in jobs[k]["selected"]})
        for slot in outputs[k]:
            if slot["type"]=="claim":
                verify_locations(selected[k],dict(steps=[slot["claim"]]))
    return selected, outputs


def issue(root):
    selected,outputs=sources(root)
    base=root/"private/semantic"
    base.mkdir(mode=0o700)
    instruction=(root.parent/"fact-review/protocol/examiner.md").read_bytes()
    write_once(root/"protocol/examiner.md",instruction)
    logs=dict(instructions=sha(instruction),roles={},queue=frames.key(selected,outputs))
    for role,seed in EXAMINERS.items():
        book,lookup=packets(selected,seed)
        inspect_book(selected,book,lookup)
        mapping=write_once(base/f"{role}.json",as_bytes(lookup))
        inputs={}
        for i,batch in enumerate(book,1):
            name=role[0]+f"{i:02d}"
            p=base/name
            p.mkdir(mode=0o700)
            blind=[mask_claims(view,lookup,outputs) for view in batch]
            inputs[name]={file:write_once(p/file,data) for file,data in {
                "cases.json":as_bytes(batch),"claims.json":as_bytes(blind),"instructions.md":instruction,
                "reader.py":READER.read_bytes(),"verify_claims.py":Path(verify_claims.__file__).read_bytes()
                }.items()}
        logs["roles"][role]=dict(inputs=inputs,mapping=mapping,seed=seed)
    frames.save(root/"checks/issue-exam.json",dict(**logs,ready=stamp()))
    print("examinable",len(selected),"packets per role",len(logs["roles"]["cranberry"]["inputs"]))


def receive(root,capture=False):
    selected,outputs=sources(root)
    issue=read(root/"checks/issue-exam.json")
    heads=read(root/"checks/exam-delivery.json")
    require(sha((root/"protocol/examiner.md").read_bytes())==issue["instructions"] and
            frames.key(selected,outputs)==issue["queue"],"source changes")
    require(read(root/"checks/local-wall.json")["ended"]<=issue["ready"],"review too early")
    require(set(heads)=={p for v in issue["roles"].values() for p in v["inputs"]},"absent delivery")
    base=root/"private/semantic"
    tables,logs=[],{}
    for role,seed in EXAMINERS.items():
        src=issue["roles"][role]
        require(src["seed"]==seed and all(p["instructions.md"]==issue["instructions"] and
                p["verify_claims.py"]==sha(Path(verify_claims.__file__).read_bytes())
                for p in src["inputs"].values()),"changed checker")
        table,logs[role]=verify_stage(base,selected,role,src,issue["ready"],heads,
                                     judgments=lambda v,l:mask_claims(v,l,outputs))
        audited(base/f"opinions-{role}.json",table,capture)
        tables.append(table)
    audited(root/"checks/exam-receipt.json",logs,capture)
    return tables


def guarded_chain(steps,local):
    out=[]
    for question,value in zip(steps,local,strict=True):
        deps=[int(n) for n in re.findall(r"#(\d+)",question)]
        if any(not 1<=j<=len(out) for j in deps):
            out.append(False)
        else:
            out.append(decide.conjunction([value,*[out[j-1] for j in deps]]))
    return out


def confusion(choices):
    """(decision, consensus status). Named partial-identification ranges are marginal."""
    counts=Counter(TP=0,FP=0,TN=0,FN=0,accepted_unknown=0,rejected_unknown=0)
    for accepted,ref in choices:
        require(type(accepted) is bool and (type(ref) is bool or ref is None),"bad status")
        counts[({True:"TP",False:"FP",None:"accepted_unknown"} if accepted else
                {True:"FN",False:"TN",None:"rejected_unknown"})[ref]]+=1
    tp,fp,tn,fn,au,ru=(counts[k] for k in ("TP","FP","TN","FN","accepted_unknown","rejected_unknown"))
    n,p,a=fp+tn,fn+tp,tp+fp+au
    return dict(counts=counts,negative_acceptance=ratio(fp,n),positive_rejection=ratio(fn,p),
                accepted_negative_share=ratio(fp,tp+fp),accepted=a,total=n+p+au+ru,
                negative_acceptance_interval=[ratio(fp,n+ru),ratio(fp+au,n+au)],
                accepted_negative_share_interval=[ratio(fp,a),ratio(fp+au,a)],
                possible_empty_negative_denominator=n==0,coverage=ratio(a,n+p+au+ru))


def paired_rates(rows):
    claims=[s for row in rows for s in row["items"] if s["type"]=="claim"]
    channels=("submitted","R","W","O","probe")
    status=Counter(s["type"] for row in rows for s in row["items"])
    paths=[row["guarded"] for row in rows]
    return dict(contexts=len(rows),pairs=len({r["pair"] for r in rows}),
                positions=sum(status.values()),states=status,
                true_labelled=sum(s["reference"] is True for s in claims),
                false_labelled=sum(s["reference"] is False for s in claims),
                unknown=sum(s["reference"] is None for s in claims),
                votes=Counter(s["votes"] for s in claims), routes=Counter(s["route"] for s in claims),
                agreements=agreement((s["votes"][0]=="V",s["votes"][1]=="V",1) for s in claims),
                channels={ch:confusion((s[ch],s["reference"]) for s in claims) for ch in channels},
                guarded=Counter(str(bit) for path in paths for bit in path),
                whole=Counter(str(decide.conjunction(path)) for path in paths),
                equal_context_score=[ratio(sum(sum((x is True) if not upper else (x is not False)
                                                   for x in path)/len(path) for path in paths),len(paths))
                                     for upper in (False,True)])


def evaluate(root, predictions, capture=False):
    cases,draw,registers,_=intake(root)
    exams=receive(root)
    selections,raw=sources(root)
    rows={}
    needed=set()
    for k,case in cases.items():
        r,s=[t[k] for t in registers]
        items=[]
        for j,x in enumerate(raw[k]):
            if x["type"]!="claim":
                items.append(dict(type=x["type"],guarded=False))
                continue
            alias=f"{k}/{j}"
            needed.add(alias)
            levels="".join(decide.grade_relation(t["steps"][j],x["claim"]) for t in (r,s))
            votes="".join(t[k]["votes"][j] for t in exams)
            g=decide.judgment(levels,votes)
            items.append(dict(type="claim",reference=g["semantic"],guarded=g["guarded"],
                       votes=votes,route=g["route"],levels=levels,submitted=True,R=levels=="RR",
                       W=g["route"] in ("R","W"),O=g["route"]!="U",probe=predictions[alias]>=.5))
        rows[k]=dict(pair=k.split(".")[0],C=decision_pair(r,s,"C")[0],Q=decision_pair(r,s,"Q")[0],
                     items=items,guarded=guarded_chain(case["steps"],[s["guarded"] for s in items]))
    require(set(predictions)==needed,"probe predictions not exhaustive")
    audited(root/"private/semantic/results.json",rows,capture)
    metrics={name:paired_rates([v for v in rows.values() if keep(v)]) for name,keep in {
        "all":lambda v:True,"C":lambda v:v["C"],"Q":lambda v:v["Q"],
        "C_only":lambda v:v["C"] and not v["Q"],"not_C":lambda v:not v["C"]}.items()}
    audited(root/"checks/semantic.json",metrics,capture)
    return metrics


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("mode",choices=("issue","receive","check","analyze","replay"))
    action=parser.parse_args().mode
    root=Path(os.environ["P516_SUPPLY"])
    if action=="issue":
        issue(root)
    elif action in ("receive","check"):
        print("sealed",list(map(len,receive(root,action=="receive"))))
    else:
        results=evaluate(root,read(root/"private/probe/public-scores.json"),action=="analyze")
        print({k:[v["positions"],v["true_labelled"],v["false_labelled"],v["unknown"]] for k,v in results.items()})
