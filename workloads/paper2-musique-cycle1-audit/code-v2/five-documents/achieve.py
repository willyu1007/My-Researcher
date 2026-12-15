"""Check sign certificates over the whole root box and compare all nominal scores."""
from fractions import Fraction as F
from math import factorial
from itertools import combinations,product
from collections import Counter

from cuts import ACTIVE, INACTIVE, CUTOFF, STRINGS, color, require
from fixed import matrices, form


def determinant(M):
    if len(M)==1:
        return M[0][0]
    return sum((-1)**j * a * determinant([r[:j]+r[j+1:] for r in M[1:]])
               for j,a in enumerate(M[0]))


def minor_lower(M, n, error):
    A = [row[:n] for row in M[:n]]
    upper = max(abs(v) for row in A for v in row) + error
    # Each product of length n in the determinant changes by at most n*error*upper**(n-1).
    return determinant(A)-factorial(n)*n*error*upper**(n-1)


def positive(M, leading, error):
    val = min(minor_lower(M,n,error) for n in range(1,leading+1))
    require(val>0, "failed leading principal minor")
    return val


def impossible(M,h):
    # Search for one nonnegative combination refuting this order for every root in the box.
    for y in product(range(3),repeat=4):
        if not any(y):
            continue
        v = sum(y[i]*y[j]*M[i][j] for i in range(4) for j in range(4)) + 4*h*sum(y)**2
        if v<0:
            return list(y),-v
    raise ValueError("no separation for excluded order")


def verify_geometry(x,h):
    require(x[0]+h<CUTOFF and x[0]>h and min(x[11:])>h, "wrong root box")
    K,p,y,weights = matrices(x)
    smallest = positive(K,4,h)
    sep = min(abs(a-b)-2*h for a,b in combinations(x[1:11],2))
    require(sep>0, "indistinguishable off-diagonal values")
    excluded, gaps = {},[]
    coverage = Counter()
    for order in STRINGS:
        M = form(order,K)
        if order in ACTIVE+INACTIVE:
            n = 3 if order in ACTIVE else 4
            smallest = min(smallest,positive(M,n,4*h))
            coverage[color(order)]+=1
        else:
            reason,margin = impossible(M,h)
            excluded[order] = reason
            gaps.append(margin)
    counts = [coverage[pair] for pair in combinations("01234",2)]
    require(len(ACTIVE)==6 and min(counts)>0 and len(excluded)==109, "coverage")
    return dict(active=list(ACTIVE),slack=list(INACTIVE),choice_counts=counts,
                min_principal_minor=smallest,excluded_count=len(excluded),
                off_diagonal_separation=sep,obstructions=excluded,exclusion_slack=min(gaps))


def concrete():
    # Separate stand-alone upper bound. No root solver required.
    numbers = [237358342361, -169361580850, 95231393651, -92867493427, 33523011731,
               -133247879435, 6155139634, -44008007864, 18133206533, -89801849611, -175574345202]
    gram = matrices([F(z,10**9) for z in numbers]+[0]*28)[0]
    lowest = positive(gram,5,0)
    orders = ACTIVE + INACTIVE[:4]
    require(len({color(o) for o in orders})==10, "missed coloring")
    T = [(-4,-10),(-2,-7),(0,-2),(2,5),(4,14)]
    gaps = []
    for order in orders:
        lowest = min(lowest,positive(form(order,gram),4,0))
        signed = dict(zip(order,T,strict=True))
        for t,winner in enumerate(order,1):
            values = {i:t*a-b for i,(a,b) in signed.items()}
            gaps.extend(values[winner]-v for i,v in values.items() if i!=winner)
    require(min(gaps)==1 and len(gaps)==200, "score mismatch")
    return dict(upper=gram[0][0],min_principal_minor=lowest,all_comparisons=len(gaps),
                min_contrast=min(gaps),scaled_gram=numbers,scale=10**9)


def correlation_response(x,h):
    """Bound the two right log derivatives of squared radius at rho=0."""
    require(0<h<1 and min(x[11:])>h, "positive coordinates required")
    _,_,tails,lambdas = matrices(x)
    def endpoints(direction):
        # Each component of the gain or cost polynomial is increasing on this box.
        out = []
        for ray,lam in zip(tails,lambdas,strict=True):
            vals = [v + direction*h for v in ray]
            a = 2*sum(vals)
            b = sum((3+2*i)*u for i,u in enumerate(vals))
            out.append((2*a*b, a*a+b*b, lam+direction*h))
        return out
    low,high = endpoints(-1),endpoints(1)
    def weighted(entries, i):
        return sum(e[i]*e[2] for e in entries)
    refit = [weighted(low,0)/weighted(high,1), weighted(high,0)/weighted(low,1)]
    by_order = {o:[a[0]/b[1], b[0]/a[1]] for o,a,b in zip(ACTIVE,low,high,strict=True)}
    return dict(refit=refit,rescale=list(map(max,zip(*by_order.values()))),per_order=by_order)
