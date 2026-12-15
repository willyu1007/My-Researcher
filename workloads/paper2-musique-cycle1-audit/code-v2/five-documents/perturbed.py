"""Check the disjoint four-document perturbation on a whole interval of quadratic shapes."""
from fractions import Fraction as F
from itertools import permutations
from cuts import require


def rank_order(word):
    n = len(word)//2
    require(n>=2 and len(word)==2*n+1 and sum(word)==n+1 and set(word)=={0,1}, "need 2n+1 balanced bits")
    if n==2:
        for p in permutations(range(5)):
            if (all(word[i]==1-t%2 for t,i in enumerate(p))
                    and (p.index(0)-p.index(1))*(p.index(2)-p.index(3))>0
                    and test_block(p)>=F(1,16)):
                return p
        raise ValueError("missing short order")
    m = max(1,n//4)
    # Every pair is assigned a lower and a higher slot. Pair i shares a block with its mirror.
    pairs = [(4*j,4*j+1) for j in range(m)] + [(4*j+2,4*j+3) for j in reversed(range(m))]
    for p in (pairs, list(reversed(pairs))):
        assigned = {}
        for j,(lo,hi) in enumerate(p):
            assigned[2*j+1-word[lo]]=lo
            assigned[2*n-4*m+1+2*j+word[hi]]=hi
        if len(assigned)==4*m:
            spare = {c:iter([i for i in range(4*m,2*n+1) if word[i]==c]) for c in (0,1)}
            return tuple(assigned[k] if k in assigned else next(spare[1-k%2]) for k in range(2*n+1))
    raise ValueError("conflicting slot")


def test_block(order):
    """Lower bound x' E x for all 0 <= beta/alpha <= 1/(2n). Integer algebra."""
    n = len(order)//2
    r = [0]*len(order)
    for t,i in enumerate(order):
        r[i]=t-n
    # Unnormalized differences are (b-a) * (1 + (a+b) * c).
    u = v = w = 0
    for j in range(max(1,n//4)):
        a,b,c,d = r[4*j:4*j+4]
        require((b-a)*(d-c)>0, "pair out of order")
        prod = (b-a)*(d-c)
        u += prod
        v += prod*(a+b+c+d)
        w += prod*(a+b)*(c+d)
    # Denominator <= (5/4) sum of squared positions.
    den = 5*n*(n+1)*(2*n+1)
    two = 2*n
    low = min(u*two*two, u*two*two+v*two+w)
    if w>0 and 0 < -v*two < 2*w:
        return F(12*(4*w*u-v*v),4*w*den)
    return F(12*low,two*two*den)
