"""Independent numerical checks from raw model receipts. No imports of analysis or grading."""
from collections import Counter,defaultdict
from fractions import Fraction
from pathlib import Path
from hashlib import sha256
from math import comb,isclose
from itertools import product
from functools import lru_cache
from unicodedata import normalize
import json
import os
import re
import sys

def check(x,msg="independent recount"):
    if not x:raise ValueError(msg)

def norm(s):
    return " ".join(normalize("NFC",s).casefold().split())

def roles(b):
    p=b["pins"]
    return [*p["subject"],*p["relation"],*p["scope"],p["value"]]

def positions(refs):
    return {(p,f,i) for p,f,l,r,t in refs for i in range(l,r)}

def row(c,r):
    check(c["id"]==r["id"] and len(r["steps"])==len(c["steps"]))
    n=nx=q=v=0
    states=[]
    for question,s in zip(c["steps"],r["steps"],strict=True):
        state=s["s"]
        dep=[int(x)-1 for x in re.findall("#([0-9]+)",question)]
        if any(i<0 or i>=len(states) for i in dep):
            check(state=="U")
        else:
            check((state=="D")==any(states[i]!="S" for i in dep))
        check(state in ("S","A","U","M","D","I") and s["why"].strip())
        check((state=="S")==bool(s["accepted"]) and (state=="S" or not s["incompatible"]))
        check(state!="I" or bool(s["other_refs"]))
        states.append(state)
        n+=state=="S"
        nx+=bool(s["incompatible"])
        refs=s["other_refs"][:]
        pins=[]
        for b in s["accepted"]+s["incompatible"]:
            refs+=b["refs"]
            pins+=roles(b)
            check(positions(roles(b))<=positions(b["refs"]))
            check(any(a[1]=="body" for a in b["pins"]["relation"]))
            check(b["pins"]["subject"] and (not s["incompatible"] or b["pins"]["scope"]))
        check(not ({norm(b["pins"]["value"][4]) for b in s["accepted"]}&
                   {norm(b["pins"]["value"][4]) for b in s["incompatible"]}))
        for b in s["incompatible"]:
            check(any(b["cue"] in t for t in [question,c["question"],*[c["steps"][j] for j in dep]]))
        for p,f,l,h,t in refs+pins:
            raw=c["pool"][p][f]
            check(t and 0<=l<h<=len(raw) and raw[l:h]==t)
        q+=len(refs)
        v+=len(pins)
    t="qualified" if nx else "supported_only"
    for state,name in [("M","missing"),("I","inapplicable_only"),("A","ambiguous"),("U","unresolved")]:
        if state in states:t=name
    check(t==r["tier"])
    return t,(n,nx,q,v)

def scores(cells):
    den=sum(cells)
    nn,ny,yn,yy=map(lambda x:Fraction(x,den),cells)
    p,q=yy+yn,yy+ny
    observed=nn+yy
    expected=p*q+(1-p)*(1-q)
    pooled=(p+q)/2
    return dict(raw=float(observed),kappa=float((observed-expected)/(1-expected)) if expected!=1 else None,
                pos=float(yy/pooled) if pooled else None,neg=float(nn/(1-pooled)) if pooled<1 else None,
                alpha=float(1-(ny+yn)*(2*den-1)/(4*den*pooled*(1-pooled))) if 0<pooled<1 else None)

@lru_cache(None)
def hyper(N,n,k):
    counts=[comb(n,x)*comb(N-n,k-x) if k>=x else 0 for x in range(n+1)]
    total=comb(N,k)
    check(sum(counts)==total)
    return counts,total

@lru_cache(None)
def frame(least,most):
    # Invert by independently marking feasible latent allocations. Condition on fixed draws.
    lower=262
    upper=upper1=-1
    for a in range(104):
        p,den=hyper(103,24,a)
        for b in range(159):
            q,den2=hyper(158,32,b)
            cdf=[0]
            for z in q:
                cdf.append(cdf[-1]+z)
            left=sum(x*cdf[max(0,min(len(q),most+1-i))] for i,x in enumerate(p))
            right=den*den2-sum(x*cdf[max(0,min(len(q),least-i))] for i,x in enumerate(p))
            if 40*left>den*den2:upper=max(upper,a+b)
            if 20*left>den*den2:upper1=max(upper1,a+b)
            if 40*right>den*den2:lower=min(lower,a+b)
    return [lower,upper],upper1

def within(pin,refs):
    p,f,l,h,_=pin
    return any(p==q and f==s and j<=l and k>=h for q,s,j,k,x in refs)

def same(a,b):
    return all(sorted(a["pins"][r])==sorted(b["pins"][r]) for r in ("subject","relation","scope")) and a["pins"]["value"]==b["pins"]["value"]

