"""Single, stratified model measurement on answer-free development material only."""
from collections import Counter,defaultdict
from pathlib import Path
from hashlib import sha256
from random import Random
import json
import os
import sys

import reader
SOURCE=Path(__file__).resolve().parent
sys.path[:0]=[str(SOURCE.parent),str(SOURCE.parent/'design'),str(SOURCE.parent/'evidence-union')]
import sample,frame

SIZES=(103,158)
ALLOC=(24,32)
STRATA=("cue","other")
STAGES=("a","b","j")
CAP=14

def require(ok,reason):
    if not ok:
        raise ValueError(reason)

def digest(data):
    return sha256(data).hexdigest()

def token(*x):
    return digest(reader.compact(x).encode())

def rng(*x):
    return Random(int(token("P516 model measurement 1",*x),16))

def partition(rows,cap,random):
    """Saturation order with minimum-load tie break, grow only when necessary."""
    order=sorted(rows)
    random.shuffle(order)
    idx={k:i for i,k in enumerate(order)}
    members=defaultdict(set)
    for k,row in rows.items():
        for x in row["links"]:
            members[x].add(k)
    adj={k:set().union(*(members[v] for v in row["links"]))-{k} for k,row in rows.items()}
    avoid={k:set() for k in rows}
    n=max((len(rows)+cap-1)//cap,max(map(len,members.values()),default=0))
    groups=[[] for _ in range(n)]
    while avoid:
        k=max(avoid,key=lambda x:(len(avoid[x]),len(adj[x]),idx[x]))
        choices=[i for i,g in enumerate(groups) if len(g)<cap and i not in avoid[k]]
        if not choices:
            choices=[len(groups)]
            groups.append([])
        i=min(choices,key=lambda j:(len(groups[j]),j))
        groups[i].append(k)
        del avoid[k]
        for x in adj[k]&avoid.keys():
            avoid[x].add(i)
    for g in groups:
        random.shuffle(g)
    return [g for g in groups if g]

def draw(data,n,seeds):
    require(len(n)==len(seeds)==2 and len(set(seeds))==2,"distinct seeds for the two strata")
    out=[]
    for j,m in enumerate(n):
        frame_j=sorted(k for k,r in data.items() if r["s"]==j)
        require(type(m)==int and 0<m<=len(frame_j),"wrong stratum size")
        rng(seeds[j],"draw",j).shuffle(frame_j)
        out.append(frame_j[:m])
    return out

def exact(cases,n=ALLOC):
    expected=Counter((i+1,u,int(i>=n[0])) for i in range(sum(n)) for u in ("X","Y"))
    actual=Counter((v["pair"],v["side"],v["stratum"]) for v in cases.values())
    require(actual==expected,"lost, swapped or duplicate twin or stratum")

def components(data,field):
    parent={k:k for k in data}
    def root(k):
        while k!=parent[k]:
            parent[k]=parent[parent[k]]
            k=parent[k]
        return k
    owner={}
    for k in sorted(data):
        for x in sorted(data[k][field]):
            parent[root(k)]=root(owner.setdefault(x,k))
    return {k:token(field,root(k))[:16] for k in data}

def complete(plan,n=ALLOC):
    exact(plan["rows"],n)
    expected=Counter((k,z) for k in plan["rows"] for z in STAGES)
    observed=Counter()
    for p in plan["packets"].values():
        require(1<=len(p["keys"])<=CAP,"packet size")
        touched=set()
        for k in p["keys"]:
            d=plan["rows"][k]
            require(touched.isdisjoint(d["links"]) and d["side"]==p["side"],"non-isolated packet")
            touched.update(d["links"])
            observed[k,p["role"]]+=1
    require(expected==observed,"wrong packet multiplicity")

def arrange(data,n,seeds):
    require(len(seeds)==len(set(seeds))==3,"two stratum seeds and separate presentation seed")
    chosen=draw(data,n,seeds[:2])
    steps=components(data,"steps")
    sources=components(data,"source")
    largest=Counter(sources.values()).most_common(1)[0][0]
    salt=seeds[2]
    rows,texts,packets={},{},{}
    for i,q in enumerate(sum(chosen,[]),1):
        r=data[q]
        sides=[0,1]
        rng(salt,q,"side").shuffle(sides)
        for side,j in zip(("X","Y"),sides):
            k=token("row",salt,q,j)[:18]
            paragraphs=list(r["pools"][j])
            rng(salt,q,j,"paragraph").shuffle(paragraphs)
            pool={f"p{j:02d}":dict(title=t,body=b) for j,(t,b) in enumerate(paragraphs,1)}
            texts[k]=dict(id=k,question=r["question"],steps=r["step_text"],pool=pool)
            links=[token("sub",t) for t in r["steps"]]+[token("source",t,b) for t,b in paragraphs]
            rows[k]=dict(pair=i,side=side,stratum=r["s"],hops=len(r["step_text"]),links=links,
                         sub=steps[q],src=sources[q],largest_source=sources[q]==largest,
                         prior_text=r["prior"],swap=rng(salt,k,"swap").randrange(2),
                         internal_key=q,side_index=j)
    for side in ("X","Y"):
        sub={k:v for k,v in rows.items() if v["side"]==side}
        for role in STAGES:
            groups=partition(sub,CAP,rng(salt,side,role,"partition"))
            for j,group in enumerate(groups):
                uid=token("packet",salt,side,role,j)[:10]
                order={}
                for k in group:
                    ids=sorted(texts[k]["pool"])
                    rng(salt,k,role,"display").shuffle(ids)
                    order[k]=ids
                packets[uid]=dict(role=role,side=side,keys=group,order=order)
    plan=dict(rows=rows,packets=packets)
    complete(plan,n)
    return plan,texts

def display(packet,texts):
    rows=[]
    for k in packet["keys"]:
        case=texts[k]
        require(sorted(packet["order"][k])==sorted(case["pool"]),"display mismatch")
        rows.append(dict(case,pool={p:case["pool"][p] for p in packet["order"][k]}))
    return rows

def candidates():
    """Reconstruct the two historical exclusion waves. No labels or outside splits."""
    prior={x["case_uid"] for x in json.loads(sample.pinned(sample.OLD,sample.OLDHASH))}
    seen=set()
    twins=defaultdict(list)
    old=set()
    for line in sample.pinned(sample.Q,sample.QHASH).splitlines():
        row=json.loads(line)
        q=row["question"].strip().lower()
        if row["case_uid"] in prior:
            old.add(q)
            seen.add(row["case_uid"])
        twins[q].append(row)
    historic={r["question"].strip().lower() for r in sample.prepare()[0].values()}
    require(seen==prior and len(twins)==599 and len(old)==116 and len(historic)==24
            and not historic&old,"earlier exclusion mismatch")
    exclude=old|historic
    def steps(row):
        return [(x["id"],x["question"]) for x in row["sub_questions"]]
    def sources(row):
        return [(p["title"],p["paragraph_text"]) for p in row["paragraphs"]]
    q_prev={i for q in exclude for row in twins[q] for i,j in steps(row)}
    materials={p for q in exclude for row in twins[q] for p in sources(row)}
    data={}
    public={}
    for q,pair in sorted(twins.items()):
        require(len(pair)==2 and steps(pair[0])==steps(pair[1]),"unpaired input")
        if q in exclude or any(x in q_prev for x,y in steps(pair[0])):
            continue
        ids,qs=map(list,zip(*steps(pair[0])))
        original=pair[0]["question"]
        require(pair[1]["question"]==original and 2<=len(ids)<=4,"different questions")
        sources_both=list(map(sources,pair))
        require(all(1<=len(s)<=20 and len(s)==len(set(s)) for s in sources_both),"unexpected pool")
        flat=set(sum(sources_both,[]))
        key=token("frame",q)
        public[key]=dict(s=STRATA.index(frame.classify(q,qs)),steps=ids,
                         source=sorted(token("source",a,b) for a,b in flat),prior=bool(flat&materials))
        data[key]=dict(public[key],question=original,step_text=qs,pools=sources_both)
    require(tuple(sum(r["s"]==i for r in data.values()) for i in [0,1])==SIZES,"wrong stratum frame")
    return data,public
