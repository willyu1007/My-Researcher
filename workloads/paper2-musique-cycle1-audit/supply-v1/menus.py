"""Fractional coverage by priced stars. Exact separate primal and dual checks."""
from fractions import Fraction as F
from itertools import combinations
from collections import Counter
from pathlib import Path
from functools import lru_cache
import os
import sys

from public_sample import require
from collect import audited
from information import jsonable
from slates import graph,regular,cycle,cliques,rook,triangular


@lru_cache(None)
def intact(n):
    require(n>=4 and n%2==0,"even slate universe required")
    return graph(range(n),lambda i,j:i^1!=j)


def valid(g,S,x,z):
    n=len(g)
    require(x>=1 and len(S)==len(set(S))==1+len(g[0]) and set(S)<=set(range(n)) and
            len(z)==n and min(z)>=0,"bad price inputs")


def primal(g,S,x,z):
    valid(g,S,x,z)
    cover=[z[j]*x for j in range(len(g))]
    for j,row in enumerate(g):
        for i in row:
            cover[i]+=z[j]
    require(cover[S[0]]>=x and all(cover[j]>=1 for j in S[1:]),"uncovered target")
    return sum(z)


def dual(g,S,x,y):
    valid(g,S,x,y)
    require(all(x*y[i]+sum(y[j] for j in row)<=1 for i,row in enumerate(g)),"overweight center")
    return x*y[S[0]]+sum(y[j] for j in S[1:])


def exact(g,S,x):
    x=F(x)
    m,s=len(g),len(S)
    basis=list(range(s,s+m))
    tab=[([x if j==i else F(j in row) for j in S]+
          [F(i==j) for j in range(m)]+[F(1)]) for i,row in enumerate(g)]
    tab.append([-x]+[-F(1)]*(s-1)+[F(0)]*(m+1))
    while min(tab[-1][:-1])<0:
        k=next(j for j,z in enumerate(tab[-1]) if z<0)
        _,_,i=min((row[-1]/row[k],basis[i],i) for i,row in enumerate(tab[:-1]) if row[k]>0)
        base=tab[i][k]
        tab[i]=[v/base for v in tab[i]]
        basis[i]=k
        for j,row in enumerate(tab):
            if i!=j and row[k]:
                tab[j]=[z-row[k]*v for v,z in zip(tab[i],row,strict=True)]
    y=[F(0)]*m
    for col,row in zip(basis,tab[:-1],strict=True):
        if col<s:
            y[S[col]]=row[-1]
    w=tab[-1][s:-1]
    require(tab[-1][-1]==primal(g,S,x,w)==dual(g,S,x,y),"duality gap")
    return tab[-1][-1]


def pair_witness(m,i,j,x):
    g=intact(m)
    x=F(x)
    S=(i,)+tuple(t for t in range(m) if t not in (i,j))
    z=[F(0)]*m
    if x<=2:
        z[j^1]=F(1)
        z[i]+=(x-1)/x
    else:
        z[i]=F(1)
        z[i^1]=1/x
    p=primal(g,S,x,z)
    if x==2 and j!=(i^1):
        y=[F(0)]*m
        y[i]=y[i^1]=F(1,2)
        require(dual(g,S,x,y)==p,"pair lower")
    return p


def allpairs():
    # All unrestricted first/list actions in each graph. The finite grid does
    # not assert a maximum over real prices except for proved families.
    graphs={f"cycle-{m}":cycle(m) for m in range(4,9)}
    graphs.update({f"opposite-{m}":intact(m) for m in (4,6,8)})
    graphs.update({f"partition-{k}-{s}":cliques(k,s) for k,s in ((2,2),(3,2),(2,3),(3,3))})
    graphs["rook-3"]=rook(3)
    graphs["triangle-4"]=triangular(4)
    result={}
    count=0
    for name,g in graphs.items():
        m=len(g)
        size=len(g[0])+1
        data={}
        for x in (F(1),F(5,4),F(3,2),F(2),F(3),F(5),F(10)):
            best=F()
            for a in range(m):
                for J in combinations((j for j in range(m) if j!=a),size-1):
                    value=exact(g,(a,*J),x)
                    best=max(best,value)
                    count+=1
                    if name.startswith("opposite"):
                        deleted=next(j for j in range(m) if j!=a and j not in J)
                        require(value<=pair_witness(m,a,deleted,x)<=F(3,2),"wrong cover bound")
            if name.startswith("partition"):
                require(best<=min(m//size,size) and (x!=1 or best==min(m//size,size)),"partition")
            data[str(x)]=best
        result[name]=data
    return dict(problems=count,values=result)


if __name__=="__main__":
    data=jsonable(allpairs())
    audited(Path(os.environ["P516_SUPPLY"])/"checks/menus.json",data,sys.argv[1:]==["capture"])
    print(data["problems"],data["values"]["opposite-6"])
