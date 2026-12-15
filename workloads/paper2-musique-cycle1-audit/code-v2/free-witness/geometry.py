"""Explicit representations of synthetic paths. No database, model, or dataset."""
from fractions import Fraction as F
import numpy as np


def five_certificate(*, tight=False):
    """Pentagon Gram. Check the inverse, projected queries and every winner exactly."""
    N = 5
    def circulant(first):
        return np.array([[first[(j-i) % N] for j in range(N)] for i in range(N)], dtype=object)
    a, b = (402, 152) if tight else (400, 100)
    A = circulant([a, b, 0, 0, b])
    den = (a+2*b)*(a*a-a*b-b*b)
    coef = [a*(a+b)-b*b, -b*(a+b), b*b, b*b, -b*(a+b)]
    inverse = circulant([F(i, den) for i in coef])
    if not np.array_equal(inverse @ A, np.eye(N, dtype=int)):
        raise ArithmeticError("pentagon inverse")
    J = np.eye(N, dtype=object)-F(1, N)
    gram = J @ A @ J
    X = np.array([[2*t-6, 11-t*t] for t in range(1, 6)], dtype=object)
    forms, dets, orders, covered = [], [], [], set()
    least = 999
    for order in ((1, 3, 4, 2, 0), (3, 0, 1, 2, 4)):
        for shift in range(N):
            p = order[shift:] + order[:shift]
            covered.add(tuple(i for i in range(N) if p[i] % 2))
            Y = X[list(p)]
            if not np.array_equal(gram @ inverse @ Y, Y):
                raise ArithmeticError("projection")
            H = np.eye(2, dtype=object) - Y.T @ inverse @ Y
            det = H[0, 0]*H[1, 1]-H[0, 1]**2
            if H[0, 0] <= 0 or det <= 0:
                raise ArithmeticError("head completion")
            for i in range(5):
                a = Y[:, 0]*(i+1)+Y[:, 1]
                best = p.index(i)
                least = min(least, int(a[best]-max(np.delete(a, best))))
            if shift == 0:
                forms.append([[str(x) for x in row] for row in H])
                dets.append(str(det))
                orders.append(p)
    if len(covered) != 10 or least < 1:
        raise ArithmeticError("incomplete coloring family")
    radius_sq = max(gram.diagonal())
    return dict(radius_squared=(str(radius_sq) if radius_sq.denominator != 1 else int(radius_sq)),
                colorings=len(covered), gap=least,
                orders=orders, residuals=forms, determinants=dets,
                simplex_lower_squared=str(F(4, 5)*sum(x*x for x in X[:, 1])))



def nodes(n):
    """Nested index intervals of a height-balanced binary tree, pre-order."""
    if type(n) is not int or n < 1:
        raise ValueError("a nonempty tree is required")

    def visit(lo, hi, parent, depth):
        j = len(parts)
        parts.append((lo, hi, parent, depth))
        if hi-lo > 1:
            mid = (hi+lo)//2
            visit(lo, mid, j, depth+1)
            visit(mid, hi, j, depth+1)

    parts = []
    visit(0, n, -1, 0)
    return parts


def tree_rows(n):
    a = np.zeros((n, 2*n-1))
    for j, (lo, hi, _, _) in enumerate(nodes(n)):
        a[lo:hi, j] = 1
    return a


def extend(y):
    """A directly checkable mean extension of an already assigned template."""
    a = np.asarray(y, dtype=float)
    sums = np.zeros((len(a)+1, a.shape[1]))
    sums[1:] = np.cumsum(a, axis=0)
    parts = nodes(len(a))
    values = [(sums[hi]-sums[lo])/(hi-lo) for lo, hi, _, _ in parts]
    return np.array([values[i]-values[parent] if parent >= 0 else values[i]
                     for i, (_, _, parent, _) in enumerate(parts)])


def realize(features, score_pairs, rho):
    """Fit one common document matrix, center scores, add exactly one shared axis."""
    if not 0 <= rho < 1 or not score_pairs:
        raise ValueError("invalid head Gram or empty collection")
    D = np.asarray(features, dtype=float)
    N = len(D)
    D = D-D.mean(axis=0)
    U, s, _ = np.linalg.svd(D, full_matrices=False)
    rank = int(sum(s > s[0]*1e-12))
    basis = U[:, :rank]*s[:rank]
    H = np.array([[1., rho], [rho, 1.]])
    eig, Q = np.linalg.eigh(H)
    B = (Q/np.sqrt(eig)) @ Q.T
    norms, heads = [], []
    for Y in score_pairs:
        centered = Y-np.mean(Y, axis=0)
        if centered.shape != (N, 2):
            raise ValueError("expected one coefficient pair per document")
        P = (U[:, :rank].T @ centered)/s[:rank, None]
        if not np.allclose(basis @ P, centered, rtol=0,
                           atol=1e-10*max(1, np.max(abs(centered)))):
            raise ValueError("unattainable scores")
        norm = float(np.linalg.norm(P @ B, ord=2))
        if not norm > 0:
            raise ValueError("constant scores")
        P = P/norm
        lam, V = np.linalg.eigh(H-P.T @ P)
        if abs(lam[0]) > 1e-8 or lam[1] < -1e-8:
            raise ArithmeticError("invalid residual")
        heads.append(np.vstack((P, V[:, 1]*np.sqrt(max(0., lam[1])))))
        norms.append(norm)
    cost = max(norms)
    return np.column_stack((basis*cost, np.zeros(N))), heads, cost/np.array(norms)



def circuit_order(colors):
    """All binary labelings, sites t=1,...,N. A common affine constraint per 8 slots."""
    n = len(colors)
    if (n < 3 or n % 2 != 1 or any(c not in (0, 1) for c in colors)
            or sum(colors) != n//2+1):
        raise ValueError("odd balanced binary word required")
    blocks = n//8
    jumps = [F(2)]*(n-1)
    p = [None]*n
    for i in range(blocks):
        positions = [8*i+2*j+1-int(colors[4*i+j]) for j in range(4)]
        for j, site in enumerate(positions):
            p[site] = 4*i+j
        a, b, c = [v-u for u, v in zip(positions, positions[1:])]
        rates = [F(b+c, a), F(a+2*b+c, 2*b), F(a+b, c)]
        for k, (u, v) in enumerate(zip(positions, positions[1:])):
            jumps[u:v] = [2*rates[k]/min(rates)]*(v-u)
    rest = [[i for i in range(4*blocks, n) if colors[i] == c] for c in (0, 1)]
    for j in range(n):
        if p[j] is None:
            p[j] = rest[1-j%2].pop()
    a, c = F(0), F(0)
    X = [None]*n
    for j, doc in enumerate(p):
        X[doc] = (a, c)
        if j < n-1:
            a += jumps[j]
            c -= F(2*j+3, 2)*jumps[j]
    for i in range(blocks):
        for axis in (0, 1):
            if sum(w*X[4*i+k][axis] for k, w in enumerate((1, -3, 3, -1))):
                raise ArithmeticError("affine dependency")
    return p, np.array(X, dtype=float)


def circuit_rows(n):
    """The common projector onto the document coordinate subspace."""
    D = np.eye(n)-1./n
    w = np.array([1, -3, 3, -1])
    for i in range(n//8):
        span = slice(4*i, 4*i+4)
        D[span, span] -= np.outer(w, w)/(w@w)
    return D
