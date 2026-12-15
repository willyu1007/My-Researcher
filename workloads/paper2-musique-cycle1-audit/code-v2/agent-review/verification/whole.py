"""Second check of the strong-return lift, all pairs including unused ones."""
from collections import Counter
from fractions import Fraction as F
from itertools import combinations,product
import json
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/"evidence-union"))
from affine import encode,slopes
from shared import bounds
from verify_keys import anchor
from grading import readout_key,binding_score

def ensure(x):
    if not x:
        raise ArithmeticError("mismatch in all-pairs boundary check")

def bands(pairs,scale,m):
    # Solve against every rival independently, without an additive top-r screen.
    ans={}
    for B,(u,w) in pairs.items():
        l,r,left,right=F(1),F(2),True,True
        for A,(a,c) in pairs.items():
            gap=scale*(m+(3-m)*(2-len(set(A)&set(B))))
            v=a-u
            d=gap+w-c
            if not v:
                if d<0 or (m and d==0):break
                continue
            if v>0 and v*r>=d:
                r,right=F(d,v),not m
            elif v<0 and v*l>=d:
                l,left=F(d,v),not m
            if l>r or (l==r and not (left and right)):break
        else:
            ans[B]=l,r,left,right
    return ans

def active(bands,t):
    return {k for k,(l,r,a,b) in bands.items()
            if (l<t or l==t and a) and (t<r or r==t and b)}

def true_formula(cnf):
    ids={abs(i) for r in cnf for i in r}
    return any(all(any((x>0)==(abs(x) in subset) for x in r) for r in cnf)
               for k in range(len(ids)+1) for subset in combinations(ids,k))

def returns(seq,labels):
    pos=[i for i,row in enumerate(seq) if all(labels[x] for x in row)]
    return bool(pos) and any(all(not labels[x] for x in seq[i]) for i in range(min(pos)+1,max(pos)))

