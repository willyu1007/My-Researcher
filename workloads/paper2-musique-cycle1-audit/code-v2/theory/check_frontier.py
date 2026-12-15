"""Independent direct conic and affine checks on the candidate theorem.

The conic program uses no tangent, transfer inequality or axis choice. It
conditions on sites, the incidence layout, and assigned endpoint witnesses.
It is a stress test, not an optimizer over all possible systems.
"""
from itertools import product
from math import sqrt
import json

import numpy as np

from frontier import sharp_small_error, sharp_two, encoded
from independent_lp import min_width
from robust_path import hvalue
from finite_design import design


def _source_matrix(x):
    n, r = len(x["bad"]), x["budget"]
    c = x["colors"]
    anchors = (int(c.max())+1)*(r-1)
    items = np.zeros((3*n, anchors+3*n), dtype=np.int16)
    for i, j in enumerate(np.r_[c.repeat(2), c]):
        items[i, j*(r-1):(j+1)*(r-1)] = 1
        items[i, anchors+i] = 1
    assert (items.sum(axis=1) == r).all()
    return items


def norm_relaxation(x, rho, gamma, delta):
    import cvxpy as cp
    z, y = x["good_points"], x["bad_points"]
    n = len(y)
    incidence = _source_matrix(x)
    penalty = x["eta"] * np.abs(incidence[:2*n, None] - incidence[None, 2*n:]).sum(axis=-1)
    # Directly optimize three vectors per gap with a Euclidean radius epigraph.
    v = cp.Variable((3*n, 2))
    radius = cp.Variable(nonneg=True)
    head = np.array([[1, 0], [rho, np.sqrt(1-rho**2)]])
    lines = v @ head.T
    constraints = [cp.norm(v, axis=1) <= radius]
    sites = np.column_stack((y, np.ones(n)))
    scores = lines @ sites.T
    winning_bad = cp.diag(scores[2*n:, :])
    constraints += [scores[:2*n, :] - cp.reshape(winning_bad, (1, n), order='C') <= penalty-delta]
    for i, t in enumerate(z):
        for j, row in ((i, 2*i), (i-1, 2*i-1)):
            if 0 <= j < n:
                constraints += [(lines[row] - lines[2*n+j]) @ np.array([t, 1]) >= gamma+penalty[row, j]]

    prog = cp.Problem(cp.Minimize(radius), constraints)
    value = prog.solve(solver="CLARABEL", tol_gap_abs=1e-9, tol_gap_rel=1e-9, tol_feas=1e-9)
    if prog.status != cp.OPTIMAL:
        raise ArithmeticError(prog.status)
    model = {"good": lines.value[:2*n], "bad": lines.value[2*n:], "penalty": penalty}
    res = max(0., gamma-min(hvalue(model, z)), max(hvalue(model, y))+delta,
              np.linalg.norm(v.value, axis=1).max()-value)
    return float(value), float(res)



def realized_error(x, gamma, delta):
    z, y = x["good_points"], x["bad_points"]
    tau = gamma + delta
    n = len(y)
    source = _source_matrix(x)
    real_penalty = (2*x["budget"]-2*(source[:2*n] @ source[2*n:].T))*x["eta"]
    res = max(np.abs(real_penalty-x["penalty"]).max(), gamma-min(hvalue(x, z)),
              max(hvalue(x, y))+delta, 0)
    if "heads" in x:
        v = x["embeddings"]
        res = max(res, x["lower"]-x["radius"],
                  np.abs(v @ x["heads"].T-np.vstack([x["good"], x["bad"]])).max())
    if res > 5e-7*tau:
        raise ArithmeticError(("witness", n, res))
    return float(res)


