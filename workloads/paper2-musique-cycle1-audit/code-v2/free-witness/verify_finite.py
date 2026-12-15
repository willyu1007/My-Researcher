"""Compare three-item geometry to unrestricted branch SDPs. Synthetic scores only."""
from functools import lru_cache
from itertools import product
from math import sqrt
import json
import numpy as np
from finite import single, three


@lru_cache(maxsize=1)
def program():
    import cvxpy as cp
    K = cp.Variable((3, 3), symmetric=True)
    R2 = cp.Variable(nonneg=True)
    H = cp.Parameter((2, 2), symmetric=True)
    differences = cp.Parameter((4, 2))
    rhs = cp.Parameter()
    maps = [cp.Parameter((4, 3)) for _ in range(3)]
    constraints = [cp.diag(K) <= R2]
    # The smaller PSD matrices share the entire document Gram K. Each pair
    # of heads can be completed in its own orthogonal complement.
    for transform in maps:
        Y = cp.Variable((3, 2))
        Z = cp.Variable((4, 2))
        constraints += [cp.bmat([[K, Y], [Y.T, H]]) >> 0,
                        Z == transform@Y, cp.sum(cp.multiply(Z, differences), axis=1) >= rhs]
    prob = cp.Problem(cp.Minimize(R2), constraints)
    return prob, H, differences, rhs, maps


def branch_values(A, C, rho, b, violations=None):
    """No centering, common shifts, triangle shapes, or gap equalities imposed."""
    prob, H, lines, rhs, maps = program()
    H.value = np.array([[1., rho], [rho, 1.]])
    mid = (A+C)/2
    lines.value = np.array([[A, 1.], [mid, 1.], [mid, 1.], [C, 1.]])
    unit = b*(1+C)/((C-A)/2)/sqrt(1-rho)
    rhs.value = b/unit
    eye = np.eye(3)
    values = []
    for flips in product((0, 1), repeat=3):
        for j, bit in enumerate(flips):
            i, k = [n for n in range(3) if n != j][::(1-2*bit)]
            # At the middle site the negative j must beat both positives.
            maps[j].value = eye[[i,j,j,k]]-eye[[j,i,k,j]]
        v = prob.solve(solver="CLARABEL", warm_start=False, tol_feas=1e-8,
                       tol_gap_rel=1e-8, tol_gap_abs=1e-8, max_iter=300)
        if prob.status != "optimal" or not np.isfinite(v):
            raise ArithmeticError((A, C, rho, flips, prob.status))
        residual = float(max(np.max(c.violation()) for c in prob.constraints))
        if not np.isfinite(residual) or residual > 2e-6:
            raise ArithmeticError(("solver residual", residual))
        if violations is not None:
            violations.append(residual)
        values.append(float(v*unit**2))
    return values


def checks():
    entries, residuals = [], []
    worst = error = 0.
    for A, h, rho in [(1, 2, 0), (1, 2, .7), (1, 12, .1), (1, 16, 5/27),
                      (1, 16, 0), (1, 24, .5), (.5, 20, 0), (1, 50, .2),
                      (1, 24, 11/13), (1, 26, .3)]:
        C = A+2*h
        z = three(A, C, rho, .5, .25)
        vals = branch_values(A, C, rho, 1., residuals)
        opt, base = z["radius_sq"], z["prescribed_sq"]
        deviations = [abs(v/(base if i in (2, 5) else opt)-1) for i, v in enumerate(vals)]
        worst = max(worst, max(deviations))
        D = z["documents"]
        error = max(error, max(abs(np.sum(D*D, axis=1)/opt-1)))
        for order, q in z["queries"].items():
            error = max(error, abs(q.T@q-[[1.,rho],[rho,1.]]).max())
            for i, site in enumerate((A, A+h, C)):
                scores = D@q@[site, 1]
                error = max(error, 1-(scores[order[i]]-max(np.delete(scores, order[i]))))
        entries.append(dict(A=A, spacing=h, rho=rho, simplex=z["simplex"],
                            squared_optimum=float(opt), prescribed_sq=float(base),
                            all_eight=vals, maximum_relative_deviation=max(deviations)))
    single_count = site_count = 0
    for n, A, L, rho, m, eta in product((1, 2, 5, 25), (.25, 1), (2, 8),
                                        (0, .5, .98), (.25, .5), (0, .75)):
        C, h = A+L, L/(2*n)
        b = m+2*eta
        D, heads = single(n, A, C, rho, m, eta)
        mean = (A+C)/2
        radius = 2*b*n/h*sqrt((1+2*rho*mean+mean*mean)/(1-rho*rho))
        error = max(error, abs(np.linalg.norm(D, axis=1).max()/radius-1))
        for j, t in enumerate(np.linspace(A, C, 2*n+1)):
            y = D@heads@[t, 1]
            error = max(error, b-(y[j]-max(np.delete(y, j))))
            site_count += 1
        single_count += 1
    if worst > 2e-6 or error > 1e-7:
        raise ArithmeticError((worst, error))
    return dict(synthetic_only=True, one_query=single_count, single_sites=site_count,
                three_queries=entries, unrestricted_sdps=8*len(entries),
                solver_max_relative_error=worst, solver_max_residual=max(residuals),
                certificate_error=float(error))


if __name__ == "__main__":
    print(json.dumps(checks(), indent=2, allow_nan=False))
