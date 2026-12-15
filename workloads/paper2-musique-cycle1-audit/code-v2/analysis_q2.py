"""Read submitted records only after four commitments. No proxy access in this module."""
from collections import Counter,defaultdict
from hashlib import sha256
from pathlib import Path
from statistics import NormalDist
import json, math
from measurement import adjudicable, norm, score
from sample import HERE, READERS, prepare, pack


def wilson(k,n):
    z=NormalDist().inv_cdf(.975)
    p=k/n
    m=(p+z*z/(2*n))/(1+z*z/n)
    h=z*math.sqrt(p*(1-p)/n+z*z/(4*n*n))/(1+z*z/n)
    return [max(0,m-h),min(1,m+h)]


def _measures(table):
    nn,ny,yn,yy=table
    n=nn+ny+yn+yy
    diff=ny+yn
    total=2*yy+diff
    exp=(yy+yn)*(nn+yn)+(yy+ny)*(nn+ny)
    return {"raw":1-diff/n,"kappa":1-n*diff/exp if exp else None,
            "alpha":1-(2*n-1)*diff/(total*(2*n-total)) if 0<total<2*n else None,
            "positive_agreement":2*yy/total if total else None,
            "negative_agreement":2*nn/(2*n-total) if 2*n>total else None}


def agreement(t):
    n=sum(t)
    return {"table_nn_ny_yn_yy":list(t),"n":n,"wilson_naive":wilson(t[0]+t[3],n),**_measures(t)}


def verify(manifest,expected):
    raw=(HERE/manifest).read_bytes()
    if sha256(raw).hexdigest()!=expected:
        raise ValueError(f"changed commitment {manifest}")
    for line in raw.decode().splitlines():
        wanted,rel=line.split("  ",1)
        if sha256((HERE/rel).read_bytes()).hexdigest()!=wanted:
            raise ValueError(f"changed file {rel}")


def load_submissions():
    verify("protocol/lock.sha256","eddc59bd658b3899b4a5f7a29c014e16957b5708185ba14b588e40b29c3f221e")
    verify("private/receipts.sha256","1317d7f04203d4994fe7edd8b0c24d0d64768f773c02c7af4ab37c30e467f807")
    data,links,meta=prepare()
    notes,paired,counts={},defaultdict(list),{}
    for reader,side in READERS.items():
        records=notes[reader]={}
        path=HERE/"private"/"pilot"/reader
        for ref in (HERE/"human"/reader).rglob("*"):
            if ref.is_file() and ref.read_bytes()!=(path/ref.relative_to(HERE/"human"/reader)).read_bytes():
                raise ValueError("reader inputs diverged")
        want={k for k,r in links.items() if r["side"]==side}
        raw=[json.loads(l) for l in (path/"responses.jsonl").read_text().splitlines()]
        if len(raw)!=len(want) or {x["id"] for x in raw}!=want:
            raise ValueError(f"unusable records for {reader}, stop rather than drop")
        counts[reader]=c=Counter()
        for x in raw:
            k=x["id"]
            rec=adjudicable(data[k],x)
            records[k]=rec
            paired[k].append(rec)
            for a,b in zip(x["steps"],rec["groups"]):
                loc=[r for w in b["accepted"]+b["incompatible"] for r in w["refs"]]+b["other_refs"]
                c["submitted_quotes"]+=len(a.get("refs",[]))+len(a.get("contrast",{}).get("refs",[]))+sum(len(w["refs"]) for w in a.get("alternatives",[]))
                c["matched_quotes"]+=sum(data[k]["pool"][p][f][l:r]==q for p,f,l,r,q in loc)
                c["claimed_S"]+=a["s"]=="S"
                c["verified_S"]+=bool(b["accepted"] and all(w["refs"] for w in b["accepted"]))
    return data,links,notes,dict(paired),counts


def components(links):
    hops={a["pair"]:set(a["steps"]) for a in links.values()}
    groups=[]
    for i,steps in sorted(hops.items()):
        connected=[g for g in groups if any(hops[j]&steps for j in g)]
        groups=[g for g in groups if g not in connected]+[set([i]).union(*connected)]
    return groups


