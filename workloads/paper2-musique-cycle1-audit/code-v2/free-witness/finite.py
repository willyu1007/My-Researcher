"""Concrete two-head certificates on a uniform, positive inverse-weight grid."""
from math import sqrt
import numpy as np


def _validate(A, C, rho, margin, eta):
    if not (0 < A < C and 0 <= rho < 1 and margin > 0 and eta >= 0):
        raise ValueError("positive interval, nonnegative correlation <1 and positive margin")


def single(n, A, C, rho, margin, eta):
    """One binary query, rows in site order. Output uses ordinary (u,v) heads."""
    _validate(A, C, rho, margin, eta)
    if type(n) is not int or n < 1:
        raise ValueError("positive integer path size required")
    h = (C-A)/(2*n)
    t = np.linspace(A, C, 2*n+1)
    heads = np.array([[1., rho], [0., sqrt(1-rho*rho)]])
    values = (margin+2*eta)/h**2 * np.column_stack((2*t, -t*t))
    values -= (values[0]+values[-1])/2
    return np.linalg.solve(heads.T, values.T).T, heads


def three(A, C, rho, margin, eta):
    """All three binary colorings, no spare. Shape and queries from the closed form."""
    _validate(A, C, rho, margin, eta)
    h = (C-A)/2
    k = 2*(margin+2*eta)/h
    H = np.array([[1., -rho], [-rho, 1.]])
    d = k*np.array([[1., A+h/2], [1., A+3*h/2]])
    R = np.vstack((d[0]+d[1]/2, d[1]/2))
    forms = R@np.linalg.inv(H)@R.T
    a, b, c = forms[0, 0], forms[0, 1], forms[1, 1]
    # At the simplex U/V=3, and the cone constraint is tight.
    delta = (a-3*c)/b
    ratio = (sqrt(delta*delta+12)-delta)/2
    p0 = a+b*ratio
    prescribed_sq = 4*p0/9
    simplex = h*h <= 12*(1+A*A+2*rho*A+h*(A+rho))
    if not simplex:
        def derivative(r):
            u, v = a+b*r, c+b/r
            return u-v-2*u/r**2
        low, high = 1., ratio
        if derivative(low) >= 0 or derivative(high) < -1e-11*p0:
            raise ArithmeticError("wrong interval for the one-dimensional minimizer")
        for _ in range(64):
            mid = (low+high)/2
            if derivative(mid) < 0:
                low = mid
            else:
                high = mid
        ratio = (low+high)/2
    U, V = a+b*ratio, c+b/ratio
    radius = (U+V)/(2*sqrt(U))
    docs = np.array([[-radius, 0., 0.], [sqrt(U)-radius, sqrt(V), 0.],
                     [sqrt(U)-radius, -sqrt(V), 0.]])
    queries = {}
    for order in [(0, 2, 1), (0, 1, 2), (1, 0, 2)]:
        tri = docs[list(order), :2]
        inside = np.linalg.solve(np.diff(tri, axis=0), d)
        # Enlarge the score gaps (if slack) and complete on the same axis.
        s = np.linalg.norm(inside@np.linalg.inv(np.linalg.cholesky(H).T), 2)
        if s > 1+1e-10:
            raise ArithmeticError("infeasible triangle")
        inside /= s
        eigen, vec = np.linalg.eigh(H-inside.T@inside)
        if eigen[0] < -1e-9 or abs(eigen[0]) > 1e-9:
            raise ArithmeticError("residual completion")
        pair = np.vstack((inside, vec[:, -1]*sqrt(max(0., eigen[-1]))))
        pair[:, 1] *= -1
        queries[order] = pair
    return dict(simplex=simplex, U=U, V=V, documents=docs, queries=queries,
                radius_sq=radius**2, prescribed_sq=prescribed_sq)

