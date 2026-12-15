"""Counts only. Compare fixed stratified drafts with a label-agnostic design bound."""
from fractions import Fraction as F
from functools import lru_cache
from math import comb, prod
import json

SIZES = (103,158)
DRAWS = [(14,18),(24,32)]
HYPOTHESES = [(5,8),(13,20)]


@lru_cache(maxsize=32000)
def ways(N,n,K,threshold):
    return tuple(comb(K,i)*comb(N-K,n-i) if i<=n else 0 for i in range(threshold))


def chance(sizes,draw,counts,target):
    """Exact P[X>=target] via truncated failure mass. Each draw is uniform within stratum."""
    if (not sizes or type(target)!=int or target<1 or
        any(not all(type(x) is int for x in (N,n,k)) or not 0<=k<=N or not 0<=n<=N
            for N,n,k in zip(sizes,draw,counts,strict=True))):
        raise ValueError('invalid counts')
    if min(sum(counts),sum(draw))<target:
        return F(0)
    acc=[1]
    for N,n,k in zip(sizes,draw,counts):
        m=ways(N,n,k,target)
        acc=[sum(v*m[j-i] for i,v in enumerate(acc[:j+1])) for j in range(target)]
    denom=prod(comb(N,n) for N,n in zip(sizes,draw))
    return F(denom-sum(acc),denom)


def envelope(sizes,draw,k,target):
    """Adversarial allocation of the k unknown qualified pairs to two strata."""
    if (len(sizes)!=2 or len(draw)!=2 or min(draw)<1 or type(k)!=int or not 0<=k<=sum(sizes)):
        raise ValueError('need two strata with positive sampling probabilities')
    table={a:chance(sizes,draw,(a,k-a),target)
           for a in range(max(0,k-sizes[1]),min(k,sizes[0])+1)}
    lo=min(table.values())
    return dict(worst=lo,min_at=[a for a,v in table.items() if v==lo],best=max(table.values()))


def min_draw(size,k,target,probability):
    if not 0<probability<=1:
        raise ValueError('positive probability at most one required')
    if k<target:
        return None
    lo,hi=0,size
    while hi>lo+1:
        m=(lo+hi)//2
        if chance((size,),(m,),(k,),target)>=probability:
            hi=m
        else:
            lo=m
    return hi


def pct(f):
    return dict(exact=str(f),percent=round(float(100*f),6))


def scenario(draw,counts,target):
    n,k=sum(draw),sum(counts)
    old=envelope(SIZES,draw,k,target)
    mean=chance(SIZES,draw,counts,target)
    best_total=chance((sum(SIZES),),(n,),(k,),target)
    alternatives={i:envelope(SIZES,(i,n-i),k,target)['worst'] for i in range(1,n)}
    largest=max(alternatives.values())
    if not old['worst']<=largest<=best_total or not old['worst']<=mean<=old['best']:
        raise ArithmeticError('inconsistent minimax calculation')
    # Check the averaging identity without selecting an assignment.
    average=sum(comb(SIZES[0],i)*comb(SIZES[1],k-i)*chance(SIZES,draw,(i,k-i),target)
                for i in range(k+1))/comb(sum(SIZES),k)
    if average!=best_total:
        raise ArithmeticError('allocation mixture disagrees')
    return dict(existing=draw,allocation_if_true=counts,threshold_for_planning=target,
                probability_if_true=pct(mean),worst_existing=pct(old['worst']),
                worst_when_cue_has=old['min_at'],best_case_existing=pct(old['best']),
                best_fixed_draws=[[i,n-i] for i,p in alternatives.items() if p==largest],
                best_fixed_worst=pct(largest),unrestricted_minimax=pct(best_total),
                maximum_guarantee_gain_pp=pct(best_total-old['worst'])['percent'])


if __name__=='__main__':
    examples=[scenario(draw,counts,target) for draw in DRAWS
              for counts in HYPOTHESES for target in (1,5,10)]
    requirements=[]
    for counts in HYPOTHESES:
        for target in (5,10):
            for prob in (F(1,2),F(4,5)):
                n=min_draw(sum(SIZES),sum(counts),target,prob)
                requirements.append(dict(K=sum(counts),target=target,p=str(prob),pairs=n,
                    hours_with_96_reserved_and_old_24=round(96+(24+n)*(4*20+2*12)/60,2)))
    room=[]
    for a,b in [(18,10),(20,12),(25,12),(30,15)]:
        total=240*60-96*60-24*(4*a+2*b)
        for n in [32,56]:
            room.append(dict(old_minutes=[a,b],pairs=n,
                    max_minutes_per_new_pair=round(total/n,4),
                    max_new_read_minutes_if_review_unchanged=round((total/n-2*b)/4,4),
                    remaining_hours_if_same=round((total-n*(4*a+2*b))/60,4)))
    print(json.dumps(dict(status='Planning scenarios only. No sample or authorization.',
                          sizes=SIZES,scenarios=examples,hypothetical_requirements=requirements,
                          available_time=room),sort_keys=True,indent=2))
