"""Same corpus, all sites and all competitors. Only head reuse changes."""
import json
from itertools import combinations
from math import factorial, sqrt
import numpy as np

from orbit import frontier
from verify_orbit import solve


def solve_static(plan):
    """Distinct site and target pairs can use fresh heads with the required Gram.
    Permutations with the same target at one site impose identical constraints.
    Use a free document Gram, without a simplex or centering constraint.
    """
    import cvxpy as cp
    r, N = plan["r"], len(plan["labels"])
    actions = list(combinations(range(N), r))
    rows = np.zeros((len(actions), N))
    for j, S in enumerate(actions):
        rows[j, list(S)] = 1
    K = cp.Variable((N, N), symmetric=True)
    cost = cp.Variable(nonneg=True)
    constraints = [cp.diag(K) <= cost]
    for i, target in enumerate(rows):
        diff = target - np.delete(rows, i, axis=0)
        gaps = plan["margin"] + plan["eta"]*np.abs(diff).sum(axis=1)
        for t in plan["sites"]:
            Y = cp.Variable((N, 2))
            constraints += [cp.bmat([[K, Y], [Y.T, plan["gram"]]]) >> 0,
                            diff @ (t*Y[:, 0]+Y[:, 1]) >= gaps]
    problem = cp.Problem(cp.Minimize(cost), constraints)
    problem.solve(solver="SCS", eps=1e-8, max_iters=100000)
    if problem.status != cp.OPTIMAL:
        raise ArithmeticError(problem.status)
    return sqrt(float(cost.value)), max(float(np.max(c.violation())) for c in constraints)


def checks():
    from cvxpy import __version__ as cvxpy_version
    from scs import __version__ as scs_version
    n, r, rho = 2, 2, .5
    N = 2*n+r
    p = frontier(n, r, rho)
    A = float(min(p["sites"]))
    b = p["margin"]+2*p["eta"]
    static_cost = b*sqrt(r*(N-r)*(N-1)/(1+A*A+2*rho*A))/N
    result = dict(n=n, r=r, N=N, rho=rho, sites=p["sites"].tolist(),
                  margin=p["margin"], eta=p["eta"], permutations=factorial(N),
                  cvxpy=cvxpy_version, scs=scs_version)
    for name, target, (R, residual) in (
            ("fresh_heads_all_competitors", static_cost, solve_static(p)),
            ("tied_heads_all_competitors", p["upper"],
             solve(p, full=True, every=True, solver="SCS")),
            ("tied_heads_opposite_only", p["upper"],
             solve(p, full=True, every=False, solver="SCS"))):
        discrepancy = abs(R/target-1)
        if not max(discrepancy, residual) < 1e-5:
            raise ArithmeticError((name, discrepancy, residual))
        result[name] = dict(radius=R, formula=target, relative_error=discrepancy,
                            maximum_solver_violation=residual)
    result["tied_over_fresh_all_competitors"] = p["upper"]/static_cost
    return result


if __name__ == "__main__":
    print(json.dumps(checks(), indent=2, allow_nan=False))
