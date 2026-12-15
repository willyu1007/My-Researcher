"""Weighted retention for alternating subsequences under b independent key erasures.

Only a single interval per key in retain(). The enumerations and frontier() do
not use this promise. Known immutable keys are always free and always kept.
"""
from collections import defaultdict
from functools import lru_cache
from itertools import combinations,product
from public_sample import require


def instance(rows,known,b,word,immutable):
    require(type(b) is int and b>=0 and word and set(word)<=set("+-") and
            all(i!=j for i,j in zip(word,word[1:])),"invalid word or budget")
    last={}
    starts=[[] for _ in rows]
    for i,g in enumerate(rows):
        require(g,"empty active set")
        for k in g:
            if k not in last:
                starts[i].append(k)
            else:
                require(last[k]==i-1,"non-interval or duplicate key")
            last[k]=i
    require(set(immutable)<=known.keys()<=last.keys() and all(type(v) is bool for v in known.values()),
            "wrong observation")
    return last,starts,tuple(i=="+" for i in word)


def relax(table,node,cost):
    if node not in table or cost<table[node]:
        table[node]=cost


def buy(cost,keys,index,price):
    take=tuple(index[k] for k in keys)
    return (cost[0]+sum(price[k] for k in keys),cost[1]+len(take),cost[2]+take)


def exclude(rows,last,starts,word,b,known,locked,index,price):
    """Pending matches release immediately after all keys of their last site expire."""
    n,q=len(rows),len(word)
    null=n+1
    dp={((),(),((0,null),)*(b+1)):(0,0,())}
    for i,group in enumerate(rows):
        jump=max(last[k] for k in group)+1
        for k in starts[i]:
            if k not in index:
                continue
            updates=dp.copy()
            for (a,c,state),cost in dp.items():
                pair=[a,c]
                v=int(known[k])
                pair[v]=tuple(sorted((*pair[v],last[k]),reverse=True)[:b+1])
                relax(updates,(*pair,state),buy(cost,(k,),index,price))
            dp=updates
        blocked={known[k] for k in group if k in locked}
        next_dp={}
        for (a,c,state),cost in dp.items():
            # Opposers within this group are fresh along a feasible matched subsequence.
            new=[]
            for d,(r,t) in enumerate(state):
                v=word[r]
                charge=len((a,c)[int(not v)])
                if (not v) not in blocked and d>=charge and state[d-charge][0]==r:
                    if r+1==q:
                        break
                    t=min(t,jump)
                new.append((r+1,null) if t==i+1 else (r,t))
            else:
                ends=tuple(tuple(x for x in group if x>i) for group in (a,c))
                relax(next_dp,(*ends,tuple(new)),cost)
        dp=next_dp
    return min(dp.values(),default=None)


def assure(rows,last,word,b,known,locked,index,price):
    """Buy monochromatic sites. An eraser hides a contiguous run of just one sign."""
    q=len(word)
    dp={(-1,((0,-1),)*(b+1)):(0,0,())}
    for i,g in enumerate(rows):
        bits={known.get(k) for k in g}
        if len(bits)!=1 or None in bits:
            continue
        value=next(iter(bits))
        end=max((last[k] for k in g if k not in locked),default=-1)
        updates=dp.copy()
        for (prev,state),cost in dp.items():
            new=[]
            # Negative endpoint in the comparison gives priority to longer erasures.
            for d,(r,e) in enumerate(state):
                step=int(e<i and r<q and value==word[r])
                alt=(r+step,-e if e>=i else 1)
                if d and end>=i:
                    p,l=state[d-1]
                    alt=min(alt,(p,-max(l,end)))
                new.append((alt[0],-alt[1]))
            extra=[k for k in g if k in index and (prev<0 or k not in rows[prev])]
            relax(updates,(i,tuple(new)),buy(cost,extra,index,price))
        dp=updates
    return min((cost for (_,state),cost in dp.items() if state[b][0]==q),default=None)


def retain(rows,known,b,positive,word="+-+",prices=None,immutable=()):
    locked=set(immutable)
    last,starts,signs=instance(rows,known,b,word,locked)
    keys=list(k for k in last if k in known and k not in locked)
    index={k:i for i,k in enumerate(keys)}
    price={k:1 for k in keys} if prices is None else prices
    require(type(positive) is bool and set(price)==set(keys) and
            all(type(v) is int and v>=0 for v in price.values()),"invalid target or cost")
    b=min(b,len(keys))
    if positive:
        result=assure(rows,last,signs,b,known,locked,index,price)
    else:
        result=exclude(rows,last,starts,signs,b,known,locked,index,price)
    if result is None:
        return None
    cost,n,indices=result
    selected=[keys[i] for i in indices]
    require(len(set(selected))==n and cost==sum(price[k] for k in selected),"duplicate fee")
    return dict(cost=cost,keys=selected)


