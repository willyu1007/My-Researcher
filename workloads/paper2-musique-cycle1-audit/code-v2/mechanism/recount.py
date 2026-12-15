"""Independent recount from immutable sources. Does not use the scoring or path libraries."""
from collections import Counter, defaultdict
from fractions import Fraction as F
from hashlib import sha256
from itertools import combinations, pairwise
from pathlib import Path
import csv
import gzip
import json
import os
import re
import unicodedata


def check(ok, msg="independent recount"):
    if not ok:
        raise ValueError(msg)


def geometry(bands, assigned=None):
    b={s:tuple(map(F,p)) for s,p in bands.items()}
    labels=assigned or {}
    check(set(labels)<=set(b) and all(type(v) is bool for v in labels.values()))
    edge=sorted({x for sq in b.values() for x in sq})
    check(edge[0]==F(1,2) and edge[-1]==F(2))
    grid=sorted(edge+[(x+y)/2 for x,y in pairwise(edge)])
    rows=[{v for v,(l,h) in b.items() if l<=t<=h} for t in grid]
    check(all(rows))
    last=max(b[x][1] for x in rows[0])
    first=min(b[x][0] for x in rows[-1])
    conflicts=[]
    certain=False
    for i,j,k in combinations(range(len(grid)),3):
        positive=rows[i]|rows[k]
        if positive & rows[j]:
            continue
        conflicts.append({x for x in positive if labels.get(x) is False} |
                         {x for x in rows[j] if labels.get(x) is True})
        if not conflicts[-1] and (positive|rows[j])<=labels.keys():
            certain=True
    check((last<first)==bool(conflicts),"endpoint gap and direct triple checks disagree")
    can=any(not group for group in conflicts)
    cover=[]
    if conflicts and not can:
        # At most four paid labels in a natural path. Only explanatory, not a new reading rule.
        for size in range(1,len(labels)+1):
            v=next((x for x in combinations(sorted(labels),size)
                    if all(s.intersection(x) for s in conflicts)),None)
            if v:
                cover=list(v)
                break
        check(cover)
    return dict(free=last<first,tie_edges=[str(last),str(first)],free_triples=len(conflicts),
                possible=can,necessary=certain,blockers=cover)

def contrast(bundle,g):
    p=bundle["pins"]
    def diffs(q):
        return [v for v in ("subject","relation","scope") if sorted(p[v])!=sorted(q["pins"][v])]
    def exact(q):
        return p["value"]==q["pins"]["value"] and not diffs(q)
    check(bundle["refs"] and p["subject"] and p["relation"] and
          any(x[1]=="body" for x in p["relation"]))
    def extent(spans):
        return {(a,b,i) for a,b,u,v,_ in spans for i in range(u,v)}
    all_pins=[p["value"]]+p["relation"]+p["scope"]+p["subject"]
    check(extent(all_pins)<=extent(bundle["refs"]))
    matched=[k for k in ("accepted","incompatible") if any(exact(x) for x in g[k])]
    check(len(matched)<=1)
    tag="invalid" if g["incompatible"] and not p["scope"] else next(iter(matched),"unmatched")
    same=[x for x in g["accepted"] if x["pins"]["value"]==p["value"]]
    if same:
        # Require all roles to match a single alternative. Expose ties rather than splice.
        variants=sorted({tuple(diffs(q)) for q in same}, key=lambda x:(len(x),x))
        return dict(match=tag,occurrence="same",diff=list(variants[0]),
                    tied=sum(len(x)==len(variants[0]) for x in variants)>1)
    same_text=any(x["pins"]["value"][-1]==p["value"][-1] for x in g["accepted"])
    return dict(match=tag,occurrence="other_same_text" if same_text else "different_literal",
                diff=[],tied=False)


def inspect_archived(scores,plan,r,ids,tail):
    check(len(set(ids))==len(ids)==r and sorted(ids)==ids)
    a,c,l,h=tail
    check(sum(scores[v][0] for v in ids)==F(a) and sum(scores[v][1] for v in ids)==F(c))
    check([l,h]==plan["bands"].get(",".join(ids),["",""]),"band in wrong row")

