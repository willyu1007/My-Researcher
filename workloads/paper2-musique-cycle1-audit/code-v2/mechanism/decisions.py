"""Whole-path certificates over the nominal closed bands, with independent proof checks."""
from collections import Counter, defaultdict
from itertools import combinations
from pathlib import Path
import os

import registry
import shared
from adjudicate import read, source, receive, verify_manifest, chain, require
import controls


def signs(rows, fixed):
    def sign(row):
        bits={fixed.get(v) for v in row}
        if bits=={True}: return "+"
        if bits=={False}: return "-"
        return "?" if None in bits and len(bits)<3 else "."
    return "".join(sign(r) for r in rows)


def check_certificate(rows, known, report):
    """Check every ordered triple directly. A negative result carries all exclusions."""
    target = (True,False,True)
    def works(bits, seq):
        return all(all(bits.get(x) is goal for x in rows[i])
                   for i,goal in zip(seq,target,strict=True))
    def impediment(seq):
        demands=dict(known)
        for i,goal in zip(seq,target,strict=True):
            for x in rows[i]:
                if demands.setdefault(x,goal) is not goal:
                    return x
        return None
    all3=list(combinations(range(len(rows)),3))
    present=set().union(*rows)
    def valid(bits):
        return (bits is not None and all(bits.get(k) is v for k,v in known.items())
                and all(type(bits.get(x)) is bool for x in present))
    if report["possible"]:
        bits=report["attain"]
        seq=tuple(report["triplet"])
        require(valid(bits) and seq in all3 and works(bits,seq),"no possible certificate")
    else:
        require(all(impediment(seq) is not None for seq in all3),"missed possible triple")
    if report["unavoidable"]:
        required=next((seq for seq in all3 if works(known,seq)),None)
        require(required is not None,"no fixed certificate")
    else:
        required=None
        bits=report["avoid"]
        require(valid(bits) and not any(works(bits,seq) for seq in all3),"bad avoidance")
    return required


def certify(rows, fixed):
    where=defaultdict(list)
    for i,row in enumerate(rows):
        for x in set(row)-fixed.keys():
            where[x].append(i)
    require(all(b==list(range(b[0],b[-1]+1)) for b in where.values()),"non-interval unknown")
    out=shared.bounds(rows,fixed)
    require(not out["disconnected"] and out["unavoidable"] is not None,"not exact")
    required=check_certificate(rows,fixed,out)
    return dict(possible=out["possible"],unavoidable=out["unavoidable"],triplet=out["triplet"],
                attain=out["attain"],avoid=out["avoid"],fixed_triplet=required,
                known=signs(rows,fixed),unknown=len(where))

def channels(plan, availability, seen):
    rows=[row for lo,hi,row in plan["atoms"]]
    require(set(availability)==set(plan["bands"])==set().union(*rows) and
            set(seen)<=set(availability),"missing or invented set")
    shared_keys={}
    for item in seen.values():
        key=item["key"]
        if key is not None:
            require(shared_keys.setdefault(key,item["exact"])==item["exact"],"inconsistent machine key")
    outcome={"material":certify(rows,availability)}
    for channel in ("exact","semantic"):
        fixed={x:item[channel] for x,item in seen.items() if item[channel] is not None}
        outcome[channel]=certify(rows,fixed)
    return outcome

def one(c,book,r,plan,records,judgments):
    availability={s:registry.material(book,s.split(",")) for s in plan["bands"]}
    seen={}
    for s in plan["request"]:
        t=c["id"]+"/"+str(r)+"/"+s
        row,decision=records[t],judgments[t]
        pair=[x["accepted"][0] if x["s"]=="S" else None for x in row["steps"]]
        draft=dict(controls.out(c,pair),selected=s.split(","))
        vote=decision["votes"]
        states="".join(x["s"] for x in row["steps"])
        require(all((v=="-")==(b is None) for b,v in zip(pair,vote,strict=True)),"claim mismatch")
        grade=registry.evaluate(c,book,draft,r,vote)
        seen[s]=dict(grade,states=states)
    return dict(seen=seen,available=availability,channels=channels(plan,availability,seen))

def category(c):
    return "necessary" if c["unavoidable"] else "open" if c["possible"] else "impossible"


