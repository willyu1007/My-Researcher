"""Exact endpoint inequality on parity schedules with one free slot."""
from fractions import Fraction as F
from itertools import combinations, product
import json
from affine import slopes


def check(q,offset,rho,m,eta):
    b=m+2*eta
    scale=b/3
    items,keys=slopes([{i%2} for i in range(q+1)])
    data=[(a*q*scale,(c+a*(1-q))*scale) for a,c in items]
    grid=[1+(F(i)+(F((-1)**i,16) if 0<i<q and offset else 0))/q for i in range(q+1)]
    # Ensure exact integral parity in the jitter, even at the original endpoints.
    def squared(x,y):
        return (x*x+2*rho*x*y+y*y)/(1-rho*rho)
    R2=max(squared(a,-c) for a,c in data)
    X=Y=F(0)
    for l,u in zip(grid,grid[1:]):
        X+=1/(u-l)
        Y+=(l+u)/(2*(u-l))
    if not offset and (X!=q*q or Y!=F(3,2)*X):
        raise ArithmeticError('uniform specialization')
    tests=0
    for i,t in enumerate(grid):
        w=(0,i+1)
        if keys[w]!=i%2:
            raise ArithmeticError('parity')
        raw=[a*t+c for a,c in data]
        for s in combinations(range(len(raw)),2):
            if s==w:
                continue
            delta=sum(raw[j] for j in w)-sum(raw[j] for j in s)-eta*len(set(w)^set(s))
            if delta < m:
                raise ArithmeticError('margin')
            tests+=1
    bound=b*b*squared(X,Y)
    if R2 < bound:
        raise ArithmeticError('overlap bound')
    return R2/bound,tests


if __name__=='__main__':
    values=[check(q,offset,F(rho),F(m),F(eta))
            for q,offset,rho,(m,eta) in product(range(2,18,2),(False,True),
                                       (0,F(1,2),F(9,10)),((1,1),(1,0),(F(1,2),F(1,3))))]
    print(json.dumps(dict(schedules=len(values), full_pair_comparisons=sum(y for _,y in values),
        min_squared_cost_to_lower_bound=str(min(x for x,_ in values)),
        max_squared_cost_to_lower_bound=str(max(x for x,_ in values))), indent=2,sort_keys=True))
