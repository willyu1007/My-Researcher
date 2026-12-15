"""A pre-specified four-point prediction in unscored two-predicate constructions."""
from collections import Counter
from itertools import product
from pathlib import Path
from math import log2
import os,sys

import column_pairs as cp
import column_audit as ca
import column_scores as cs
import channel_grid as cg
import place_noise as pn
from frames import key,pack
from public_sample import require,sha
from collect import read,audited

PREDICT=["BC","AC","AR","AC"]
K=[110,275,694,8192]
J=33


def predicate(r):
    t,s=r["table"],r["sql"]
    f=s["conds"]
    if s["agg"]!=0 or f["operator_index"]!=[0,0] or any(len(f[k])!=2 for k in ("column_index","condition")):
        return None
    h=t["header"]
    n=len(h)
    x,y=f["column_index"]
    a=s["sel"]
    if min(x,y,a)<0 or max(x,y,a)>=n or len({x,y,a})!=3 or len(t["types"])!=n:
        return None
    if any(len(v)!=n for v in t["rows"]): return None
    return dict(zip((x,y),map(cp.norm,f["condition"]),strict=True))


def options(r):
    fields=predicate(r)
    if fields is None: return []
    t=r["table"]
    h=[cp.norm(v) for v in t["header"]]
    rows=[list(map(cp.norm,v)) for v in t["rows"]]
    matches=[i for i,v in enumerate(rows) if all(v[k]==x for k,x in fields.items())]
    if len(matches)!=1: return []
    i=matches[0]
    a=r["sql"]["sel"]
    out=[]
    for c in fields:
        p,=fields.keys()-{c}
        counts=Counter(row[p] for row in rows if row[c]==fields[c])
        for j,row in enumerate(rows):
            if j==i or row[c]!=fields[c] or counts[row[p]]!=1: continue
            for b,typ in enumerate(t["types"]):
                if b in (c,p,a) or typ!=t["types"][a]: continue
                if any(h.count(h[s])!=1 for s in (c,p,a,b)): continue
                used={h[c],h[p],h[a],h[b],fields[c],fields[p],row[p],
                      row[a],row[b],rows[i][a],rows[i][b]}
                if len(used)==11 and all(any(v.isalnum() for v in q) for q in used):
                    out.append((c,p,a,i,b,j))
    return sorted(out)


def sliced(r):
    t,s=r["table"],r["sql"]
    f=s["conds"]
    if s["agg"] or f["operator_index"]!=[0]*2: return []
    if len(f["column_index"])!=2 or len(f["condition"])!=2: return []
    if len(set(f["column_index"]+[s["sel"]]))!=3: return []
    h=[ca.norm(u) for u in t["header"]]
    if any(not 0<=u<len(h) for u in f["column_index"]): return []
    if any(len(x)!=len(h) for x in t["rows"]): return []
    possible=[]
    for pos,c in enumerate(f["column_index"]):
        names={h[c],ca.norm(f["condition"][pos])}
        if len(names)!=2 or h.count(h[c])>1 or not all(ca.tokens(x) for x in names): continue
        mapping=[i for i,row in enumerate(t["rows"]) if ca.norm(row[c])==ca.norm(f["condition"][pos])]
        sub=dict(t,rows=[t["rows"][j] for j in mapping])
        code=dict(s,conds={k:[f[k][1-pos]] for k in ("column_index","condition","operator_index")})
        z,alts=ca.rebuild(dict(table=sub,sql=code))
        for b,j in alts:
            p,a,i=z
            labels={h[p],h[a],h[b]}
            labels.update(ca.norm(sub["rows"][u][k]) for u,k in product((i,j),(a,b,p)))
            if names.isdisjoint(labels):
                possible.append((c,p,a,mapping[i],b,mapping[j]))
    return sorted(possible)


def choose(rows,decisions,blocked=cp.withheld):
    rows=list(rows)
    denied_t=set()
    denied_q=set()
    for r,k in zip(rows,decisions,strict=True):
        if k in ("retained","reuse","withheld"):
            denied_t.add(cp.identity(r["table"]))
            denied_q.add(cp.norm(r["question"]))
    count=Counter(train=len(rows),excluded_tables=len(denied_t),excluded_questions=len(denied_q))
    kept=[]
    for i,r in enumerate(rows):
        if len(r["sql"]["conds"]["column_index"])!=2: continue
        count["two"]+=1
        require(decisions[i]=="program_or_row","not outside earlier construction")
        z=options(r)
        require(z==sliced(r),"rectangle construction")
        if not z: continue
        count["grid"]+=1
        if blocked(r): continue
        count["allowed"]+=1
        t=cp.identity(r["table"])
        q=cp.norm(r["question"])
        if t in denied_t or q in denied_q: continue
        denied_t.add(t)
        denied_q.add(q)
        def order(v):
            c,_,_,_,b,j=v
            return key(51618001,i,c,b,j),c,b,j
        kept.append((i,r,min(z,key=order)))
        count["selected"]+=1
    return kept,count


def build(i,r,z):
    c,p,a,u,b,v=z
    rows=r["table"]["rows"]
    source=r["table"]["header"][c]
    views=cp.worlds(r,i,(p,a,u),(b,v))
    for item,k in views:
        item["input"]["fixed"]=[source,rows[u][c]]
        k["constant"]=c
    return views