def summarize(rows):
    outcomes={True:"pass",False:"fail",None:"unknown"}
    items=[item for row in rows for item in row["seen"].values()]
    tally=Counter()
    states=Counter()
    joint=Counter()
    paths=defaultdict(Counter)
    traffic=Counter()
    for row in rows:
        for name, channel in row["channels"].items():
            paths[name][category(channel)]+=1
        for s,item in row["seen"].items():
            key=outcomes[item["exact"]]+"/"+outcomes[item["semantic"]]
            joint[key]+=1
            traffic[("display/" if row["available"][s] else "no_display/")+key]+=1
            states.update(item["states"])
            for m,v in zip(item["marks"],item["votes"],strict=True):
                tally[",".join(m)+"/"+v]+=1
    return dict(paths=dict(paths),band_count=sum(len(r["available"]) for r in rows),
                available=sum(sum(r["available"].values()) for r in rows),
                unknown_reads=sum(len(r["available"])-len(r["seen"]) for r in rows),
                read=len(items),groups=sum(states.values()),assertions=states["S"],states=states,
                flags=tally,outcomes=joint,material_vs_answers=traffic,
                full_keys=sum(len({v["key"] for v in r["seen"].values() if v["key"]}) for r in rows),
                keyless=sum(v["key"] is None for v in items),
                different_paths=sum(category(r["channels"]["exact"])!=category(r["channels"]["semantic"])
                                    for r in rows))

def structure(entries):
    return dict(paths=len(entries),sets=sum(e["count"] for e in entries),
                active=sum(len(e["bands"]) for e in entries),
                plans=sum(len(e["request"]) for e in entries),
                cells=sum(len(e["atoms"]) for e in entries),
                ties=sum(len(row)>1 for e in entries for _,_,row in e["atoms"]),
                with_ties=sum(any(len(row)>1 for _,_,row in e["atoms"]) for e in entries),
                singleton_only=sum(l==h for e in entries for l,h in e["bands"].values()),
                constant=sum(len(e["bands"])==1 for e in entries),
                capped=sum(len(e["request"])<len(e["bands"]) for e in entries),
                probes=sum(e["probes"] for e in entries))

def report(root,old):
    for phase in ("judging","probes","controls","assessment"):
        verify_manifest(root/"protocol"/(phase+".sha256"))
    cases,meta,tasks=source(root,old)
    records=receive(root,"read",cases,tasks)
    judgments=receive(root,"judge",cases,tasks,records)
    books=read(root/"private/registry.json")
    paths=read(root/"private/score/paths.json")
    masks={k:("Q" if d["tier"]=="qualified" else "C_only") for k,d in books.items()}
    allplans=[]
    details={}
    for k,item in paths.items():
        c=cases[k]
        for r,plan in item["budgets"].items():
            allplans.append((k,plan))
            if k in masks:
                result=one(c,books[k]["book"],int(r),plan,records,judgments)
                details[k+"/"+r]=dict(result,layer=masks[k],extra=int(r)-len(c["steps"]))
    structures={name:structure([p for k,p in allplans if name=="all" or
                                 name==masks.get(k,"outside")])
                for name in ("all","Q","C_only","outside")}
    slices={name:summarize([d for d in details.values() if name=="all" or d["layer"]==name])
            for name in ("all","Q","C_only")}
    for name in ("Q","C_only"):
        for extra in (0,2):
            slices[name+"+"+str(extra)]=summarize([d for d in details.values()
                                        if d["layer"]==name and d["extra"]==extra])
    cc,_,ct,cr,cb,cp=controls.construct()
    require(read(root/"private/probes.json")==dict(cases=cc,books=cb,probes=cp),"altered probes")
    verdicts=receive(root,"control",cc,ct,cr)
    checks={}
    for t,(k,ids) in ct.items():
        a=registry.evaluate(cc[k],cb[k],cp[t]["draft"],len(ids),verdicts[t]["votes"])
        checks[t]={x:a[x] for x in ("marks","exact","semantic","votes")}|dict(intent=cp[t]["intent"])
    return dict(structure=structures,observed=slices,controls=checks),details


if __name__=="__main__":
    root=Path(os.environ["P516_MECHANISM"])
    summary,details=report(root,Path(os.environ["P516_AGENT_STUDY"]))
    chain.write(root/"private/certificates.json",details)
    chain.write(root/"checks/assessment.json",summary)