def bootstrap(tables,clusters,n=10000,seed=5162026):
    from random import Random
    rng=Random(seed)
    contributions=[tuple(sum(tables[k][j] for k in group) for j in range(4)) for group in clusters]
    values={k:[] for k in _measures(contributions[0])}
    for _ in range(n):
        table=[sum(col) for col in zip(*rng.choices(contributions,k=len(contributions)))]
        for key,v in _measures(table).items():
            if v is not None:
                values[key].append(v)
    def pct(arr,p):
        x=(len(arr)-1)*p
        return arr[int(x)]+(x-int(x))*(arr[math.ceil(x)]-arr[int(x)])
    out={"resamples":n,"seed":seed,"clusters":len(clusters)}
    for k,arr in values.items():
        arr.sort()
        out[k]={"valid":len(arr),"undefined_fraction":(n-len(arr))/n,
                "p025_p975":[pct(arr,.025),pct(arr,.975)] if arr else None}
    return out

from copy import deepcopy


def tag(key,u):
    return f"{key[u]['pair']:02}{key[u]['side']}"


def advisory(data,key,paired):
    decisions=json.loads((HERE/"protocol/source-review.json").read_text())["cases"]
    out={}
    for u,(a,b) in paired.items():
        decision=decisions.get(tag(key,u),{})
        choice=decision.get("choice","first")
        r=deepcopy(b if choice=="second" else a)
        if choice=="alias":
            r["groups"][0]["accepted"].append(deepcopy(b["groups"][0]["accepted"][0]))
        elif choice=="unresolved_version":
            r=adjudicable(data[u],{"id":u,"steps":[{"s":"U","why":decision["why"]},
                                               {"s":"D","why":"version unresolved"}]})
        r["source_review"]=decision or {"choice":"preserve","why":"No material disagreement at step and eligibility level."}
        out[u]=r
    return out


def preaudit(paired,key):
    tables={k:defaultdict(lambda:[0]*4) for k in ("Q","C","S","X")}
    def put(m,i,a,b):
        tables[m][i][int(a)*2+int(b)]+=1
    for u,(a,b) in paired.items():
        i=key[u]["pair"]
        put("Q",i,a["qualified"],b["qualified"])
        put("C",i,a["complete"],b["complete"])
        for g,h in zip(a["groups"],b["groups"]):
            put("S",i,g["s"]=="S",h["s"]=="S")
            put("X",i,bool(g["incompatible"]),bool(h["incompatible"]))
    return {m:{**agreement([sum(z) for z in zip(*table.values())]),
               "pairs":bootstrap(table,[{x} for x in sorted(table)]),
               "linked":bootstrap(table,components(key))} for m,table in tables.items()}


def assertions(label):
    return [{"step":g["step"],**deepcopy(g["accepted"][0])} for g in label["groups"]]


def as_submission(case,claims):
    ids=sorted({r[0] for c in claims for r in c.get("refs",[])})
    return {"id":case["id"],"inspected":list(case["pool"]),"selected":ids,"claims":claims}


def replay(case,label):
    def run(cs):
        return score(case,label,as_submission(case,cs))["fidelity"]
    claims=assertions(label)
    controls={"reference":run(claims),"empty":run([]),"duplicate":run(claims+claims),
              "abstain":run([{"step":c["step"],"abstain":True} for c in claims]),
              "omitted":[],"bad_offset":[],"both":[],"wrong_only":[],"alternative":[]}
    for i,g in enumerate(label["groups"]):
        def replace(c):
            return claims[:i]+[c]+claims[i+1:]
        controls["omitted"].append(run(claims[:i]+claims[i+1:]))
        bad=deepcopy(claims[i])
        bad["refs"][0][2]+=1
        controls["bad_offset"].append(run(replace(bad)))
        for alt in g["accepted"][1:]:
            controls["alternative"].append(run(replace({"step":g["step"],**alt})))
        for alt in g["incompatible"]:
            wrong={"step":g["step"],"value":alt["value"],"refs":alt["refs"]}
            controls["both"].append(run(claims+[wrong]))
            controls["wrong_only"].append(run(replace(wrong)))
    return controls

