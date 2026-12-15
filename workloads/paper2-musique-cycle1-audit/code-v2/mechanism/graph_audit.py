"""Exhaust the graph-to-block implication and check small continuous all-pair realizations."""
from collections import Counter
from fractions import Fraction as F
from itertools import combinations, product, pairwise
import json


def require(v):
    if not v:
        raise ValueError("graph translation failure")


def blocks(paths,cliques):
    vertices=sorted(x for q in paths for x in q)
    require(vertices and vertices==list(range(len(vertices))) and
            vertices==sorted(x for q in cliques for x in q))
    require(all(1<=len(q)<=3 for q in paths) and all(len(q) in (2,3) for q in cliques))
    fixed={-1:False,-2:True,-3:True}
    rows=[set(e) for p in paths for e in pairwise(p)]+[{-1},{-2}]+list(map(set,cliques))+[{-3}]
    return rows,fixed


def has_event(rows,labels):
    # Direct sign string, bypass both the solver and SAT formulation.
    marks=[{labels[v] for v in row} for row in rows]
    return any(marks[i]=={True} and marks[j]=={False} and marks[k]=={True}
               for i,j,k in combinations(range(len(rows)),3))


def check_graph(paths,cliques):
    rows,fixed=blocks(paths,cliques)
    n=sum(map(len,paths))
    conflicts=[set(p) for path in paths for p in pairwise(path)]
    independent={frozenset(p) for p in product(*cliques) if not any(e<=set(p) for e in conflicts)}
    run=Counter()
    paired=set()
    for v in range(n):
        ids=[i for i,row in enumerate(rows) if v in row]
        starts=[x for x in ids if x-1 not in ids]
        require(len(starts)<=2 and len(ids)<=3)
        for i in starts:
            if i+1 in ids:
                require(i+2 not in ids and paired.isdisjoint((i,i+1)))
                paired.update((i,i+1))
        run[len(starts)]+=1
    avoid=0
    for mask in range(2**n):
        labels={x:bool(mask & (1<<x)) for x in range(n)}
        active={x for x,v in labels.items() if v}
        skips=not has_event(rows,labels|fixed)
        feasible=all(not e<=active for e in conflicts) and all(set(c)&active for c in cliques)
        require(skips==feasible)
        if skips:
            require(any(s<=active for s in independent))
            avoid+=1
        elif frozenset(active) in independent:
            raise ValueError("independent set was not a certificate")
    require(bool(avoid)==bool(independent))
    return dict(checked=2**n,avoid=avoid,independent=len(independent),
                double=len(paired)//2,one_run=run[1],two_runs=run[2])

def partitions(vertices,kind):
    """Components in order of least vertex. An undirected 3-path has three possible centers."""
    vertices=sorted(vertices)
    if not vertices:
        yield []
        return
    require(kind in {"path","clique"})
    for count in (range(3) if kind=="path" else (1,2)):
        for other in combinations(vertices[1:],count):
            group=(vertices[0],)+other
            choices=[group]
            if kind=="path" and count==2:
                a,b,c=group
                choices=[(a,b,c),(b,a,c),(a,c,b)]
            for later in partitions(set(vertices)-set(group),kind):
                for first in choices:
                    yield [first]+later

def lift(paths,cliques,m):
    """Fresh implementation in z with scaled integer coefficients. m is 0 or 1."""
    require(m in (0,1))
    rows,fixed=blocks(paths,cliques)
    n=sum(map(len,paths))
    h=len(rows)
    runs=[]
    for z,row in enumerate(rows,1):
        for v in sorted(row):
            if z==1 or v not in rows[z-2]:
                runs.append((v,z,z+int(z<h and v in rows[z])))
    scale=8*h*len(runs)
    coeff=[(0,(4*h*h+12)*scale)]+[
        (4*(l+r)*scale+u,-4*l*r*scale) for u,(_,l,r) in enumerate(runs,1)]
    require(len(set(a for a,b in coeff))==len(coeff))
    pairs={(i,j):(a+c,b+d) for (i,(a,b)),(j,(c,d)) in combinations(enumerate(coeff),2)}
    # For any non-anchor pair compare against swapping in the anchor at both
    # domain boundaries. The affine inequality then holds on the entire domain.
    for (i,j),(a,b) in pairs.items():
        if i==0:
            continue
        for keep in (i,j):
            x,y=pairs[0,keep]
            require(min((x-a)*t+y-b for t in (1,h))>3*scale)
    # Check each run's active band against *all* competitors, not just anchors.
    cut={F(i,2) for i in range(2,2*h+1)}
    active={}
    for u in range(1,len(coeff)):
        a,b=pairs[0,u]
        comparisons=[]
        for (i,j),(x,y) in pairs.items():
            threshold=(m+(3-m)*((i not in (0,u))+(j not in (0,u))))*scale
            slope=x-a
            bound=threshold+b-y
            if slope!=0:
                root=F(bound,slope)
                if 1<=root<=h:
                    cut.add(root)
            comparisons.append((slope,bound))
        active[u]=comparisons
    points=sorted(cut|{(l+r)/2 for l,r in pairwise(sorted(cut))})
    tape=[]
    equalities=0
    for zz in points:
        p,q=zz.numerator,zz.denominator
        nearest=(2*p+q-1)//(2*q)
        exact=set()
        for u,comparisons in active.items():
            short=max(a*p-d*q for a,d in comparisons)
            if short<0 or (m==0 and short==0):
                exact.add(u)
        # The self-comparison ties in strict mode. Count nominal shortfall = 3 separately.
        scores=[a*p+b*q for a,b in coeff[1:]]
        target=max(scores)-3*scale*q
        equalities+=scores.count(target)
        require(exact=={i for i,v in enumerate(scores,1) if v>target or (m==0 and v==target)})
        keys={runs[u-1][0] for u in exact}
        require(rows[nearest-1]<=keys and (q!=1 or rows[p-1]==keys))
        tape.append(keys)
    def returns(bits):
        word="".join("+" if all(bits[i] for i in r) else "-" if not any(bits[i] for i in r)
                     else "" for r in tape)
        return "-" in word.strip("-")
    avoided=0
    for values in product((False,True),repeat=n):
        labels=fixed|dict(enumerate(values))
        actual=returns(labels)
        require(actual==has_event(rows,labels))
        avoided+=not actual
    return dict(assignments=1<<n,avoiders=avoided,sites=h,points=len(points),anchored=len(runs),
                unanchored=len(pairs)-len(runs),threshold_equalities=equalities)

def suite(max_graph=6, max_continuous=4):
    graphs=Counter()
    stages={}
    stats={"1":Counter(),"0":Counter()}
    for n in range(2,max_graph+1):
        part=Counter()
        for paths in partitions(range(n),"path"):
            for cliques in partitions(range(n),"clique"):
                outcomes=check_graph(paths,cliques)
                part.update(outcomes)
                part["graphs"]+=1
                part["forced"]+=int(outcomes["avoid"]==0)
                stress=(paths==[(0,1,2),(3,4,5)] and
                        cliques in ([(0,2),(1,4),(3,5)],[(0,3),(1,4),(2,5)]))
                if n<=max_continuous or stress:
                    for m in (1,0):
                        x=lift(paths,cliques,m)
                        require(outcomes["avoid"]==x["avoiders"])
                        stats[str(m)]["instances"]+=1
                        stats[str(m)]["forced"]+=int(not x["avoiders"])
                        stats[str(m)].update(x)
        graphs.update(part)
        stages[n]=part
    return dict(graphs=graphs,sizes=stages,lifts=stats)


if __name__=="__main__":
    print(json.dumps(suite(),indent=2,sort_keys=True))