def local_lines(c):
    omit=set(("a an the what which who whose where when how why whom did do does is be was "
              "were are been being of to by for as in from and or at that with this it on has have had").split())
    def terms(text):
        s=re.sub(r"#[0-9]+"," ",unicodedata.normalize("NFC",text).casefold())
        return [t for t in re.split(r"[\W_]+",s) if t and t not in omit]
    def grams(fields):
        return {p for s in fields for p in pairwise(terms(s))}
    def two(fields):
        return {t for f in fields for t in terms(f)},grams(fields)
    docs={p:two([d["body"],d["title"]]) for p,d in c["pool"].items()}
    totals=[Counter(),Counter()]
    for doc in docs.values():
        for i in (0,1): totals[i].update(doc[i])
    sources=[set(terms(c["question"])),grams([*c["steps"],c["question"]])]
    def score(i,d):
        w=lambda x:len(docs)+1-totals[i][x]
        hits=sum(w(t) for t in sources[i] if t in d[i])
        other=sum(w(t) for t in sources[i] if t not in d[i])
        return F(hits,hits+other) if hits+other else F(0)
    return {k:(score(0,d),score(1,d)) for k,d in docs.items()}


def rejudge(c,book,ids,pair,votes):
    h=len(c["steps"])
    check(len(c["pool"])<=20 and len(pair)==h==len(votes) and set(ids)<=c["pool"].keys())
    certain,semantic,steps=[],[],[]
    n=quotes=0
    for g,b,v in zip(book["groups"],pair,votes,strict=True):
        check((b is None)==(v=="-"))
        if b is None:
            steps.append(dict(match="abstain"))
            certain.append(False)
            semantic.append(False)
            continue
        p=b["pins"]
        locs=p["relation"]+p["subject"]+p["scope"]+[p["value"]]
        n+=len(locs)
        quotes+=len(b["refs"])
        for s,f,i,j,text in locs+b["refs"]:
            check(s in ids and f in ("title","body") and 0<=i<j<=len(c["pool"][s][f])
                  and c["pool"][s][f][i:j]==text,"bad displayed position")
        info=contrast(b,g)
        steps.append(info)
        certain.append(info["match"]=="accepted")
        semantic.append(False if info["match"]=="invalid" else None if v=="U" else v=="V")
    possible=all(any({r[0] for r in x["refs"]}<=set(ids) for x in g["accepted"])
                 for g in book["groups"])
    return dict(exact=all(certain),semantic=all(semantic) if False in semantic or None not in semantic else None,
                available=possible,steps=steps,pins=n,quotes=quotes)

