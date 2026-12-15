"""Per-budget orbit check for arbitrary sets of cuts on fixed chains."""
from itertools import chain,combinations,accumulate
from math import factorial,prod
from collections import Counter
from pathlib import Path
import os
import sys
from order_credit import shape,score,lattice,satisfies,robust_form,canonical_words
from public_sample import require
from collect import audited


def size(v):
    return factorial(len(v))//prod(factorial(n) for n in Counter(v).values())


def concatenate(words,order):
    return list(dict.fromkeys(x for i in order for x in words[i]))


def layer(possible):
    distinct=set(possible)
    m=len(next(iter(distinct)))
    peak=[max(t) for t in zip(*(accumulate(sorted(r,reverse=True)) for r in distinct),strict=True)]
    v=tuple(x-y for x,y in zip(peak,[0]+peak[:-1],strict=True))
    if sorted(v,reverse=True)!=list(v):
        return False
    return sum(tuple(sorted(x,reverse=True))==v for x in distinct)==size(v)


def orbit_test(rows,cuts):
    _,_,n=shape(rows)
    ground=set(chain.from_iterable(rows))
    return all(layer(score(rows,set(s)) for s in combinations(ground,min(n,k))) for k in cuts)


def double(rows):
    m,h,n=shape(rows)
    require(m>=3 and h==2,"expected two steps")
    return n==2 or robust_form(rows)


def free_break():
    # Source X is useful to either chain as an alternative at its first step.
    def gains(s):
        first=bool({"a","x"}&s)
        second=bool({"b","x"}&s)
        return (int(first)*(1+int("b" in s)),int(second)*(1+int("a" in s)))
    sets=[[set(s) for s in combinations("abx",k)] for k in (1,2)]
    best=[[s for s in layer_sets if gains(s)==(k,k)] for k,layer_sets in enumerate(sets,1)]
    require(best==[[{"x"}],[{"a","b"}]],"free example")
    return all(layer(gains(s) for s in layer_sets) for layer_sets in sets) and not any(
                a<=b for a in best[0] for b in best[1])


def sweep(root,capture):
    res={}
    for m,h in ((3,1),(3,2),(3,3),(4,2),(5,2)):
        n=ok=0
        for rows in canonical_words(m,h):
            d=shape(rows)[2]
            cuts={min(x,d) for x in (h,h+2)}
            if m==3:
                layers,lim=lattice(rows)
                oracle=satisfies(layers,lim,cuts)
                require(orbit_test(rows,cuts)==oracle,"fixed cuts drift")
                allcuts=set(range(1,d+1))
                require(satisfies(layers,lim,allcuts)==orbit_test(rows,allcuts),"all cuts drift")
            else:
                oracle=orbit_test(rows,cuts)
            if h==2:
                require(oracle==double(rows),repr(rows))
            n+=1
            ok+=int(oracle)
        res[f"{m}/{h}"]=dict(patterns=n,pass_two=ok)
        print(m,h,n,ok,flush=True)
    require(free_break(),"failure of substitution example")
    audited(root/"checks/chain-cuts.json",res,capture)
    return res


if __name__=="__main__":
    sweep(Path(os.environ["P516_SUPPLY"]),sys.argv[1:]==["capture"])
