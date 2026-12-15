"""A prescribed robust retrieval path on one corpus shared by permuted queries."""
import numpy as np


def roles(n, r):
    if type(n) is not int or type(r) is not int or min(n, r) < 1:
        raise ValueError("positive integer counts required")
    if r == 1:
        return [j % 2 for j in range(2*n+1)]
    result = list(range(r))
    for i in range(0, 2*n, 2):
        result.extend([result[i+1], result[i]])
    return result


def complete(labels, action, r):
    return {labels[j] for j in action} == set(range(r))


def _matrix_function(G, power):
    values, vectors = np.linalg.eigh(G)
    return (vectors * (values ** power)) @ vectors.T


def frontier(n, r, rho, margin=.5, eta=.25, A=1., C=4.):
    """Return both norm certificates using only a two-by-two spectral problem."""
    from math import sqrt
    labels = roles(n, r)
    if (not 0 <= rho < 1 or not 0 < A < C or not 0 < margin or not 0 <= eta
            or not np.isfinite([rho, margin, eta, A, C]).all()):
        raise ValueError("invalid geometry")
    N, L, tau = 2*n+r, C-A, 2*(margin+2*eta)
    h, mu = L/(2*n), .5*(A+C)
    locations = A + (np.arange(N)-.5*(r-1))*h
    X = np.column_stack((locations, -.5*locations**2))*tau/(r*h*h)
    X -= X.mean(axis=0)
    W = X.copy()
    for i in range(r):
        W[i::r] -= W[i::r].mean(axis=0)
    H = np.array([[1., rho], [rho, 1.]])
    T = _matrix_function(H, -.5)
    var = L**2/12
    cov = np.array([[var, -mu*var], [-mu*var, mu*mu*var+L**4/720]])
    constant = 4*sqrt(2)*tau/(r*L**2)*sqrt(np.linalg.eigvalsh(T @ cov @ T)[-1])
    sigma = np.linalg.norm(X @ T, ord=2)
    low = np.linalg.norm(W @ T, ord=2)
    scale = sqrt(1-1/N)
    return dict(scores=X, sigma=float(sigma), lower=float(low*scale), upper=float(sigma*scale),
                limit=constant, labels=labels, sites=A+np.arange(2*n+1)*h, gram=H, r=r,
                margin=margin, eta=eta)


def build(n, r, rho, margin=.5, eta=.25, A=1., C=4.):
    """A fixed regular simplex in dimension N-1, with one spare axis for the heads."""
    from scipy.linalg import helmert
    plan = frontier(n, r, rho, margin, eta, A, C)
    N = 2*n+r
    basis = helmert(N, full=False).T
    plan["documents"] = np.column_stack((basis*plan["sigma"], np.zeros(N)))
    return plan


def realize(plan, pi):
    """pi[j] is the shared source assigned to template slot j."""
    N = len(plan["scores"])
    if sorted(pi) != list(range(N)):
        raise ValueError("expected a permutation")
    q = plan["documents"][list(pi)].T @ plan["scores"] / plan["sigma"]**2
    eigs, U = np.linalg.eigh(plan["gram"]-q.T @ q)
    if abs(eigs[0]) > 1e-8:
        raise ArithmeticError("the slack should have rank at most one")
    q[-1] = U[:, -1] * np.sqrt(max(eigs[-1], 0.))
    return q