def sweep(bands, atoms, request):
    bounds={s:tuple(map(F,p)) for s,p in bands.items()}
    cuts=sorted({x for p in bounds.values() for x in p})
    sequence=[(z,z) for z in cuts]+list(pairwise(cuts))
    rows=[]
    for (a,b),(x,y,labels) in zip(sorted(sequence),atoms,strict=True):
        check(a==F(x) and b==F(y))
        got=sorted(s for s,(u,v) in bounds.items() if u*2<=a+b<=v*2)
        check(got==labels and got)
        rows.append(got)
    distinct=[]
    for row in rows:
        if len(row)==1 and row[0] not in distinct:
            distinct.append(row[0])
    n=len(distinct)-1
    if n>=4:
        distinct=[distinct[0],distinct[n//3],distinct[2*n//3],distinct[n]]
    while len(distinct)<min(4,len(bands)):
        uncovered=[s for s in rows if set(s).isdisjoint(distinct)]
        rank=lambda k:(-sum(k in r for r in uncovered),-sum(k in r for r in rows),k)
        distinct.append(sorted(set(bands)-set(distinct),key=rank)[0])
    check(distinct==request)
    return len(rows)

def read(p):
    return json.loads(p.read_bytes())


def replay_packets(root,stage,cases,meta):
    result={}
    log=read(root/"checks"/f"issued-{stage}.json")
    digests=read(root/"checks"/f"delivery-{stage}.json")
    for name,inputs in log["inputs"].items():
        src=root/"private"/stage/name
        for file,digest in inputs.items():
            check(sha256((src/file).read_bytes()).hexdigest()==digest)
        lines=(src/"return.jsonl").read_bytes()
        check(sha256(lines).hexdigest()==digests[name][0])
        upstream=read(src/"claims.json") if stage!="read" else None
        used=set()
        for i,(c,raw) in enumerate(zip(read(src/"cases.json"),lines.splitlines(),strict=True)):
            answer=json.loads(raw)
            check(c["id"]==answer["id"])
            link=log["index"][c["id"]]
            t=link["task"]
            k=t.split("/")[0]
            check(t not in result and c["question"]==cases[k]["question"]
                  and c["steps"]==cases[k]["steps"])
            items=set(meta[k]["links"])|{k,c["question"].strip().casefold()}
            check(used.isdisjoint(items))
            used.update(items)
            renumber=link["to_source"]
            if t.count("/")==2:
                _,n,combo=t.split("/")
                check(len(c["pool"])==int(n)==len(renumber)
                      and sorted(renumber.values())==combo.split(","))
            else:
                check(sorted(renumber.values())==sorted(cases[k]["pool"]))
            check(all(c["pool"][p]==cases[k]["pool"][old] for p,old in renumber.items()))
            if upstream is not None:
                check(upstream[i]["id"]==c["id"] and answer["why"].strip())
                pair=upstream[i]["claims"]
            else:
                check(all(not s["incompatible"] and len(s["accepted"])==int(s["s"]=="S")
                          for s in answer["steps"]))
                pair=[s["accepted"][0] if s["accepted"] else None for s in answer["steps"]]
            for b in pair:
                if b is None:
                    continue
                check(set(b)=={"refs","pins"})
                p=b["pins"]
                for loc in b["refs"]+p["scope"]+p["subject"]+p["relation"]+[p["value"]]:
                    loc[0]=renumber[loc[0]]
            result[t]=(pair,answer)
    return result


def archive(root,cases,plan):
    counts=Counter()
    spans={}
    scores={k:local_lines(c) for k,c in cases.items()}
    for k,values in scores.items():
        check(values=={x:tuple(map(F,row)) for x,row in plan[k]["scores"].items()},"coefficient")
    with gzip.open(root/"private/score/sets.tsv.gz","rt") as f:
        rows=csv.reader(f,delimiter="\t")
        check(next(rows)==["id","r","set","slope","constant","lo","hi"])
        for k in sorted(cases):
            h=len(cases[k]["steps"])
            for n in (h,h+2):
                record=plan[k]["budgets"][str(n)]
                spans[k+"/"+str(n)]=geometry(record["bands"])
                counts["atoms"]+=sweep(record["bands"],record["atoms"],record["request"])
                count=0
                for ids in combinations(sorted(scores[k]),n):
                    a,m,combo,*vals=next(rows)
                    check(a==k and m==str(n) and tuple(combo.split(","))==ids)
                    inspect_archived(scores[k],record,n,list(ids),vals)
                    count+=1
                check(count==record["count"])
                counts["sets"]+=count
        check(next(rows,None) is None)
    return spans,counts

def verify_books(old,books):
    records=defaultdict(dict)
    plan=read(old/"private/plan.json")
    for stage in ("initial","review"):
        for p in sorted((old/"private/receipts"/stage).glob("*/return.jsonl")):
            role="f" if stage=="review" else plan["packets"][p.parent.name]["role"]
            for row in p.read_text().splitlines():
                x=json.loads(row)
                check(x["id"] not in records[role])
                records[role][x["id"]]=x
    complete={k for k,v in records["f"].items() if all(s["s"]=="S" for s in v["record"]["steps"])}
    check(complete==set(books))
    def signature(b):
        p=b["pins"]
        return tuple(p["value"]),tuple(tuple(sorted(map(tuple,p[x]))) for x in ("subject","relation","scope"))
    additions=Counter()
    for k,c in books.items():
        f=records["f"][k]
        check(f["record"]["tier"]==c["tier"])
        prior=f["record"]["steps"]
        expected=[{signature(b) for b in s["accepted"]} for s in prior]
        approved=[set(x[0] for x in options) for options in expected]
        ballots=iter(f["verdict"])
        for who in ("ba" if plan["rows"][k]["swap"] else "ab"):
            for i,s in enumerate(records[who][k]["steps"]):
                for field in ("accepted","incompatible"):
                    for b in s[field]:
                        v=next(ballots)
                        if field=="accepted" and v=="V" and signature(b)[0] in approved[i] and (
                                b["pins"]["scope"] or not prior[i]["incompatible"]):
                            additions["old_match" if signature(b) in expected[i] else "additional"]+=1
                            expected[i].add(signature(b))
        check(next(ballots,None) is None)
        for i,g in enumerate(c["book"]["groups"]):
            check({signature(b) for b in g["accepted"]}==expected[i])
            check([signature(b) for b in g["incompatible"]]==
                  [signature(b) for b in prior[i]["incompatible"]])
    return dict(additions)


def run(root,old):
    cases=read(old/"private/selected.json")
    meta=read(old/"private/plan.json")["rows"]
    paths=read(root/"private/score/paths.json")
    detail=read(root/"private/certificates.json")
    books=read(root/"private/registry.json")
    summary=read(root/"checks/assessment.json")
    additions=verify_books(old,books)
    reading=replay_packets(root,"read",cases,meta)
    judge=replay_packets(root,"judge",cases,meta)
    check(set(reading)==set(judge))
    footprint=Counter()
    deltas=Counter()
    votes=Counter()
    missing=Counter()
    per=defaultdict(dict)
    for t,(ans,record) in reading.items():
        k,n,s=t.split("/")
        seen=detail[k+"/"+n]["seen"][s]
        check(ans==judge[t][0])
        letters=judge[t][1]["votes"]
        check(letters==seen["votes"] and "".join(x["s"] for x in record["steps"])==seen["states"])
        book=books[k]["book"]
        recount=rejudge(cases[k],book,s.split(","),ans,letters)
        check(all(recount[v]==seen[v] for v in ("exact","semantic")))
        check([ [v["match"]] for v in recount["steps"] ]==seen["marks"])
        for i,(b,v) in enumerate(zip(recount["steps"],letters,strict=True)):
            votes[b["match"]+"/"+v]+=1
            if b["match"]=="unmatched":
                label=b["occurrence"]+"/"+("+".join(b["diff"]) or "none")
                if b["tied"]:label+="/tie"
                deltas[label]+=1
            if b["match"]=="abstain":
                missing[seen["states"][i]]+=1
        for col in ("pins","quotes"): footprint[col]+=recount[col]
        footprint["passage_views"]+=int(n)
        footprint["groups"]+=len(ans)
        per[k+"/"+n][s]=recount
    check(votes==summary["observed"]["all"]["flags"])
    p=read(root/"private/probes.json")
    control=replay_packets(root,"control",p["cases"],{k:dict(links=[]) for k in p["cases"]})
    for t,(ans,r) in control.items():
        k=t.split("/")[0]
        row=rejudge(p["cases"][k],p["books"][k],list(p["cases"][k]["pool"]),ans,r["votes"])
        check(all(summary["controls"][t][v]==row[v] for v in ("exact","semantic")))
    spans,counters=archive(root,cases,paths)
    layers=Counter()
    witnesses={}
    for tag,info in spans.items():
        entry=detail.get(tag)
        layer=entry["layer"] if entry else "outside"
        layers[layer+("/free" if info["free"] else "/geometry_excludes")]+=1
        if not entry:
            continue
        k,n=tag.split("/")
        plan=paths[k]["budgets"][n]
        check(set(plan["request"])==set(per[tag]))
        for s,flag in entry["available"].items():
            ok=all(any(all(u[0] in s.split(",") for u in b["refs"]) for b in g["accepted"])
                   for g in books[k]["book"]["groups"])
            check(ok==flag)
        for channel,out in entry["channels"].items():
            fixed=(entry["available"] if channel=="material" else
                   {s:r[channel] for s,r in per[tag].items() if r[channel] is not None})
            result=geometry(plan["bands"],fixed)
            check(result["possible"]==out["possible"] and result["necessary"]==out["unavoidable"])
            if info["free"]:
                witnesses[tag+"/"+channel]=dict(result,labels={x:fixed[x] for x in result["blockers"]})
    counters["pool_inspections"]=sum(len(c["pool"]) for c in cases.values())
    counters["distinct_pair_ids"]=len({x["pair"] for x in meta.values()})
    counters["unique_source_records"]=len({(p["title"],p["body"]) for c in cases.values()
                                              for p in c["pool"].values()})
    counters["distinct_used_texts"]=len({tuple(sorted(cases[k]["pool"][s].items()))
        for t in reading for k,_,combo in [t.split("/")] for s in combo.split(",")})
    return dict(geometry=layers,controls=len(control),registry=additions,verified=counters,
                observed=footprint,unmatched=deltas,missing=missing,votes=votes),witnesses


if __name__=="__main__":
    base=Path(os.environ["P516_MECHANISM"])
    summary,proofs=run(base,Path(os.environ["P516_AGENT_STUDY"]))
    for obj,rel in [(summary,"checks/recount.json"),(proofs,"private/exclusions.json")]:
        with (base/rel).open("x") as f:
            print(json.dumps(obj,sort_keys=True,indent=2),file=f)
        (base/rel).chmod(0o400)
