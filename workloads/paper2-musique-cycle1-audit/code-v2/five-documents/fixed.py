"""A small polynomial system pins down an exposed, attainable Gram.
Decimal arithmetic only supplies guesses. The proof starts inside certify().
"""
from decimal import Decimal as D, localcontext
from fractions import Fraction as F
from itertools import combinations
from cuts import ACTIVE, parse, require, step

PAIRS = tuple(combinations(range(5),2))
GUESS = """
237.35834236 -169.36158085 95.23139365 -92.86749343 33.52301173 -133.24787944
6.15513963 -44.00800786 18.13320653 -89.80184961 -175.57434520
0.69681620 0.98295138 0.57856020 0.94264462
1.20001015 0.82139870 1.30470688
0.67973910 0.77417512 1.26116823
0.71899927 0.87054536 1.06251060
0.74530803 0.70001971 0.80741380
1.13843282 0.96838534 1.49889342
0.51413489 1.07549691 0.75895187
0.95703703 1.39671198 0.95069604 2.15291611 0.20014695 1.82714073
"""


def form(order, K):
    p = parse(order)
    return [[K[p[i+1]][p[j+1]]+K[p[i]][p[j]]-K[p[i+1]][p[j]]-K[p[i]][p[j+1]]
             -4-(3+2*i)*(3+2*j) for j in range(4)] for i in range(4)]


def matrices(x):
    K = [[x[0]]*5 for _ in range(5)]
    for (i,j),v in zip(PAIRS,x[1:11],strict=True):
        K[i][j]=K[j][i]=v
    p = list(x[11:15])+[1]
    y = [list(x[j:j+3])+[1] for j in range(15,33,3)]
    return K,p,y,x[33:]


def dot(a,b):
    return sum(t*u for t,u in zip(a,b,strict=True))


def residuals(x):
    K,p,y,weights = matrices(x)
    out = [dot(row,p) for row in K]
    rays = []
    for order, t, lamb in zip(ACTIVE,y,weights,strict=True):
        out.extend(dot(row,t) for row in form(order,K))
        rays.append((step(order,t),lamb))
    out.extend(p[i]*p[j]+sum(lamb*w[i]*w[j] for w,lamb in rays) for i,j in PAIRS)
    return out


def jacobian(x):
    # Exact over the rationals: each polynomial is at most quadratic in each variable.
    columns = []
    for i in range(len(x)):
        lo,hi = list(x),list(x)
        lo[i] -= 1
        hi[i] += 1
        columns.append([(a-b)/2 for a,b in zip(residuals(hi),residuals(lo),strict=True)])
    return list(zip(*columns))


def approximate_inverse(x):
    n = len(x)
    A = [list(row)+[D(int(i==j)) for j in range(n)] for i,row in enumerate(jacobian(x))]
    for j in range(n):
        p = max(range(j,n),key=lambda i:abs(A[i][j]))
        A[p],A[j] = A[j],A[p]
        A[j] = [v/A[j][j] for v in A[j]]
        for i in range(n):
            if i!=j and A[i][j]:
                A[i] = [u-A[i][j]*v for u,v in zip(A[i],A[j],strict=True)]
    return [row[n:] for row in A]


def norm(A):
    return max(sum(abs(t) for t in row) for row in A)


def certify(x, B, h):
    """Every input must be rational. No tolerance on the inequalities."""
    require(len(x)==len(B)==39 and all(len(r)==39 for r in B), "wrong dimensions")
    require(all(isinstance(a,F) for a in [*x,h,*(v for row in B for v in row)]),
            "not exact rational")
    require(h>0 and max(map(abs,x))+h < 240 and min(x[11:])>h, "out of box")
    f, J = residuals(x), jacobian(x)
    defect = norm([[int(i==j)-dot(row,col) for j,col in enumerate(zip(*J))]
                   for i,row in enumerate(B)])
    displacement = max(abs(dot(row,f)) for row in B)
    # Sum of Hessian entry magnitudes of any one component on the entire box.
    # Kp <= 10, M y <= 32, p_i p_j + 6 weighted products <= 2+6*4*6*240.
    derivative = defect + norm(B)*40000*h
    require(derivative<1 and displacement + h*derivative < h, "contraction failed")
    return dict(defect=defect, inverse_norm=norm(B), displacement=displacement,
                derivative=derivative)


def root_box():
    with localcontext() as ctx:
        ctx.prec=75
        x = list(map(D,GUESS.split()))
        for _ in range(4):
            inv, f = approximate_inverse(x), residuals(x)
            x = [z-dot(row,f) for z,row in zip(x,inv,strict=True)]
        def exact(v):
            return F(round(v,54))
        B = [[exact(t) for t in row] for row in approximate_inverse(x)]
        center = list(map(exact,x))
    h=F(1,10**24)
    return center,h,certify(center,B,h)
