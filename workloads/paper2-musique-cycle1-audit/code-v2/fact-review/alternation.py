"""Weighted decisions on ordered active sets. No grading, authorities or I/O."""
from math import inf


def spans(rows, known, price, word):
    if (not word or set(word)-set("+-") or any(a==b for a,b in zip(word,word[1:]))):
        raise ValueError("expected a nonempty alternating word")
    last = {}
    for i, group in enumerate(rows):
        if not group:
            raise ValueError("empty active set")
        for x in group:
            if x in last and last[x]!=i-1:
                raise ValueError("duplicate or disconnected key")
            last[x] = i
    if (set(price)!=set(known) or not set(known)<=last.keys() or
            any(type(v) is not bool for v in known.values()) or
            any(v is not None and (type(v) is not int or v<0) for v in price.values())):
        raise ValueError("expected known Boolean labels and nonnegative integer prices or None")
    return last,[1+max(last[x] for x in group) for group in rows]


def hit(rows, word, jump, charge):
    n,q = len(rows),len(word)
    if q>n:
        return None
    previous = [[None]*n for _ in word]
    next_layer = [(0,0)]*(n+1)
    for s in range(q-1,-1,-1):
        cost = [(inf,inf)]*(n+1)
        for i in range(n-1,-1,-1):
            cost[i] = cost[i+1]
            w,m = next_layer[jump[i]]
            if w==inf:
                continue
            bought = []
            for x in rows[i]:
                fee = charge(x,word[s]=="+")
                if fee==inf:
                    break
                if fee is not None:
                    bought.append(x)
                    w+=fee
            else:
                proposal = (w,m+len(bought))
                if proposal<=cost[i]:
                    cost[i] = proposal
                    previous[s][i] = bought
        next_layer = cost
    if next_layer[0][0] == inf:
        return None
    i,sites,keys = 0,[],[]
    for table in previous:
        while table[i] is None:
            i+=1
        sites.append(i)
        keys.extend(table[i])
        i = jump[i]
    return dict(cost=next_layer[0][0],keys=keys,sites=sites)


def edits(rows, known, price, word="+-+"):
    """Minimum-cost changed judgments allowing one completion. None locks a known judgment."""
    _, jump = spans(rows,known,price,word)
    def charge(x, target):
        if x not in known or known[x]==target:
            return None
        return inf if price[x] is None else price[x]
    return hit(rows,word,jump,charge)


def retain_true(rows, known, price, word="+-+"):
    """Cheapest known labels forcing every completion to contain the word."""
    _,jump = spans(rows,known,price,word)
    def charge(x, target):
        return price[x] if known.get(x) is target and price[x] is not None else inf
    return hit(rows,word,jump,charge)


def retain_false(rows, known, price, word="+-+"):
    """Cheapest known labels excluding every match. None makes a label unavailable."""
    last,jump = spans(rows,known,price,word)
    n,q = len(rows),len(word)
    if q>n:
        return dict(cost=0,keys=[],moves=[])
    choice = [[None]*n for _ in word]
    next_layer = [(inf,inf)]*(n+1)
    for s in range(q-1,-1,-1):
        cost = [(inf,inf)]*n+[(0,0)]
        target = word[s]=="+"
        for i in range(n-1,-1,-1):
            cost[i] = next_layer[jump[i]]
            for x in rows[i]:
                if x not in known or known[x]==target or price[x] is None:
                    continue
                j = last[x]+1
                w,m = cost[j]
                proposal = (w+price[x],m+1)
                if proposal<cost[i]:
                    cost[i] = proposal
                    choice[s][i] = (x,j)
        next_layer = cost
    if next_layer[0][0]==inf:
        return None
    i,s,keys,moves=0,0,[],[]
    while i<n:
        action=choice[s][i]
        if action is None:
            moves.append(["advance",i,s,jump[i]])
            i,s=jump[i],s+1
        else:
            x,j=action
            keys.append(x)
            moves.append(["block",i,s,j,x])
            i=j
    return dict(cost=next_layer[0][0],keys=keys,moves=moves)
