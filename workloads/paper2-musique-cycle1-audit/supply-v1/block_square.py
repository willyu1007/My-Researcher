"""Finite exact certificate for the block-loss transition. Standard library only.

Run python3 -B block_square.py to generate and verify all 37 proof trees.
All arithmetic in the sign check is integer or rational.
"""
from fractions import Fraction as F
from functools import lru_cache
from math import comb,lcm
import json
import sys
from pathlib import Path


def need(ok):
    if not ok:
        raise ValueError("invalid polynomial certificate")


def terms(s,x,y):
    m=s-1
    q=(1+m*x)/s
    h=1-q
    j=1-y
    r=1-h*j
    L=-s*m*r*q-m*h*j*(m*j*q+r)+s*q*h*j*(m+s*r)
    R=r*j*q*h*(s*q-1)
    return L,4*s*m*y*R-L*L


def check_identity(s,x,y,V):
    x,y,V=map(F,(x,y,V))
    m=s-1
    q=(1+m*x)/s
    r=q+(1-q)*y
    M=q*V
    C=(V-M)/s
    B=(V-M)/m
    l=(1+r*M)/(1+M)
    val=m*l/(1+r*B)+s*(1-l)*(1+C)/(1+(1-r)*V/s)-m
    b,d=terms(s,x,y)
    R=r*(1-y)*q*(1-q)*(s*q-1)
    num=-s*m*y+b*V-R*V*V
    need(val*(1+M)*(1+r*B)*(1+(1-r)*V/s)*s*m==V*(1-q)*num)
    need(d==4*s*m*y*R-b*b)


@lru_cache(None)
def inverse(n):
    """Lagrange polynomials at i/n under u=x/(1-x), divided by binomial factors."""
    columns=[]
    for i in range(n+1):
        r=[1]
        d=1
        for k in range(n+1):
            if i==k:
                continue
            d*=i-k
            r=[(n-k)*a-k*b for a,b in zip([0]+r,r+[0])]
        columns.append([F(x,d*comb(n,j)) for j,x in enumerate(r)])
    return tuple(zip(*columns))


def apply(matrix,values):
    return tuple(tuple(sum(q*x for q,x in zip(row,col) if q)
                       for col in zip(*values)) for row in matrix)


def transpose(matrix):
    return tuple(zip(*matrix))


def table(s,k,box=(F(0),F(1),F(0),F(1))):
    a,b,c,d=box
    n,m=(3,2) if k==0 else (6,4)
    samples=tuple(tuple(terms(s,a+F(i,n)*(b-a),c+F(j,m)*(d-c))[k] for j in range(m+1))
                  for i in range(n+1))
    return transpose(apply(inverse(m),transpose(apply(inverse(n),samples))))


def coefficients(s):
    def scale(values):
        den=lcm(*(v.denominator for row in values for v in row))
        return tuple(tuple(int(x*den) for x in row) for row in values)
    return scale(table(s,0)),scale(table(s,1))


def split(values):
    """Left and right halves of each row by de Casteljau, scaled by 2^degree."""
    left,right=[],[]
    for r in values:
        a,b=[],[]
        while r:
            a.append(r[0]<<(len(r)-1))
            b.append(r[-1]<<(len(r)-1))
            r=[x+y for x,y in zip(r,r[1:])]
        left.append(tuple(a))
        right.append(tuple(b[::-1]))
    return tuple(left),tuple(right)


def quarters(values):
    return [transpose(t) for half in split(values) for t in split(transpose(half))]


def certificate(s,depth=16):
    def scan(b,d,level):
        if max(map(max,b))<=0:
            return "B"
        if min(map(min,d))>=0:
            return "D"
        if not level:
            return "?"
        return "+"+"".join(scan(x,y,level-1) for x,y in zip(quarters(b),quarters(d)))
    return scan(*coefficients(s),depth)


def check_cover(s,tree):
    """Reinterpolate the actual rational functions at every leaf, without subdivision."""
    stream=iter(tree)
    def check(a,b,c,d,level):
        op=next(stream,None)
        if op=="+":
            x,y=(a+b)/2,(c+d)/2
            return max(check(l,h,i,j,level+1) for i,j in ((c,y),(y,d)) for l,h in ((a,x),(x,b)))
        need(op in ("B","D"))
        values=table(s,int(op=="D"),(a,b,c,d))
        need(max(map(max,values))<=0 if op=="B" else min(map(min,values))>=0)
        return level
    deepest=check(F(0),F(1),F(0),F(1),0)
    need(next(stream,None) is None)
    return deepest


def all_sizes():
    proofs={}
    for s in range(2,39):
        code=certificate(s)
        need("?" not in code)
        proofs[str(s)]=dict(code=code,depth=check_cover(s,code),
                            linear=code.count("B"),quadratic=code.count("D"))
    return proofs


if __name__=="__main__":
    result=all_sizes()
    if len(sys.argv)==2:
        need(json.loads(Path(sys.argv[1]).read_text())==result)
    print("sizes",len(result),"leaves",sum(r["linear"]+r["quadratic"] for r in result.values()),
          "max depth",max(r["depth"] for r in result.values()))
