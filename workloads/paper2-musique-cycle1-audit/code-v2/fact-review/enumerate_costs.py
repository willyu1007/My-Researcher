"""Brute-force checks of label retention and edit costs. Tiny interval instances only."""
from itertools import product, combinations, combinations_with_replacement
from collections import Counter
from functools import lru_cache
from math import inf
import json

from alternation import edits, retain_true, retain_false


def oracle(rows,word):
    keys=set().union(*rows)
    if keys!=set(range(len(keys))):
        raise ValueError("use consecutive indices in this check")
    hit,no=set(),set()
    matches=list(combinations(range(len(rows)),len(word)))
    for bits in product((False,True),repeat=len(keys)):
        signs="".join("+" if all(bits[x] for x in a) else "-" if not any(bits[x] for x in a)
                      else "." for a in rows)
        ok=any(all(signs[i]==w for i,w in zip(choice,word)) for choice in matches)
        (hit if ok else no).add(bits)
    return hit,no


def compare(rows,known,price,word,outcomes):
    yes,no=outcomes
    candidates=list(known)
    def total(buy):
        return sum(inf if price[x] is None else price[x] for x in buy)
    def cost(result):
        if result is None:
            return None
        keys=result["keys"]
        if len(keys)!=len(set(keys)) or total(keys)!=result["cost"]:
            raise AssertionError("duplicate charge or wrong cost")
        return result["cost"]
    ev=edits(rows,known,price,word)
    ideal=min((total(x for x in candidates if known[x]!=a[x]) for a in yes),default=inf)
    if cost(ev)!=(ideal if ideal!=inf else None):
        raise AssertionError(("edit",rows,word,known,price,ideal,ev))
    if ev is not None:
        fixed={j:(not v if j in ev["keys"] else v) for j,v in known.items()}
        if not any(all(a[j]==v for j,v in fixed.items()) and
                   all(all(a[x]==(w=="+") for x in rows[i]) for i,w in zip(ev["sites"],word))
                   for a in yes):
            raise AssertionError("edits do not attain")
    pos=retain_true(rows,known,price,word)
    neg=retain_false(rows,known,price,word)
    for answer,opposite in ((pos,no),(neg,yes)):
        def proves(sub):
            return all(any(known[j]!=a[j] for j in sub) for a in opposite)
        if answer is not None and not proves(answer["keys"]):
            raise AssertionError(("bad retained subset",word,answer))
        if not proves(candidates):
            best=inf
        else:
            best=min((total(s) for s in subsets(tuple(candidates)) if proves(s)),default=inf)
        if cost(answer)!=(best if best!=inf else None):
            raise AssertionError(("certificate",rows,word,known,price,best,answer))
    return cost(ev),cost(pos),cost(neg)


@lru_cache(maxsize=64)
def subsets(keys):
    return tuple(s for length in range(len(keys)+1) for s in combinations(keys,length))


def run(limit=5):
    count=Counter()
    for n in range(1,limit+1):
        choices=list(combinations(range(n+1),2))
        for m in range(1,5):
            for spans in combinations_with_replacement(choices,m):
                rows=[[x for x,(a,b) in enumerate(spans) if a<=i<b] for i in range(n)]
                if not all(rows):
                    continue
                count["shapes"]+=1
                cases=[]
                for vals in product((None,False,True),repeat=m):
                    fixed={j:x for j,x in enumerate(vals) if x is not None}
                    prices={j:(None,0,1,1,2,3,5)[(j+sum(spans[j])+n+len(fixed))%7] for j in fixed}
                    cases.append((fixed,prices))
                for q in range(1,n+1):
                    # Complementation is a bijection on the set of all partial labels.
                    word=("+-"*n)[:q]
                    truth=oracle(rows,word)
                    count["words"]+=1
                    count["full_assignments"]+=2**m
                    for fixed,prices in cases:
                        e,p,z=compare(rows,fixed,prices,word,truth)
                        count["partial"]+=1
                        count["edit_exists"]+=e is not None
                        count["force_exists"]+=p is not None
                        count["block_exists"]+=z is not None
                        count["with_free_price"]+=0 in prices.values()
                        count["with_unavailable"]+=None in prices.values()
    return dict(count)


if __name__=="__main__":
    print(json.dumps(run(),sort_keys=True,indent=2))