def finite_checks():
    count = 0
    arbitrary = 0
    maximum = 0
    rng = np.random.default_rng(2160516)
    for n, b, m, delta, L in product([1, 2, 3, 5, 8], [0, .375, 1., 1.25, 4/3],
                                        [1, 2, 3, 8], [0, .25], [.5, 4.]):
        if m*(4-2*b) < 4-1e-12:
            continue
        x = sharp_small_error(n, b, m, 1-delta, delta, L)
        minimum = (2+(n-1)*sqrt(4-2*b))**2 / L
        direct = min_width(x["good_points"], x["bad_points"], x["colors"], b, 1-delta, delta)
        maximum = max(maximum, realized_error(x, 1-delta, delta), abs(direct-minimum),
                      abs(np.ptp(x["good"][:, 0])-minimum))
        count += 1
        # Free directed costs and irregular grid, without prescribed colors.
        lengths = rng.uniform(.2, 1, 2*n)
        sites = np.r_[1, 1+np.cumsum(lengths)*L/sum(lengths)]
        relaxed = design(sites[::2], sites[1::2], range(n), b, 1-delta, delta)
        maximum = max(maximum, minimum-relaxed["width"])
        arbitrary += 1
    two = 0
    for b in sorted(set(np.linspace(0., 4., 81).tolist()+[1.499, 1.501, 1.999, 2.001])):
        value = ((2+sqrt(4-2*b))**2 if b <= 1.5 else 2*b*b/(b-1) if b < 2 else 8)
        m = sharp_two(b, .5, .5, 1., .25, 4)
        direct = min_width(m["good_points"], m["bad_points"], m["colors"], b, .5, .5)
        maximum = max(maximum, realized_error(m, .5, .5), abs(direct-value))
        for _ in range(4):
            sizes = rng.uniform(.2, 1, 4)
            v = np.r_[1., 1+np.cumsum(sizes)/sum(sizes)]
            optimum = min_width(v[::2], v[1::2], range(2), b, .5, .5)
            maximum = max(maximum, value-optimum)
            arbitrary += 1
        two += 1
    if maximum > 1e-7:
        raise ArithmeticError(("finite", maximum))
    return {"exact_first_spacing_cases": count, "two_gap_cases": two, "irregular_grids": arbitrary,
            "maximum_absolute_error_or_violation": float(maximum), "grid_seed": 2160516}


def encoder_checks():
    table = []
    maximum = 0.
    for rho, b, m, n, budget in product([0, .5, .95, .999], [0, .75, 4/3, 2, 5, 12],
                                          [1, 3, 32], [1, 2, 5, 10, 32], [2, 4]):
        x = encoded(n, b, m, rho, .75, .25, 2., .5, budget)
        maximum = max(maximum, realized_error(x, .75, .25))
    for rho, n in product([0, .5, .95, .999], [4, 16, 64, 256, 1024]):
        x = encoded(n, 1.5, 3, rho, .8, .2, 5, 1)
        table.append({"rho": rho, "n": n, "lower_over_n2": x["lower"]/n**2,
                      "upper_over_n2": x["radius"]/n**2, "limit": x["limit"]})
    worst = 0.
    results = []
    for rho, b, m, n in product([0, .5, .95], [0., 1.25, 2., 4.], [2, 5], [2, 4, 7]):
        x = encoded(n, b, m, rho, .8, .2, 3., .25, 3)
        opt, res = norm_relaxation(x, rho, .8, .2)
        worst = max(worst, res, x["lower"]-opt, opt-x["radius"])
        results.append([rho, b, m, n, x["lower"], opt, float(x["radius"]), res])
    if worst > 5e-6:
        raise ArithmeticError(("conic", worst))
    return {"geometries": 4*6*3*5*2, "maximum_geometry_residual": maximum,
            "socp_count": len(results), "max_conic_residual_or_sandwich_violation": float(worst),
            "convergence_example": table,
            "conic_columns": ["rho", "diameter", "profiles", "n", "lower", "opt", "upper", "residual"],
            "conic_rows": results}


if __name__ == "__main__":
    print(json.dumps({"finite": finite_checks(), "encoder": encoder_checks()}, indent=2, allow_nan=False))