def frontier(rows,known,immutable):
    """Compatible +-+ triples and distinct opposing keys. No interval assumption."""
    out=[]
    for a,t,c in combinations(range(len(rows)),3):
        yes=set(rows[a])|set(rows[c])
        no=set(rows[t])
        if yes&no:
            continue
        block=frozenset(k for k,v in known.items() if k in (no if v else yes))
        if block.isdisjoint(immutable):
            out.append(((a,t,c),block))
    return out


def triples(rows,known,b=0,immutable=()):
    return any(len(block)<=b for sites,block in frontier(rows,known,immutable))


def sat(rows,bits,word):
    """Greedy scan for one complete assignment."""
    j=0
    for g in rows:
        if all(bits[k]==(word[j]=="+") for k in g):
            j+=1
            if j==len(word):
                return True
    return False


def balls(known,uncertain,b):
    for d in range(min(b,len(uncertain))+1):
        for changed in combinations(uncertain,d):
            yield {k:v^(k in changed) for k,v in known.items()}


def stable(rows,known,b,positive,word="+-+",immutable=()):
    unread=list(set().union(*rows)-known.keys())
    for v in balls(known,known.keys()-set(immutable),b):
        for bits in product((False,True),repeat=len(unread)):
            if sat(rows,{**v,**dict(zip(unread,bits))},word)!=positive:
                return False
    return True


def enumerate_retain(rows,known,b,positive,word="+-+",prices=None,immutable=()):
    movable=known.keys()-set(immutable)
    if prices is None:
        prices={k:1 for k in movable}
    outcomes=[]
    for size in range(len(movable)+1):
        for subset in combinations(movable,size):
            sub={k:known[k] for k in set(subset)|set(immutable)}
            if stable(rows,sub,b,positive,word,immutable):
                outcomes.append((sum(prices[k] for k in subset),size))
    return min(outcomes,default=None)


def query_policy(rows,known,uncertain=(),b=0,word="+-+",*,recheck=()):
    """Exact decision tree over truthful additional answers, restricted to small paths.

    Return an indistinguishable pair when the observable answers are insufficient.
    No answer probabilities are used in the worst-case solution.
    """
    universe=set().union(*rows)
    require(set(recheck)<=set(uncertain)<=set(known)<=universe,"bad access constraints")
    ask=sorted((universe-known.keys())|set(recheck))
    unseen=sorted(universe-known.keys())
    require(len(universe)<=19,"truth-table bound")
    classes={}
    for vals in balls(known,uncertain,b):
        for bits in product((False,True),repeat=len(unseen)):
            full={**vals,**dict(zip(unseen,bits))}
            result=sat(rows,full,word)
            key=sum(1<<i for i,k in enumerate(ask) if full[k])
            old=classes.setdefault(key,(result,full))
            if old[0]!=result:
                return dict(worst=None,readable=len(ask),clash=[old[1],full])
    truth=sum(1<<k for k,(label,_) in classes.items() if label)
    domain=sum(1<<k for k in classes)
    if truth in (0,domain):
        return dict(worst=0,readable=len(ask),constant=bool(truth))
    split=[sum(1<<k for k in classes if (k>>i)&1) for i in range(len(ask))]
    if len(classes)==1<<len(ask):
        fixed={k:bool(col&truth) for k,col in zip(ask,split) if (truth&col) in (0,truth)}
        if truth.bit_count()==1<<(len(ask)-len(fixed)):
            # Every literal is sensitive at a satisfying input.
            return dict(worst=len(fixed),readable=len(ask),first=next(iter(fixed)),conjunction=fixed,
                        reachable_inputs=len(classes),true_inputs=truth.bit_count())
    require(len(ask)<=11,"non-cube decision tree too large for this enumerator")
    @lru_cache(None)
    def visit(mask):
        if truth&mask in (0,mask):
            return 0,None
        options=[]
        for k,col in zip(ask,split):
            right=mask&col
            if right and right!=mask:
                options.append((1+max(visit(right)[0],visit(mask^right)[0]),k))
        return min(options)
    depth,first=visit(domain)
    return dict(worst=depth,readable=len(ask),first=first,
                nodes=visit.cache_info().currsize,reachable_inputs=len(classes),
                true_inputs=truth.bit_count())
