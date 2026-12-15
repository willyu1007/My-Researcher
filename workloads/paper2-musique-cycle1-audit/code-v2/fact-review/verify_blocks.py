"""Independent small checks of the subcubic cover construction and its affine pair lift."""
from collections import Counter, defaultdict
from fractions import Fraction as F
from functools import lru_cache
from itertools import combinations, pairwise, product
import json


def check(condition):
    if not condition:
        raise ValueError("invalid cover or lift")


def vertex_cover(edges):
    @lru_cache(None)
    def solve(rest):
        if not rest:
            return 0
        return 1+min(solve(tuple(e for e in rest if x not in e)) for x in rest[0])
    return solve(tuple(edges))


def construction(edges):
    """For each original vertex put its incident outside edges consecutively."""
    edges=sorted(tuple(sorted(e)) for e in edges)
    check(edges and len(set(edges))==len(edges) and all(0<=a<b for a,b in edges))
    n=1+max(b for a,b in edges)
    out,inner=defaultdict(list),[]
    for j,(a,b) in enumerate(edges):
        u=n+2*j
        out[a].append((a,u))
        out[b].append((b,u+1))
        inner.append((u,u+1))
    blocks=[]
    pieces=[]
    for key,group in sorted(out.items()):
        check(1<=len(group)<=3)
        start=len(blocks)+1
        if len(group)==3:
            pieces.append((key,start,start+1))
            pieces.append((key,start+2,start+2))
        else:
            pieces.extend((key,i,i) for i in range(start,start+len(group)))
        blocks.extend(group)
    blocks+=inner+[(-1,),(-2,)]
    for i,block in enumerate(blocks,1):
        pieces.extend((key,i,i) for key in block if key<0 or key>=n)
        check(set(block)=={x for x,a,b in pieces if a<=i<=b})
        check(sum(a<=i<=b and a<b for x,a,b in pieces)<=1)
    check(max(Counter(x for x,a,b in pieces).values())<=2)
    return blocks,pieces


def lift(blocks, pieces, margin):
    """All rivals against each anchor pair. Discard each other pair by an explicit swap."""
    check(margin in (0,1))
    h=len(blocks)
    scale=8*h*len(pieces)
    # (affine slope, intercept) with integer denominator scale
    items=[(0,(4*h*h+12)*scale)] + [(4*(a+b)*scale+i,-4*a*b*scale)
                                         for i,(_,a,b) in enumerate(pieces,1)]
    check(len({x for x,y in items})==len(items))
    pairs={(i,j):(a+c,b+d) for (i,(a,b)),(j,(c,d)) in combinations(enumerate(items),2)}
    for (i,j),(a,b) in pairs.items():
        if i:
            c,d=pairs[0,j]
            check(min((c-a)*t+d-b for t in (1,h))>3*scale)
    cuts=set(F(i,2) for i in range(2,2*h+1))
    bands=[]
    for j,(key,_,_) in enumerate(pieces,1):
        a,b=pairs[0,j]
        lo,hi=F(1),F(h)
        lower_open=upper_open=False
        for pair,(c,d) in pairs.items():
            if pair==(0,j):
                continue
            diff=len({0,j}^set(pair))
            gap=(2*margin+(2 if margin else 3)*diff)*scale//2
            # (c-a)*z < b-d+gap at positive margin, <= at zero.
            if a==c:
                check(d-b<gap or not margin and d-b==gap)
                continue
            edge=F(b-d+gap,c-a)
            if a<c and edge<=hi:
                hi,upper_open=edge,bool(margin)
            if a>c and edge>=lo:
                lo,lower_open=edge,bool(margin)
        check(lo<hi)
        bands.append((key,lo,hi,lower_open,upper_open))
        cuts.update((lo,hi))
    sites=sorted(cuts | {(a+b)/2 for a,b in pairwise(sorted(cuts))})
    previous=set()
    starts=Counter()
    for z in sites:
        labels={x for x,a,b,low,high in bands
                if a<=z<=b and (not low or z>a) and (not high or z<b)}
        nearby=[i for i in range(1,h+1) if 2*abs(z-i)<=1]
        check(nearby and all(set(blocks[i-1])<=labels for i in nearby))
        if z.denominator==1:
            check(labels==set(blocks[int(z)-1]))
        starts.update(labels-previous)
        previous=labels
    check(max(starts.values())<=2)
    return dict(m=margin,eta="1" if margin else "3/2",pairs=len(pairs),
                sites=len(sites),max_runs=max(starts.values()))


def lost_labels(blocks):
    """Independently test all completions and all frozen subsets by upward closure."""
    labels=sorted(set().union(*blocks))
    index={x:1<<i for i,x in enumerate(labels)}
    final=index[-2]                     # only the last singleton is positive
    events=bytearray(1<<len(index))
    masks=[sum(index[x] for x in block) for block in blocks]
    for diff in range(len(events)):
        values=final^diff
        stage=0
        for b in masks:
            if stage==1 and values & b==0:
                stage=2
            elif stage!=1 and values & b==b:
                stage+=1
            if stage==3:
                events[diff]=1
                break
    # events[D] now asks if a return can occur after forgetting the labels in D.
    for key in index.values():
        for i in range(len(events)):
            if i & key:
                events[i]|=events[i^key]
    known_count=len(index)
    optimum=known_count
    for free,hit in enumerate(events):
        retained=tuple(x for x,b in index.items() if not free & b)
        cover=all(not set(pair).isdisjoint(retained) for pair in blocks[:-2])
        check(bool(hit)!=cover)
        if not hit:
            optimum=min(optimum,len(retained))
    return optimum,len(events)


def run():
    report=Counter()
    for n in range(2,6):
        available=tuple(combinations(range(n),2))
        for size in range(1,len(available)+1):
            for edges in combinations(available,size):
                if max(Counter(x for e in edges for x in e).values())>3:
                    continue
                blocks,pieces=construction(edges)
                report["graphs"]+=1
                target=len(edges)+vertex_cover(edges)
                check(vertex_cover(blocks[:-2])==target)
                if n<=4:
                    optimum,amount=lost_labels(blocks)
                    check(optimum==target)
                    report["retained_subsets"]+=amount
                    report["complete_labelings"]+=amount
                    report["graph_subset_audits"]+=1
                if n<=4 or size==7:
                    for margin in (1,0):
                        test=lift(blocks,pieces,margin)
                        report["lifts"]+=1
                        report["sites"]+=test["sites"]
                        report["legal_pairs"]+=test["pairs"]
    example=list((i,j) for i in range(3) for j in range(3,6))
    blocks,pieces=construction(example)
    return dict(summary=dict(report),
                bipartite_example=dict(tau=vertex_cover(example),subdivided=vertex_cover(blocks[:-2]),
                                      lifts=[lift(blocks,pieces,m) for m in (1,0)]))


if __name__=="__main__":
    print(json.dumps(run(),sort_keys=True,indent=2))
