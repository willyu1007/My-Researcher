"""Unlabeled packing certificates and independent decimal checks of priced observations."""
from collections import Counter
from decimal import Decimal as D,localcontext
from random import Random


def need(v):
    if not v: raise ValueError("malformed packing or price certificate")


def certificate(obj):
    rows=obj["rows"]
    w=obj["weights"]
    n=obj["denominator"]
    lower=obj["selected"]
    need(type(n) is int and n>0 and rows and all(type(v) is int and v>=0 for v in w))
    used=set()
    for r in rows:
        need(r and all(type(v) is int and 0<=v<len(w) for v in r) and len(set(r))==len(r))
        need(sum(w[i] for i in r)>=n)
    for i in lower:
        need(type(i) is int and 0<=i<len(rows) and used.isdisjoint(rows[i]))
        used.update(rows[i])
    return len(rows),len(lower),sum(w)//n


def redact(rows,selected,weights,den,n):
    # Unique resources with zero weight constrain neither packing nor cover.
    rng=Random(n)
    freq=Counter(k for r in rows for k in r)
    need(all(str(int(k))==k and int(k) in freq for k in weights))
    keep=sorted(k for k,v in freq.items() if v>1 or str(k) in weights)
    rng.shuffle(keep)
    positions={k:i for i,k in enumerate(keep)}
    perm=list(range(len(rows)))
    rng.shuffle(perm)
    labels={k:i for i,k in enumerate(perm)}
    result=dict(weights=[weights.get(str(k),0) for k in keep],denominator=den,
                rows=[sorted(positions[k] for k in rows[i] if k in positions) for i in perm],
                selected=sorted(labels[i] for i in selected))
    need(certificate(result)==(len(rows),len(selected),sum(weights.values())//den))
    return result


def shape(d,j,points):
    """Independent 70-place decimal powers. Formal strict signs use separate integer bounds."""
    from channel_grid import certify
    actual=certify(d,j,points)
    n=sum(d)
    out=[]
    with localcontext() as c:
        c.prec=70
        for k,w in zip(points,actual,strict=True):
            prices={}
            for a in "BA":
                for i,b in enumerate("RCD",1):
                    total=0
                    for z in range(4):
                        early=n if a=="B" else 2*d[z]+d[z^1]
                        late=n+d[z]+d[z^i]
                        total+=D(2)**(D(k*early+32*j*late)/(512*n))
                    prices[a+b]=total
            need(prices[w]>max(v for u,v in prices.items() if u!=w))
            out.append((prices[w]/max(v for u,v in prices.items() if u!=w)).ln()/D(2).ln())
        radii=[int(margin*(512*n)/(2*(2*k+32*j))) for k,margin in zip(points,out,strict=True)]
    return dict(actual=actual,margins=[float(t) for t in out],radii=radii)
