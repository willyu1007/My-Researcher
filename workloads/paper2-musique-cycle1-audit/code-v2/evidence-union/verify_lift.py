"""Check the reduction independently on explicit Boolean truth tables and rational paths."""
from collections import Counter
from fractions import Fraction as F
from itertools import product, combinations
import json
from random import Random
from affine import encode, slopes
from shared import bounds, word, _trace


def check(ok):
    if not ok:
        raise ArithmeticError('inconsistent lift')


def satisfiable(cnf):
    n=max(abs(x) for row in cnf for x in row)
    return any(all(any(bits[abs(x)-1] == (x>0) for x in row) for row in cnf)
               for bits in product([False,True],repeat=n))


def formulas():
    literals=(1,-1,2,-2)
    bank=[(j,) for j in literals]+list(product(literals[:2],literals[2:]))
    for i in range(1,4):
        yield from combinations(bank,i)
    yield bank[4:]
    rng=Random(4108)
    for _ in range(18):
        yield [[(1 if rng.randrange(2) else -1)*j for j in rng.sample(range(1,5),rng.randint(1,3))]
               for _ in range(rng.randrange(3,7))]


def run():
    count=Counter()
    for z,cnf in enumerate(formulas()):
        sat=satisfiable(cnf)
        rows,fixed=encode(cnf)
        ans=bounds(rows,fixed,method='windows')
        check(ans['unavoidable']==(not sat))
        items,labels=slopes(rows)
        k=len(rows)
        check(len(set(a for a,b in items))==len(items))
        check(max(Counter(labels.values()).values())<=2)
        check(max(map(len,rows))<=3)
        check(all(items[0][1]-max(a+b,k*a+b)>3 for a,b in items[1:]))
        # The common term of item 0 cancels. Compare exact active sets in
        # the full additive family on a subset and verify the anchor gap above on all.
        entries={s:items[s[1]] for s in labels}
        for eta,m in [(0,3),(1,1),(F(3,2),0)]:
            traced=word(entries,labels,(1,k),eta,m)
            bands=traced['bands']
            got=bounds(traced['rows'],fixed,method='windows')
            check(got['unavoidable']==(not sat))
            if z%15==0:
                all_bands=_trace().near_additive(items,2,(1,k),eta,m)
                check(all_bands==bands)
                count['full_additive_rechecks']+=1
            # Each real-time atom contains the entire nearest block. Check
            # both choices at a half integer, even when it is not a band endpoint.
            for j,row in enumerate(rows,1):
                at={labels[s] for s,b in bands.items() if b.has(j)}
                check(at==row)
                ends=(max(1,F(2*j-1,2)),min(k,F(2*j+1,2)))
                check(all(any(labels[s]==x and b.has(ends[0]) and b.has(ends[1])
                              for s,b in bands.items()) for x in row))
                count['site_checks']+=1
            count['affine_lists']+=1
            count['atoms']+=len(traced['rows'])
            count['max_window_states']=max(count['max_window_states'],got['states'])
        count['satisfiable' if sat else 'unsatisfiable']+=1
    return count


if __name__=='__main__':
    print(json.dumps(dict(scope='finite checks of a constructed reduction', checks=run()),indent=2,sort_keys=True))
