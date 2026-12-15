"""Independent finite programs and posterior lower bounds for the two-subject frontier."""
from collections import Counter
from functools import lru_cache
from fractions import Fraction as F
from itertools import combinations
from pathlib import Path
import os,sys
import finite_rate as fr
import star
from collect import read,audited
from public_sample import require,sha
from information import jsonable,bits


def decks(r):
    docs=tuple((i,j) for i in (0,1) for j in range(r+1))
    def reveal(batch):
        return [int((i,0) in batch)*(1+int((i,j) in batch)) for i,j in docs if j!=0]
    for early in combinations(docs,2):
        u=reveal(early)
        for extra in combinations([s for s in docs if s not in early],r):
            yield tuple(zip(u,reveal(early+extra)))


def exhaust(r):
    cnt=Counter(tuple(sorted(col)) for col in decks(r))
    require(cnt==Counter(tuple(sorted(c)) for c in star.actions(r)),"role alignment")
    require(star.envelope(r)==star.cumulative(r,cnt),"wrong envelope")
    xs=[F(1),F(11,10),F(3,2),F(r),F(2*r),F(100)]
    ys=[F(1),F(4,3),F(r),F(13)]
    for x in xs:
        for y in ys:
            col=max(sum(x**i*y**j for i,j in v) for v in cnt)
            require(col==star.price(r,x,y),"unpriced action")
    return dict(orders=sum(cnt.values()),profiles=len(cnt),prices=len(xs)*len(ys))


@lru_cache(None)
def problem(r):
    return fr.compress(decks(r)),[F(1,2*r)]*(2*r)


def solve(r,u):
    return fr.certify(*problem(r),u)


def interval(r,u,z):
    lo,hi=fr.confirm(*problem(r),u,z)
    p=star.frontier(r,*u)
    require(lo<=p["hi"] and p["lo"]<=hi,"independent disagreement")
    return lo,hi


def target_pairs():
    return sorted(set((F(i,20),F(j,20)) for i in (0,10,11,12,13,14,15,17,19,20)
                      for j in (15,16,17,18,19,20))|
                  {(F(11,20),F(81,100)),(F(3,4),F(15,16)),(F(5,8),F(7,8)),(F(7,10),F(22,25))})


def cross(root,run):
    outcomes=Counter()
    widest=F(0)
    table={}
    path=root/"checks/star-channels.json"
    prior={} if run else read(path)
    for r in (2,3):
        for u in target_pairs():
            k=f"{r} {u[0]} {u[1]}"
            z=solve(r,u) if run else prior[k]
            lo,hi=interval(r,u,z)
            widest=max(widest,hi-lo)
            outcomes[z["status"]]+=1
            table[k]=jsonable(z)
    audited(path,table,run)
    print(outcomes,"max width",float(widest),flush=True)
    return dict(programs=outcomes,width=float(widest),sha=sha(path.read_bytes()))


def grid():
    regions=Counter()
    high=F(0)
    for r in (2,3,4,5,8,38,39,100):
        for j in range(18,41):
            for l in range(29,41):
                d=star.frontier(r,F(j,40),F(l,40))
                high=max(high,d["hi"]-d["lo"])
                regions[d["kind"]]+=1
    return dict(branches=regions,spread=float(high))


def maxgap():
    return {r:star.gap(r) for r in (2,3,4,5,8,38,39,100,500)}


def verify(root,capture):
    bounds=cross(root,capture)
    tests={r:exhaust(r) for r in range(2,7)}
    overall=grid()
    peaks=maxgap()
    proof=jsonable(dict(cost=bounds,actions=tests,checks=overall,peaks=peaks,
            code={p.name:sha(p.read_bytes()) for p in map(Path,(__file__,star.__file__,fr.__file__))}))
    audited(root/"checks/star.json",proof,capture)
    print(sum(v["orders"] for v in tests.values()),overall)


if __name__=="__main__":
    require(sys.argv[1:] in (["record"],["check"]),"mode")
    verify(Path(os.environ["P516_SUPPLY"]),sys.argv[1]=="record")