def flags(x,options):
    spans=x["refs"]
    v=norm(x["pins"]["value"][4])
    candidates=[b for b in options if norm(b["pins"]["value"][4])==v]
    points=positions(spans)
    old=any(all(within(ref,spans) for ref in o["refs"]) for o in candidates)
    extent=any(positions(o["refs"])<=points for o in candidates)
    match=any(same(x,o) for o in candidates)
    raw=match and all(within(pin,spans) for pin in roles(x))
    typed=match and positions(roles(x))<=points
    return old,extent,raw,typed

def booleans(r):
    s=[x["s"]=="S" for x in r["steps"]]
    x=[len(v["incompatible"])>0 for v in r["steps"]]
    return dict(Q=[all(s) and any(x)],C=[all(s)],S=s,X=x)

def confusions(a,b,key):
    out={}
    for kind in ("Q","C","S","X"):
        nums=[0]*4
        weights=[Fraction(0)]*4
        for k in a:
            r=(Fraction(103,24),Fraction(158,32))[key[k]["stratum"]]
            for x,y in zip(booleans(a[k])[kind],booleans(b[k])[kind],strict=True):
                idx=[(False,False),(False,True),(True,False),(True,True)].index((x,y))
                nums[idx]+=1
                weights[idx]+=r
        weighted=scores(weights)
        del weighted["alpha"]
        out[kind]=dict(cells=nums,**scores(nums),weighted=dict(cells=list(map(float,weights)),**weighted))
    return out

def verify_counts(records,cases):
    keys=[r["id"] for r in records]
    check(len(keys)==len(set(keys))==len(cases) and set(keys)==set(cases),"not exact")
    nums=Counter()
    for r in records:
        k=r["id"]
        tier,(n,x,q,v)=row(cases[k],r)
        nums.update(dict(rows=1,Q=int(tier=="qualified"),C=int(n==len(r["steps"])),S=n,X=x,
                quotes=q,quotes_ok=q,steps=n,steps_ok=n,pins=v,pins_ok=v))
    return dict(nums)

def read(path):
    return json.loads(path.read_bytes())

def sha(path):
    return sha256(path.read_bytes()).hexdigest()

def recover(directory,stages):
    p=directory/"private"
    h=directory/"checks"
    key=read(p/"plan.json")
    meta=key["rows"]
    text=read(p/"selected.json")
    counters=Counter((r["stratum"],r["side"]) for r in meta.values())
    check(counters=={(0,"X"):24,(0,"Y"):24,(1,"X"):32,(1,"Y"):32})
    check(len(text)==112 and set(meta)==set(text))
    ids=defaultdict(list)
    for k,r in meta.items():ids[r["pair"]].append(k)
    check(len(ids)==56 and all(len(v)==2 and {meta[k]["side"] for k in v}=={"X","Y"} and
            len({text[k]["question"] for k in v})==1 and len({meta[k]["stratum"] for k in v})==1
            for v in ids.values()))
    check(len({c["question"].strip().lower() for c in text.values()})==56)
    all_roles=defaultdict(dict)
    for stage in stages:
        issued=read(h/f"issued-{stage}.json")
        locked=read(h/f"receipt-{stage}.json")
        check(issued["time"]<=locked["time"])
        for name,files in issued["inputs"].items():
            base=p/stage/name
            check(all(sha(base/f)==val for f,val in files.items()))
            group=read(base/"cases.json")
            footprint=set()
            for c in group:
                check(c==text[c["id"]])
                all_sources={(v["title"],v["body"]) for v in c["pool"].values()}
                check(footprint.isdisjoint(all_sources))
                footprint.update(all_sources)
            who="f" if stage=="review" else key["packets"][name]["role"]
            file=p/"receipts"/stage/name/"return.jsonl"
            check(sha(file)==sha(base/"return.jsonl")==locked["commits"][name]["sha256"])
            for line,c in zip(file.read_bytes().splitlines(),group,strict=True):
                x=json.loads(line)
                k=x["id"]
                check(k not in all_roles[who] and k==c["id"])
                all_roles[who][k]=x
    for d in all_roles.values():
        check(set(d)==set(text))
    return text,meta,all_roles

def before(directory):
    cases,meta,rec=recover(directory,["initial"])
    a,b=rec["a"],rec["b"]
    pre=read(directory/"checks/pre.json")
    res=confusions(a,b,meta)
    for z in res:
        stats=pre["agreement"]["statistics"][z]
        for mode,data in [("raw",{k:x for k,x in res[z].items() if k!="weighted"}),("weighted",res[z]["weighted"])]:
            for key,v in data.items():
                w=stats[mode][key]
                eq=lambda v,w:v==w if v is None or w is None else isclose(v,w,abs_tol=1e-12)
                check(all(eq(x,y) for x,y in zip(v,w,strict=True)) if key=="cells" else eq(v,w),z+key)
    counts={k:verify_counts(list(t.values()),cases) for k,t in rec.items()}
    for k,n in counts.items():check(n==pre["counts"][k]["totals"])
    return dict(confusions=res,counts=counts,independent_recount=True)

RULES=("excerpt_original","extent","binding_original","binding_new")

