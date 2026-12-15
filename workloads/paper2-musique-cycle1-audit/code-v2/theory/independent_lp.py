"""Independent feasibility solver. Uses only endpoint and losing-site score inequalities.
No gap bound, construction, transfer inequalities or formula for K is imported here.
"""
import numpy as np
from scipy.optimize import linprog


def min_width(z,y,colors,E,gamma=1,delta=0):
    n=len(y)
    assert len(z)==n+1 and len(colors)==n and n>=1
    assert all(z[i]<t<z[i+1] for i,t in enumerate(y))
    # 2n good lines, n rivals. Each line has an intercept and a slope. The final variable is W.
    variables=6*n+1
    rows=[]
    rhs=[]
    def put(positive,negative,t,bound):
        row=np.zeros(variables)
        row[2*positive:2*positive+2]=[1,t]
        row[2*negative:2*negative+2]=[-1,-t]
        rows.append(row)
        rhs.append(bound)
    for k in range(2*n):
        i=k//2
        # At one of the two adjacent sites a local good pair defeats its assigned rival.
        put(2*n+i,k,z[i+k%2],-gamma-E)
        # All good pairs must lose to the designated rival at each failure.
        for j,t in enumerate(y):
            put(k,2*n+j,t,(1 if colors[i]==colors[j] else 2)*E-delta)
        row=np.zeros(variables)
        row[2*k+1]=1
        row[-1]=-1
        rows.append(row)
        rhs.append(0)
    # Translate all slopes so the minimum good slope is zero. Fix one additive intercept.
    bounds=[(None,None)]*variables
    bounds[0]=(0,0)
    for i in range(2*n):
        bounds[2*i+1]=(0,None)
    bounds[-1]=(0,None)
    objective=np.zeros(variables)
    objective[-1]=1
    r=linprog(objective,A_ub=rows,b_ub=rhs,bounds=bounds,method="highs")
    if not r.success:
        raise RuntimeError(r.message)
    # Independent verification at all z and y, including non-adjacent sites.
    scores=r.x[:-1].reshape(3*n,2)
    def gap(t):
        u,v=np.split(scores[:,0]+scores[:,1]*t,[2*n])
        return min(max(u[k]-v[j]-E*(1 if colors[k//2]==colors[j] else 2)
                       for k in range(2*n)) for j in range(n))
    if min(gap(t) for t in z)<gamma-1e-6 or max(gap(t) for t in y)>-delta+1e-6:
        raise ValueError("LP solution fails direct score check")
    return r.fun
