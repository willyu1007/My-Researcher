"""Rational checks and enclosures for path information. No numeric solver or fitted reader."""
from collections import Counter
from fractions import Fraction as F
from functools import lru_cache
from itertools import combinations
from math import comb,prod
from pathlib import Path
import os,sys

from collect import read,audited
from public_sample import require
from information import bits,jsonable
import row_path as p


def weights(sizes):
    require(sizes and all(type(m)==type(k)==int and m>=3 and k>0
                          for m,k in sizes.items()),"missing paths")
    return {m:F(k,sum(sizes.values())) for m,k in sizes.items()}


def enclose(lo,hi,**k):
    require(0<=lo<=hi<lo+F(1,10**12),"imprecise enclosure")
    return dict(lo=lo,hi=hi,bits=float(hi),**k)


def last(sizes):
    w=weights(sizes)
    cut=sum(v*p.early(m) for m,v in w.items())
    return enclose(*bits([(v/m,n) for m,v in w.items() for n in p.cover(m,3) if n>1]),threshold=cut)


def limit(sizes):
    return enclose(*bits([(v,m) for m,v in weights(sizes).items()]))


def reference(x):
    return (x*x+x/2)/(x*x+x+1)


def root(f,u):
    lo,hi=F(7,4),F(2)
    require(f(lo)<=u<1,"outside certified branch")
    while f(hi)<u:
        hi*=2
    for _ in range(54):
        x=(lo+hi)/2
        if f(x)<u:
            lo=x
        else:
            hi=x
    return hi


@lru_cache(None)
def validate(m,x):
    plan=p.tight_price(m,x)
    require(p.certify_price(m,x,plan)==p.gain(m,x),"wrong derivative")
    return prod(plan["tilt"])


def price(sizes,u):
    w=weights(sizes)
    def average(x):
        return sum(v*p.gain(m,x) for m,v in w.items())
    x=root(average,u)
    y=root(reference,u)
    data=[(v,m/(x*x+x+1)) for m,v in w.items()]
    data.extend((v/m,validate(m,x)) for m,v in w.items())
    low=bits(data+[(2*u,x)])[0]
    high=bits(data+[(2*average(x),x)])[1]
    ref=bits([(v,m/(y*y+y+1)) for m,v in w.items()]+[(2*reference(y),y)])[1]
    require(ref<low,"missing strict boundary cost")
    return enclose(low,high,x=x,achieved=average(x),relaxed=float(ref),gap_min_bits=float(low-ref))


def first_break():
    law=[(F(3,7),range(5)),(F(3,7),range(2,7)),(F(1,7),(0,1,5,6))]
    z=[sum(w for w,sel in law if i in sel) for i in range(7)]
    dual=[1/(7*v) for v in z]
    require(p.maximize(dual,6)[0]==1 and all(len({k for i in J for k in (i,i+1)})==6
                                                   for w,J in law),"not optimal")
    lo,hi=bits([(F(1,7),1/v) for v in z])
    win=bits([(F(1,7),n) for n in p.cover(7,5)])[0]
    return enclose(lo,hi,delta_bits=float(win-hi),exposure=z)


def failures():
    # Two classes with equal dual load on windows and on a separated block.
    dual=[F(3,14)]*2+[F(1,7)]*4+[F(3,14)]*2
    matched=[]
    for u in combinations(range(9),7):
        J=p.edges(u)
        wt=sum(dual[i] for i in J)
        require(wt<=1,"invalid two-weight candidate")
        if wt==1:
            matched.append(J)
    # Equal exposure at 2,3,4,5 would force every tight nonwindow out of the mixture.
    require(all(sum(i in J for i in (2,5))>=sum(i in J for i in (3,4)) and
                (3 in J and 4 in J or sum(i in J for i in (2,5))>sum(i in J for i in (3,4)))
                for J in matched) and len(set(dual[2:6]))==1 and 1/(8*dual[3])==F(7,8),
            "unproved contradiction")
    return dict(dual=dual,tight=matched)


def suite():
    audit=Counter()
    for m in range(1,51):
        for t in range(1,m+1):
            r=p.proof(m,t)
            audit["pairs"]+=1
            audit["failures"]+=not r["ok"]
            if m<=15:
                require(r["max"]==p.exhaust(m,t),"bad window phase")
                audit["brute_pairs"]+=1
                audit["vertex_subsets"]+=comb(m+1,t+1)
        if m<3:
            continue
        require(p.early(m)==p.verify_uniform(m),"bad threshold")
        audit["early"]+=1
        for x in (F(1),F(6,5),F(3,2),F(13,8),F(7,4),F(2),F(3),F(5),F(11)):
            exterior=x>1 and (x*x>=3 if m==5 else x*x>=x+1)
            if m<=19:
                z=p.exact_tilt(m,x) if exterior else p.tilt(m,x)
                p.check_dual(m,x,z)
                audit["dual"]+=1
                audit["unique_shapes_per_price"]+=len(p.shapes(m))
                audit["rank_pairs_per_price"]+=comb(m+1,4)*6
            if exterior:
                validate(m,x)
                audit["primal"]+=1
    return dict(tests=audit,first=first_break(),failed_cap=failures())


def rates(sizes):
    return dict(last=last(sizes),p75=price(sizes,F(3,4)),p90=price(sizes,F(9,10)),full=limit(sizes))


def combine(root,record):
    sections={"unit":{m:rates({m:1}) for m in range(3,20)}}
    for key in ("annual","tabel"):
        source=read(root/f"checks/{key}.json")
        sizes={int(n)-1:k for n,k in source["sizes"].items()}
        require(sum(m*k for m,k in sizes.items())==source["overlapping"],"bad edge count")
        allcosts=rates(sizes)
        n=sum(sizes.values())
        separate={}
        for level,case in allcosts.items():
            by_page=sum(F(v,n)*sections["unit"][m][level]["hi"] for m,v in sizes.items())
            require(case["lo"]<=by_page,"common > separate")
            separate[level]=float(by_page)
        phases={t:list(sum(v for m,v in sizes.items() if m>=t and p.admissible(m,t)==ok)
                       for ok in (True,False)) for t in range(1,20)}
        sections[key]=dict(sizes=sizes,pages=n,equal_pages=allcosts,separate=separate,
            equal_edges=rates({m:m*v for m,v in sizes.items()}),windows=phases)
    payload=jsonable(dict(suite=suite(),rates=sections))
    audited(root/"checks/row-path.json",payload,record)
    print(payload["suite"]["tests"])
    for key in ("annual","tabel"):
        print(key,{k:(round(v["bits"],7),round(v.get("gap_min_bits",0),7))
                   for k,v in sections[key]["equal_pages"].items()})


if __name__=="__main__":
    require(sys.argv[1:] in (["record"],["check"]),"record/check")
    combine(Path(os.environ["P516_SUPPLY"]),sys.argv[1]=="record")