def reformat(c,g,mode):
    if mode=="baseline":return g
    a=g["pins"]["subject"][0]
    b=g["pins"]["value"]
    out=[]
    for p,f,start,end,t in g["refs"]:
        if mode=="broad":
            s=c["pool"][p][f]
            out.append([p,f,0,len(s),s])
            continue
        check(mode=="split")
        legal=[k for k in range(1,len(t)) if t[:k].strip() and t[k:].strip() and
               not ([p,f]==b[:2] and b[2]<start+k<b[3])]
        interior=[k for k in legal if [p,f]==a[:2] and a[2]<start+k<a[3]]
        if not legal:
            out.append([p,f,start,end,t])
        else:
            cut=min(interior or legal,key=lambda j:abs(j-len(t)/2))
            out.extend([[p,f,start,start+cut,t[:cut]],[p,f,start+cut,end,t[cut:]]])
    return dict(g,refs=out)

def single(C,sources,target,slack,mode):
    views=[reformat(C,s["accepted"][0],mode) for s in sources["steps"]]
    budget=len(views)+slack
    invalid=len({x[0] for d in views for x in d["refs"]})>budget
    failed=invalid or any(r["incompatible"] and not d["pins"]["scope"]
                           for d,r in zip(views,target["steps"],strict=True))
    result={k:[] for k in RULES}
    no_raw=False
    for r,d in zip(target["steps"],views,strict=True):
        v=d["pins"]["value"]
        no_raw|=not within(v,d["refs"])
        for opt in r["accepted"]+r["incompatible"]:
            no_raw|=not within(opt["pins"]["value"],opt["refs"])
            for p,f,l,h,t in opt["refs"]:
                raw=C["pool"][p][f]
                no_raw|=(raw.find(t)!=raw.rfind(t))
        for key,ok in zip(RULES,flags(d,r["accepted"]),strict=True):
            result[key].append(ok and not invalid)
    if failed or no_raw:result["excerpt_original"]=None
    if failed:result["extent"]=None
    return result

def expected_yield(raw,meta,ambiguous=False):
    situations=Counter()
    chosen=defaultdict(list)
    for k,r in raw.items():
        record=meta[k]
        fixed=r["tier"]=="qualified"
        possible=fixed or r["tier"]=="unresolved" or (ambiguous and r["tier"]=="ambiguous")
        chosen[(record["stratum"],record["pair"])].append((fixed,possible))
    counts=[0,0]
    estimates=[Fraction(0),Fraction(0)]
    for (g,p),a in chosen.items():
        check(len(a)==2)
        for i in [0,1]:
            if any(x[i] for x in a):
                counts[i]+=1
                estimates[i]+=(Fraction(103,24),Fraction(158,32))[g]
    ci,upper=frame(*counts)
    return dict(pair_sample_range=counts,pair_expansion_range=list(map(float,estimates)),
                pair_frame_95=ci,pair_one_sided_upper=upper)

def after(directory):
    cases,meta,rec=recover(directory,["initial","independent","review"])
    post=read(directory/"checks/post.json")
    detail=read(directory/"private/directions.json")
    rec["f"]={k:r["record"] for k,r in rec["f"].items()}
    for z in ("j","f"):
        check(verify_counts(list(rec[z].values()),cases)==post["counts"][z]["totals"])
    estimates={}
    for z in rec:
        estimates[z]=expected_yield(rec[z],meta)
        for k,v in estimates[z].items():
            check(v==post["yield_by_reader"][z][k],"yield: "+z+" "+k)
    for k,v in expected_yield(rec["f"],meta,True).items():
        check(v==post["final_include_ambiguous_as_unknown"][k])
    checks=Counter()
    for cost,rows in detail["directions"].items():
        ids=set()
        for item in rows:
            i,j,phase=item["id"],item["direction"],item["phase"]
            check((i,j,phase) not in ids)
            ids.add((i,j,phase))
            role="f" if phase=="common" else ("a" if j=="b" else "b")
            for mode in ("baseline","split","broad"):
                expected=single(cases[i],rec[j][i],rec[role][i],int(cost),mode)
                for rule,seq in expected.items():
                    g=item[mode][rule]
                    check((seq is None)==(g is None),"availability")
                    if seq is None:continue
                    ok=[x==["accepted"] for x in g["groups"]]
                    check(ok==seq,"decisions")
                    checks["group_comparisons"]+=len(seq)
                    checks["direction_grades"]+=1
                    check(g["score"]==sum(ok)/len(ok))
        request=set()
        for k in cases:
            if all(booleans(rec[z][k])["C"][0] for z in ("a","b")):
                for z in ("a","b"):
                    request.add((k,z,"pre"))
                    if booleans(rec["f"][k])["C"][0]:
                        request.add((k,z,"common"))
        check(request==ids)
    return dict(checked=dict(checks),estimates=estimates,independent_recount=True)

if __name__=="__main__":
    directory=Path(os.environ["P516_AGENT_STUDY"])
    print(json.dumps({"pre":before,"post":after}[sys.argv[1]](directory),sort_keys=True,indent=2))
