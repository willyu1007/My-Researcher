"""Independent direct enumeration of completions, source corners and one-label flips."""
from collections import Counter
from fractions import Fraction as F
from itertools import combinations, product
from random import Random
import json

from shared import bounds, requests, word


def check(ok):
    if not ok:
        raise ArithmeticError('failed direct trace check')


def brute(rows, fixed, count):
    universe = frozenset().union(*rows)
    unknown = sorted(universe-fixed.keys())
    out = bounds(rows, fixed)
    triples = list(combinations(range(len(rows)),3))
    def actual(labels):
        yes = {x for x,value in labels.items() if value}
        positive = [r<=yes for r in rows]
        negative = [not (r & yes) for r in rows]
        return any(positive[i] and negative[j] and positive[k] for i,j,k in triples)
    values = [actual(fixed|dict(zip(unknown,bits))) for bits in product((0,1),repeat=len(unknown))]
    check((all(values),any(values))==(out['unavoidable'],out['possible']))
    if out['retained_atoms'] and out['width']:
        alt=bounds(rows,fixed,method='windows')
        check(alt['unavoidable']==all(values))
        check(alt['avoid'] is None or not actual(alt['avoid']))
        count['both_methods']+=1
    for name,flag in [('avoid',False),('attain',True)]:
        label=out[name]
        if flag in values:
            check(label is not None and fixed.items()<=label.items() and actual(label)==flag)
        else:
            check(label is None)
    count['partial_words']+=1
    count['completions']+=len(values)
    count['possibility_overstated']+=out['pointwise_possible'] and not out['possible']
    count['necessity_understated']+=out['unavoidable'] and not out['pointwise_certain']
    if not out['disconnected']:
        count['interval_only']+=1
        check(out['unavoidable']==out['pointwise_certain'])
    count['max_retained_width']=max(count['max_retained_width'],out['width'])
    count['max_layers']=max(count['max_layers'],out['layers'])


def words():
    tally = Counter()
    alphabet = [frozenset(s) for n in (1,2,3) for s in combinations(range(3),n)]
    for n in range(1,5):
        for rows in product(alphabet,repeat=n):
            # Include all partial assignments of the three symbols, even if one does not occur.
            for values in product((False,True,None),repeat=3):
                brute(rows,{i:v for i,v in enumerate(values) if v is not None},tally)
    longer = Counter()
    rng = Random(516169)
    for k in range(2000):
        n = rng.randrange(2,9)
        rows = [frozenset(rng.sample(range(n),rng.randint(1,min(n,4))))
                for _ in range(rng.randint(5,13))]
        fixed = {x:bool(rng.randrange(2)) for x in range(n) if rng.random()<.36}
        brute(rows,fixed,longer)
    brute([{'x'},{'f'},{'t'},{'x'},{'t'}],{'t':True,'f':False},longer)
    return dict(three_symbols_through_length_four=tally,longer_and_explicit=longer)


def direct(entries, classes, domain, eta, m, count):
    keys = list(entries)
    values = sorted(set(classes.values()))
    sources = sorted(set().union(*keys))
    target = requests(entries,classes,domain,eta,m)
    trace = word(entries,classes,domain,eta,m)
    check(all(isinstance(x,F) for x in trace['times']))
    corners,knots=[],set(map(F,domain))
    for signs in product((-eta,eta) if eta else (0,),repeat=len(sources)):
        eps = dict(zip(sources,signs))
        v = [(F(a),F(c)+sum(eps[j] for j in s)) for s,(a,c) in entries.items()]
        corners.append(v)
        for (a,b),(x,y) in combinations(v,2):
            if x!=a:
                for delta in (0,m,-m):
                    t=(b-y+delta)/(a-x)
                    if domain[0]<=t<=domain[1]:
                        knots.add(t)
    cuts=sorted(knots)
    points=sorted(knots|{(x+y)/2 for x,y in zip(cuts,cuts[1:])})
    all_sets=[]
    for size in range(len(values)+1):
        for choice in combinations(values,size):
            a=frozenset(choice)
            yes={j for j,s in enumerate(keys) if classes[s] in a}
            no=set(range(len(keys)))-yes
            all_sets.append((a,yes,no))
    needed={'fixed':set(),'response':set()}
    scores_seen = []
    for t in points:
        cells=[r for r in target['segments'] if r['band'].has(t)]
        check(len(cells)==1)
        c=cells[0]
        vals=[[a*t+b for a,b in v] for v in corners]
        truth={}
        for a,yes,no in all_sets:
            common=yes.copy()
            possible=True
            if no:
                for scores in vals:
                    bar=max(scores[j] for j in no)
                    allowed={j for j in yes if scores[j]-bar>=m and (m or scores[j]>bar)}
                    common &= allowed
                    possible &= bool(allowed)
            check(bool(common)==any(row<=a for row in c['minimal']))
            check(possible==(c['core']<=a))
            truth[a]=dict(fixed=bool(common),response=possible)
        for a,test in truth.items():
            for k in a:
                for rule,res in test.items():
                    if res!=truth[a-{k}][rule]:
                        needed[rule].add(k)
        scores_seen.append(truth)
        count['weight_atoms']+=1
        count['atom_corner_class_assignments']+=len(vals)*len(truth)
    for kind,labels in needed.items():
        check(labels==target[kind])
    universe=frozenset(values)
    # Directly evaluate both universal inequalities and then look for a return.
    for yes in scores_seen[0]:
        plus=[r[yes]['response'] for r in scores_seen]
        minus=[r[universe-yes]['response'] for r in scores_seen]
        real=any(x and any(plus[:j]) and any(plus[j+1:]) for j,x in enumerate(minus))
        found=bounds(trace['rows'],{k:k in yes for k in values})
        check(real==found['unavoidable']==found['possible'])
        count['full_returns']+=1
    count['lists']+=1


def corner_tests():
    count=Counter()
    entries={(1,2):(0,4),(3,4):(0,4),(1,5):(0,0),(3,5):(0,0)}
    direct(entries,dict(zip(entries,[0,1,2,2])),(1,2),1,1,count)
    rng=Random(7740)
    for i in range(96):
        pool=list(combinations(range(4),2))
        entries={s:(rng.randrange(-3,5),rng.randrange(-6,7))
                 for s in rng.sample(pool,rng.randrange(1,7))}
        classes={s:rng.randrange(4) for s in entries}
        direct(entries,classes,(1,1 if i%10==0 else 3),[0,F(1,3),1][i%3],
               [0,1,F(1,2),F(2,3)][i%4],count)
    return count


if __name__=='__main__':
    print(json.dumps(dict(scope='constructed verification only',words=words(),
                          corners=corner_tests()),sort_keys=True,indent=2))
