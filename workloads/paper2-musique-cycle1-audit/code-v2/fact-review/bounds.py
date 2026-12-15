"""Prospective arithmetic, separate from retrospective grades. Standard library only."""
from fractions import Fraction as F
from collections import defaultdict
from math import log, sqrt, ceil
from statistics import NormalDist

FAMILY=8
ALPHA=F(1,20)
WIDTH=DELTA=F(1,20)
NORMAL=NormalDist().inv_cdf(1-float(ALPHA)/(2*FAMILY))
HOEFFDING=sqrt(2*log(2*FAMILY/ALPHA))


def at_risk(links, roots):
    """Mark every locally uncertified step, not merely a changed passage. Include descendants."""
    h=len(links)
    risk=set(roots)
    if not h or any(type(i) is not int or not 1<=i<=h for i in risk):
        raise ValueError("bad group budget")
    for i,dependencies in enumerate(links,1):
        if any(type(j) is not int or not 1<=j<i for j in dependencies):
            raise ValueError("not a topological order")
        if not risk.isdisjoint(dependencies):
            risk.add(i)
    return F(len(risk),h)


def required(variance=1, radius=0, *, finite=False):
    if not 0<=variance<=1 or not 0<=radius<=1:
        raise ValueError("range")
    if radius>=WIDTH:
        return None
    factor=HOEFFDING if finite else NORMAL
    # In the distribution-free calculation the input is a mean square
    # of certified ranges (half-lengths), not just a variance bound.
    return max(1,ceil(factor*factor*float(variance)/float(WIDTH-radius)**2))


def profile(units, radius=0):
    """Equally weighted queries grouped by dependence, conditional on fixed design."""
    groups=defaultdict(F)
    if not units or not 0<=radius<=1:
        raise ValueError("empty frame or invalid uncertainty allowance")
    for group,amount in units:
        if not 0<=amount<=1:
            raise ValueError("bound outside [0,1]")
        groups[group]+=F(amount)/len(units)
    support=sum(groups.values())
    scale=sum(v*v for v in groups.values())
    return dict(n=len(units),clusters=len(groups),amplitude=float(support),
                scale_squared=float(scale),delta_possible=support>=DELTA,
                normal=NORMAL*sqrt(scale)+float(radius),hoeffding=HOEFFDING*sqrt(scale)+float(radius))


def discrete(h, radius=0, *, finite=False):
    """Optimistic necessary floor under a pre-certified deterministic risk mask.

    Equal query weights. Nonzero masks cost at least one out of h groups.
    The witness uses distinct clusters with identical h and one terminal risk per active query.
    """
    if type(h) is not int or h not in (1,2,3,4) or not 0<=radius<=1:
        raise ValueError("unexpected grid")
    if radius>=WIDTH:
        return None
    c = HOEFFDING if finite else NORMAL
    z = c/float(WIDTH-radius)
    m = ceil((z*float(DELTA))**2)
    floor = ceil(z*sqrt(m)/h)
    n = floor
    while True:
        k = ceil(DELTA*n*h)
        width = c*sqrt(k)/(h*n)+float(radius)
        if width<=float(WIDTH):
            return dict(necessary=floor,positive_clusters=m,first_attained=n,active=k,
                        amplitude=k/(n*h),halfwidth=width)
        n=max(n+1,ceil(z*sqrt(k)/h))


def scenarios():
    cap=1812
    rows=[]
    for rho in [F(i,200) for i in (0,1,2,4,5,8)]:
        rows.append(dict(rho=float(rho),n_normal_V1=required(1,rho),
                         n_normal_V05=required(F(1,2),rho),
                         n_hoeffding_B1=required(1,rho,finite=True),
                         allowed_at_1812=cap*(float(WIDTH-rho)/NORMAL)**2,
                         normal_floor_H4=discrete(4,rho),hoeffding_floor_H4=discrete(4,rho,finite=True)))
    return dict(family=FAMILY,alpha=float(ALPHA),width=float(WIDTH),delta=float(DELTA),
                z=NORMAL,hoeffding=HOEFFDING,illustrations=rows,
                normal_rho_limit_V05=float(WIDTH)-NORMAL*sqrt(.5/cap),
                floors={k:{str(h):discrete(h,finite=(k=="hoeffding")) for h in range(1,5)}
                        for k in ("normal","hoeffding")})


if __name__=="__main__":
    import json
    print(json.dumps(scenarios(),indent=2,sort_keys=True))
