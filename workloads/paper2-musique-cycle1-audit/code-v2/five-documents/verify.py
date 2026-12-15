"""Run the published checks with the standard library. Fractions are serialized losslessly."""
import json
from collections import Counter
from decimal import Decimal, localcontext
from itertools import combinations

import bracket
from achieve import concrete, verify_geometry, correlation_response
from coverage5 import cover
from cuts import read_proofs, require
from fixed import root_box
from perturbed import rank_order, test_block


def check_orders():
    out = {}
    for n in range(2,9):
        cases = []
        N = 2*n+1
        for group in combinations(range(N), n+1):
            word = tuple(int(i in group) for i in range(N))
            order = rank_order(word)
            require(sorted(order)==list(range(N)), "bad permutation")
            require(all(word[i]==1-j%2 for j,i in enumerate(order)), "incorrect color")
            d = test_block(order)
            require(16*d>=1, "weak perturbation")
            cases.append(d)
        out[N] = dict(cases=len(cases), min_certified=min(cases))
    return out


def run():
    certs = read_proofs()
    groups = [s for s,_ in certs]
    x, h, proof = root_box()
    lo, hi = bracket.bounds()
    require(lo < x[0]-h < x[0]+h < hi,"incompatible enclosures")
    with localcontext() as ctx:
        ctx.prec = 70
        center = [str(Decimal(t.numerator)/Decimal(t.denominator)) for t in x]
    return dict(
        exclusion=dict(certificates=len(certs),sizes=dict(sorted(Counter(map(len,groups)).items())),
                       weakest=min(b for _,b in certs), **cover(groups)),
        independent=dict(bounds=[lo,hi],visits_excluded_forced=bracket.walk_all(bracket.cuts())),
        root=dict(center=center,box_radius=h,**proof),
        geometry=verify_geometry(x,h),
        log_derivatives_rho=correlation_response(x,h),
        rational=concrete(),
        perturbation=check_orders())


if __name__=="__main__":
    print(json.dumps(run(),default=str,indent=2))
