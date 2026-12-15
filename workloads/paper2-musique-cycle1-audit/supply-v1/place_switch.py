"""Strict switching sequence for the two independent clues a=.8 and b=.85."""
from fractions import Fraction as F
from functools import lru_cache
from pathlib import Path
import os,sys

import place_audit as a
from public_sample import sha,require
from collect import audited


@lru_cache(maxsize=1024)
def z(t,x,y=20):
    u=(148,92,37,23) if t[0]=="A" else (100,)*4
    v=dict(R=(180,180,120,120),C=(185,115,185,115),D=(171,129,129,171))[t[1]]
    return sum(a.root100(F(x)**i*y**j) for i,j in zip(u,v,strict=True))


def leader(x):
    ranks=sorted([(z(t,x),t) for t in a.n.ACTIONS],reverse=True)
    require(ranks[0][0]>ranks[1][0]+4,"not certified")
    return ranks[0][1]


def cross(t,u,l,h):
    def sign(x):
        d=z(t,x)-z(u,x)
        require(abs(d)>4,"bracket")
        return 1 if d>0 else -1
    require(sign(l)==1 and sign(h)==-1,"pair")
    for _ in range(45):
        mid=(l+h)/2
        if sign(mid)>0:
            l=mid
        else:
            h=mid
    return dict(pair=[t,u],l=str(l),h=str(h),mid=float((l+h)/2))


def witness():
    xs=(F(3,2),F(7,3),F(4),F(16))
    seq=[leader(x) for x in xs]
    require(seq==["BC","AC","AR","AC"],"no three switches")
    signs={str(x):{t:z(t,x) for t in a.n.ACTIONS} for x in xs}
    results=[cross(seq[j],seq[j+1],xs[j],xs[j+1]) for j in range(3)]
    extra=cross("BC","AR",xs[0],xs[1])
    require(F(results[0]["h"])<F(extra["l"]),"wrong crossing")
    return dict(price=20,ranges=results,inactive=extra,leaders=seq,scale=a.BASE,width=4,
                terms=signs,code={p.name:sha(p.read_bytes()) for p in [Path(__file__),Path(a.__file__)]})


if __name__=="__main__":
    require(sys.argv[1:] in (["record"],["check"]),"run mode")
    r=witness()
    audited(Path(os.environ["P516_SUPPLY"])/"checks/place-switch.json",r,sys.argv[1]=="record")
    print([v["mid"] for v in r["ranges"]],r["inactive"]["mid"])