def error(r,z,views):
    c,p,a,u,b,v=z
    t=r["table"]
    names,src=t["header"],t["rows"]
    answers=set()
    masked=[set() for _ in range(3)]
    channels=set()
    mistakes=set()
    require(len(views)==4,"views")
    for w,(item,k) in enumerate(views):
        data=item["input"]
        require(w==k["world"] and data["question"]==r["question"] and data["filter_column"]==names[p]
                and data["fixed"]==[names[c],src[u][c]] and src[u][c].casefold().split()==src[v][c].casefold().split(),
                "source")
        records=data["records"]
        keys=sorted({d["key"] for d in records.values()})
        labels=list(dict.fromkeys(records[h]["selector"] for h in sorted(records) if "selector" in records[h]))
        require(len(keys)==len(labels)==2,"two axes")
        def coords(pair):
            x,y=map(records.get,pair)
            require(x["key"]==y["key"],"broken link")
            return 2*keys.index(x["key"])+labels.index(y["selector"])
        def select(h,row):
            start,=(j for j,x in records.items() if x.get("property")==names[h])
            end,=(j for j,x in records.items() if x.get("selector")==src[row][p]
                  and x["key"]==records[start]["key"])
            return [start,end]
        for i,j in product((0,1),repeat=2):
            _,end=select((a,b)[i],(u,v)[j])
            expected=src[(u,v)[j^(w%2)]][(a,b)[i^(w//2)]]
            require(records[end]["value"]==expected,"permutation")
        truth=select(a,u)
        require(truth==k["ref"] and cs.measure(records,truth,truth)==("exact",1,k["value"]),"key")
        answers.add(cp.norm(k["value"]))
        for i,(m,n) in enumerate(((True,False),(False,True),(True,True))):
            masked[i].add(ca.mask(data,m,n))
        y,_=ca.policy(data,"literal")
        channels.add(coords(truth))
        mistakes.add(coords(y)^coords(truth))
    require(len(answers)==4 and [len(k) for k in masked]==[2,2,1],"masking")
    require(len(channels)==4 and len(mistakes)==1,"not translation invariant")
    return next(iter(mistakes))


def fixed(d):
    n=sum(d)
    if not n:
        return dict(prediction=False,actual=[],radius=0)
    actual=[]
    margins=[]
    radii=[]
    p=[k/n for k in d]
    for k in K:
        args=(2**(k/512),2**(J/16))
        scores=sorted((pn.proposal(t,p,*args)["price"],t) for t in pn.ACTIONS)
        margins.append(float(f"{scores[-1][0]-scores[-2][0]:.11f}"))
        try:
            winner,=cg.certify(d,J,[k])
        except ValueError:
            actual.append(None)
            radii.append(0)
            continue
        actual.append(winner)
        require(winner==scores[-1][1],"winner consistency")
        sums={}
        for code in pn.ACTIONS:
            l,r=(pn.convolution(d,vec) for vec in pn.profiles(code))
            terms=[cg.power(k*a+32*J*b,512*n) for a,b in zip(l,r,strict=True)]
            sums[code]=tuple(map(sum,zip(*terms,strict=True)))
        lower=sums[winner][0]
        other=max(v[1] for t,v in sums.items() if t!=winner)
        require(lower>other,"integer sum check")
        lo,hi=0,n+1
        while hi-lo>1:
            mid=(lo+hi)//2
            _,factor=cg.power(2*(2*k+32*J)*mid,512*n)
            if lower*cg.SCALE>factor*other: lo=mid
            else: hi=mid
        radii.append(lo)
    return dict(prediction=actual==PREDICT,actual=actual,radius=min(radii),radii=radii,margins=margins)


def run(root,record):
    from random import Random
    study=root/"private/predicate-ledgers"
    inventory=read(root/"private/wikisql/inventory.json")
    chosen,totals=choose(cp.records(root),inventory)
    require(totals["excluded_tables"]==11908 and totals["excluded_questions"]==25838,
            "one-filter exclusion")
    d=[0]*4
    rows,refs=[],[]
    for idx,r,z in chosen:
        views=build(idx,r,z)
        d[error(r,z,views)]+=1
        for q,k in views:
            rows.append(q)
            refs.append(k)
    Random(51618002).shuffle(rows)
    Random(51618003).shuffle(refs)
    result=fixed(d)
    require(len(rows)==4*sum(d)==len({x["id"] for x in refs}),"colliding identifiers")
    require(cs.score(rows,refs,{v["id"]:v["ref"] for v in refs})["paired"]["exact_all"]==sum(d),"scoring")
    if record: study.mkdir(mode=0o700)
    digests={}
    for file,docs in [("requests.jsonl",rows),("private-references.jsonl",refs)]:
        path=study/file
        payload=b"".join((pack(x)+"\n").encode() for x in docs)
        if record:
            with path.open("xb") as f: f.write(payload)
            path.chmod(0o400)
        require(path.read_bytes()==payload,"material changed")
        digests[file]=sha(payload)
    pins=[Path(s+".py") for s in ("transfer","column_pairs","column_scores","column_audit",
                                 "channel_grid","place_noise","reading","bound_pair")]
    pins.append(root/"protocol/conditional-prediction.md")
    meta=dict(files=digests,code={f.name:sha(f.read_bytes()) for f in pins},pin=cp.PIN,
              cases=len(rows),questions=len(chosen),source="WikiSQL training projection",
              use="local development only, constructed records, include hypothetical views")
    audited(study/"manifest.json",meta,record)
    require(cs.verified(study)==[rows,refs],"round trip")
    doc=dict(frame=totals,j=J,k=K,forecast=PREDICT,counts=d,result=result)
    audited(root/"checks/transfer.json",dict(doc,manifest=meta),record)
    print(pack(doc))


if __name__=="__main__":
    require(sys.argv[1:] in (["record"],["check"]),"mode")
    run(Path(os.environ["P516_SUPPLY"]),sys.argv[1:]==["record"])
