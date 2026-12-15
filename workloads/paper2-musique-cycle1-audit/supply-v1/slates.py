"""Two mandated score gaps. Exact small regular graphs and critical rank witnesses."""
from fractions import Fraction as F
from itertools import combinations
from math import gcd,lcm
from collections import Counter
from pathlib import Path
import os
import sys

from collect import audited
from information import jsonable
from public_sample import require


def regular(n,k):
    """Simple labeled k-regular graphs, lowest incomplete vertex first."""
    if n*k%2 or not 0<=k<n:
        return
    rows=[set() for _ in range(n)]
    def fill(i):
        if i==n:
            yield tuple(tuple(sorted(t)) for t in rows)
            return
        candidates=[j for j in range(i+1,n) if len(rows[j])<k]
        for take in combinations(candidates,k-len(rows[i])):
            rows[i].update(take)
            for j in take:
                rows[j].add(i)
            if all(k-len(rows[j])<=n-2-i for j in range(i+1,n)):
                yield from fill(i+1)
            for j in take:
                rows[j].remove(i)
            rows[i].difference_update(take)
    yield from fill(0)


def graph(vertices,adjacent):
    return tuple(tuple(j for j,y in enumerate(vertices) if x!=y and adjacent(x,y)) for x in vertices)


def cycle(n):
    return graph(range(n),lambda x,y:(x-y)%n in (1,n-1))


def cliques(k,s):
    return graph(range(k*s),lambda x,y:x//s==y//s)


def layers(n):
    return graph(range(2*n),lambda x,y:x//n==y//n or x%n==y%n)


def rook(r,c=None):
    c=c or r
    return graph(range(r*c),lambda x,y:x//c==y//c or x%c==y%c)


def triangular(n):
    return graph(list(combinations(range(n),2)),lambda x,y:bool(set(x)&set(y)))


def clusters(g):
    closed=[{i,*row} for i,row in enumerate(g)]
    return all(closed[i]==closed[j] for i,row in enumerate(g) for j in row)


def profile(g,a,b):
    a,b=F(a),F(b)
    m,s=len(g),len(g[0])+1
    require(a>0 and b>0 and 2<=s<m and all(len(set(row))==len(row)==s-1 and
            i not in row and all(0<=j<m and i in g[j] for j in row) for i,row in enumerate(g)),
            "invalid closed-neighborhood graph")
    t=(a+s*b)/m
    return [[a*(j==i)+b*(j in row or j==i)-t for j in range(m)] for i,row in enumerate(g)]


def psd_rank(matrix):
    """Symmetric Schur elimination with a common positive integral rescaling.
    Return None for an indefinite matrix or a negative pivot.
    """
    n=len(matrix)
    require(all(len(row)==n and all(matrix[i][j]==matrix[j][i] for j in range(i))
                for i,row in enumerate(matrix)),"matrix not symmetric")
    d=lcm(*(v.denominator for row in matrix for v in row))
    x=[[int(v*d) for v in row] for row in matrix]
    r=0
    while x:
        a,tail=x[0][0],x[0][1:]
        if a<0 or a==0 and any(tail):
            return None
        if not a:
            x=[row[1:] for row in x[1:]]
            continue
        r+=1
        x=[[a*t-row[0]*u for t,u in zip(row[1:],tail)] for row in x[1:]]
        g=gcd(*(t for row in x for t in row))
        if g>1:
            x=[[t//g for t in row] for row in x]
    return r


def semidefinite(matrix):
    return psd_rank(matrix) is not None


def check(g,a,b):
    a,b=F(a),F(b)
    z=profile(g,a,b)
    m,s=len(g),len(g[0])+1
    L=a+b-(a+s*b)/m
    assert L>0
    for i,row in enumerate(z):
        r=sorted(row,reverse=True)
        require(r[0]==row[i]==L and sum(row)==0 and r[0]-r[1]==a and r[s-1]-r[s]==b and
                {j for j,x in enumerate(row) if x>=r[s-1]}=={i,*g[i]},"gap profile")
    rank=psd_rank(z)
    bound=F((2*m-s-1)**2,m*(s+3)-(s+1)**2) if a==b else None
    if bound and rank is not None:
        require(rank>=bound,"rank bound")
    # A uniform-prior placement over all first groups works for arbitrary
    # constant middle/tail masses. Verify each coefficient on its own.
    require(all(sum(j in v for v in g)==s-1 for j in range(m)),"wrong marginal")
    # For s=3 take .618 as a rational inner value of (sqrt(5)-1)/2.
    eta=(F(309,500) if s==3 else 1)-a/b
    slack=max(0,eta)*L*b/(2**23*m**2)
    return dict(m=m,s=s,L=L,feasible=rank is not None,rank=rank,bound=bound,slack=slack)


def stress():
    tally=Counter()
    classes=Counter()
    for m in range(3,8):
        for degree in range(1,m-1):
            for g in regular(m,degree):
                tally["graphs"]+=1
                classes[f"{m}/{degree+1}"]+=1
                for a in (F(1,10),F(309,500),F(619,1000),F(999,1000),F(1),F(5)):
                    d=check(g,a,1)
                    if d["slack"]>0:
                        require(clusters(g)==d["feasible"],"subcritical obstruction")
                    tally["tested"]+=1
                    if d["feasible"]:
                        tally["psd"]+=1
                        tally["overlapping"]+=not clusters(g)
                        if a==1:
                            tally["rank_met"]+=d["rank"]==d["bound"]
    rank={}
    for k in range(4,10):
        for tag,g,d in (("rook",rook(k),2*k-2),("tri",triangular(k),k-1)):
            u=check(g,1,1)
            require(u["m"]%u["s"] and u["feasible"] and u["rank"]==u["bound"]==d
                    and not semidefinite(profile(g,F(9999,10000),1)),"critical rank")
            rank[f"{tag}-{k}"]=u
    for s in range(4,26):
        g=layers(s-1)
        require(check(g,1,1)["feasible"] and not check(g,F(999,1000),1)["feasible"] and
                not clusters(g),"sharp gap")
        tally["layers"]+=1
    return dict(census=classes,counts=tally,critical=rank)


if __name__=="__main__":
    data=jsonable(stress())
    audited(Path(os.environ["P516_SUPPLY"])/"checks/slates.json",data,sys.argv[1:]==["capture"])
    print(data["counts"],data["census"])