def make_keys(tokens,lookup,n):
    c,first,sentences=anchor(tokens,n)
    args=dict(inspections=n,passages=2,slots=2)
    allp=list(c["pool"])
    def ref(p,start,stop):
        p=str(p)
        return [p,"body",start,stop,c["pool"][p]["body"][start:stop]]
    for j in range(1,n):
        c["pool"][str(j)]["body"]="A visits B. B pays 8% in 2002."
    docs={}
    keys={}
    for u,v in combinations(range(n),2):
        t=(u,v)
        if u:
            a=dict(subject=[ref(u,0,1)],relation=[ref(u,2,8)],value=ref(u,9,10),scope=[])
            b=dict(subject=[ref(v,12,13)],relation=[ref(v,14,18)],value=ref(v,19,21),scope=[ref(v,25,29)])
            d=[dict(step=1,pins=a,refs=[ref(u,0,11)]),dict(step=2,pins=b,refs=[ref(v,12,30)])]
        else:
            s=len(c["pool"]["0"]["body"])
            f=[ref(0,0,s)] if v%2 else [ref(0,0,1),ref(0,1,s)]
            d=[dict(step=1,pins=first,refs=f),dict(step=2,pins=sentences[lookup[t]],refs=f)]
        docs[t]=dict(id=c["id"],inspected=allp,selected=[str(u),str(v)],claims=d)
        keys[t]=readout_key(c,docs[t],**args)
    ensure(len(set(keys.values()))==len(tokens)+(n-1)*(n-2)//2)
    ensure(max(Counter(keys.values()).values())<=2)
    def test(assignment):
        good=[sentences["reserve"]]+[sentences[x] for x in tokens if assignment[x]]
        label=dict(id=c["id"],groups=[dict(step=1,accepted=[first],incompatible=[]),
                                    dict(step=2,accepted=good,incompatible=[sentences["stop"]])])
        for t,d in docs.items():
            grade=binding_score(c,label,d,**args)
            ensure(not grade["invalid_query"] and not any("invalid" in g for g in grade["groups"]))
            ensure((grade["fidelity"]==1)==(t in lookup and assignment[lookup[t]]))
        return len(docs)
    return test

def verify(cnf):
    rows,fixed=encode(cnf)
    items,labels=slopes(rows)
    tokens=list(dict.fromkeys(labels.values()))
    unknown=[x for x in tokens if x not in fixed]
    k=len(rows)
    n=len(items)
    unit=8*k*(n-1)
    pairs={}
    for i,j in combinations(range(n),2):
        a=(items[i][0]+items[j][0])*unit
        c=(items[i][1]+items[j][1])*unit
        ensure(int(a)==a and int(c)==c)
        pairs[i,j]=int(a)*(k-1),int(c+a*(2-k))
    result=dict(clauses=cnf,unavoidable=not true_formula(cnf),pairs=len(pairs),items=n,
                unknown=len(unknown),regimes=[],engine_calls=0,assignments_checked=0)
    checker=make_keys(tokens,labels,n)
    paths=[]
    for m in (1,0):
        bands_here=bands(pairs,unit,m)
        ensure(set(bands_here)==set(labels))
        sites={1+F(i,2*(k-1)) for i in range(2*k-1)}
        points=sorted(sites|{t for b in bands_here.values() for t in b[:2]})
        probes=sorted(set(points)|{(l+r)/2 for l,r in zip(points,points[1:])})
        seq=[]
        ties=0
        for t in probes:
            active_here=active(bands_here,t)
            z=1+(k-1)*(t-1)
            ix=next(i for i in range(1,k+1) if abs(i-z)<=F(1,2))
            row={labels[p] for p in active_here}
            ensure(row>=rows[ix-1] and (z!=ix or row==rows[ix-1]))
            seq.append(row)
            vals={p:pairs[p][0]*t.numerator+pairs[p][1]*t.denominator for p in labels}
            top=max(vals.values())
            edge=top-3*unit*t.denominator
            ties+=sum(y==edge for y in vals.values())
            ensure(active_here=={p for p,y in vals.items() if (y>edge if m else y>=edge)})
        for x in tokens:
            ensure(sum(x in row and (i==0 or x not in seq[i-1]) for i,row in enumerate(seq))<=2)
        ensure(bounds(seq,fixed,method="windows",max_states=300000)["unavoidable"]==result["unavoidable"])
        result["regimes"].append(dict(m=m,eta="1" if m else "3/2",exact_ties=ties,sites=len(seq)))
        paths.append(seq)
    if len(unknown)<=7:
        family=product((False,True),repeat=len(unknown))
    else:
        family=[(b,)*len(unknown) for b in (False,True)]+[tuple(i%2==0 for i in range(len(unknown)))]
    for values in family:
        a=fixed|dict(zip(unknown,values))
        ensure(all(returns(rows,a)==returns(path,a) for path in paths))
        result["engine_calls"]+=checker(a)
        result["assignments_checked"]+=1
    return result

if __name__=="__main__":
    bank=[[[1]], [[-1]], [[1],[-1]], [[1,1]], [[1,-1]], [[1,2],[-2]],
          [[1,2],[-1,2],[1,-2],[-1,-2]], [[1,2,3],[-1],[-2],[-3]],[[1,1,-1],[2,-1]], [[1,2],[-2,3],[-3,1]]]
    checks=[verify(f) for f in bank]
    print(json.dumps(dict(scope="Constructed only. Free machine references without semantic constraints.",
        cases=checks,calls=sum(x["engine_calls"] for x in checks),
        assignments=sum(x["assignments_checked"] for x in checks),
        comparisons=sum(len(x["regimes"])*x["pairs"] for x in checks),
        ties_by_threshold=[sum(x["regimes"][i]["exact_ties"] for x in checks) for i in [0,1]],
        probes=sum(t["sites"] for x in checks for t in x["regimes"])),indent=2,sort_keys=True))
