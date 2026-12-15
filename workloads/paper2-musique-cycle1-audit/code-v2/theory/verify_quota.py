"""Independent combinatorial checks of complete top-r lists, with no benchmark inputs."""
from itertools import combinations, product
from math import comb
import json
import numpy as np

from quota import quota_path, robust_gap, few_items, cover_loss, nested


def universe(N, m, r, d):
    S = np.zeros((comb(N, r), N))
    for i, ids in enumerate(combinations(range(N), r)):
        S[i, list(ids)] = 1
    return S, S[:, :m].sum(axis=1) >= d


def cone(path, r, d, rho, eta, gamma=.75, delta=.25):
    """Minimize source radii, holding one winning witness at each site.
    This check uses all competing subsets. It does not restrict optimal vectors to chords.
    """
    import cvxpy as cp
    count, m = len(path["items"]), path["m"]
    S, good = universe(count, m, r, d)
    e = np.where(np.arange(count) < m, -eta, eta)
    x, t = cp.Variable((count, 2)), cp.Variable(nonneg=True)
    cond = [cp.norm(x, axis=1) <= t]
    for points, wanted, margin in [(path["z"], good, gamma), (path["y"], ~good, delta)]:
        for p in points:
            u = path["items"] @ [p, 1.] + e
            witness = S[wanted][np.argmax(S[wanted] @ u)]
            query = np.array([p+rho, np.sqrt(1-rho*rho)])
            cond.append((witness-S[~wanted]) @ (x @ query + e) >= margin)
    task = cp.Problem(cp.Minimize(t), cond)
    task.solve(solver="CLARABEL", tol_gap_abs=1e-9, tol_gap_rel=1e-9, tol_feas=1e-9)
    if task.status not in ("optimal", "optimal_inaccurate"):
        raise ValueError(task.status)
    return float(t.value), float(max(np.max(b.violation()) for b in cond))


def site_check(path, r, d, eta, gamma, delta):
    worst, m = 0., path["m"]
    for time, sign, threshold in [(path["z"], 1, gamma), (path["y"], -1, delta)]:
        for t in time:
            value = robust_gap(path["items"] @ [t, 1.], m, r, d, eta)
            worst = max(worst, threshold-sign*value)
    return worst


def complete_lists():
    rows, cones, counts = [], [], {"quotas": 0, "minimum_size": 0, "all_vertex_sites": 0,
                                  "boundary_sites": 0, "vertices": 0}
    worst = residual = exhaustive = 0.
    for r in range(1, 6):
        for d, n, eta, rho in product(range(1, r+1), [1, 2, 5, 15, 32], [0, .7, 4.], [0., .75, .999]):
            path = quota_path(n, r, d, rho, eta)
            worst = max(worst, site_check(path, r, d, eta, .75, .25),
                        path["lower"]-path["radius"],
                        np.abs(path["vectors"] @ path["heads"].T-path["items"]).max())
            counts["quotas"] += 1
            if n <= 2 and eta == .7:
                S, good = universe(len(path["items"]), path["m"], r, d)
                vertices = np.asarray(list(product((-eta, eta), repeat=S.shape[1]))).T
                for t in [*path["z"], *path["y"]]:
                    scores = path["items"] @ [t, 1.]
                    value = S @ (scores[:, None]+vertices)
                    gap = float((value[good].max(axis=0)-value[~good].max(axis=0)).min())
                    exhaustive = max(exhaustive, abs(gap-robust_gap(scores, path["m"], r, d, eta)))
                    counts["all_vertex_sites"] += 1
                    counts["vertices"] += vertices.shape[1]
            if r <= 4 and n <= 2 and eta != 0 and rho != .999:
                opt, resid = cone(path, r, d, rho, eta)
                residual = max(residual, resid, path["lower"]-opt, opt-path["radius"])
                cones.append([r, d, n, eta, rho, path["lower"], opt, path["radius"], resid])
    for n, r, eta in product(range(1, 33), range(1, 9), [0., 1., 10.]):
        path = few_items(n, r, eta, .75, .25)
        if len(path["items"]) != n+r-1+(n+r)//r:
            raise ArithmeticError("size mismatch")
        worst = max(worst, site_check(path, r, 1, eta, .75, .25))
        counts["minimum_size"] += 1
    for r, d, n in product([1, 3, 5], [1, 2, 3], [1, 3, 9]):
        if d > r:
            continue
        path = quota_path(n, r, d, 0., 0., 1., 0., A=.2, C=1.)
        worst = max(worst, site_check(path, r, d, 0., 1., 0.))
        counts["boundary_sites"] += 2*n+1
    for r, d in [(1, 1), (3, 1), (3, 2), (3, 3), (5, 4)]:
        for n in (4, 16, 64, 256, 1024):
            x = quota_path(n, r, d, .75, .7)
            rows.append([r, d, n, x["lower"]/n**2, x["radius"]/n**2, x["limit"]])
    if worst > 1e-7 or residual > 1e-5 or exhaustive > 1e-7:
        raise ArithmeticError((worst, residual, exhaustive))
    return dict(counts=counts, site_or_vector_error=float(worst), maximum_vertex_error=exhaustive,
                cones=len(cones), max_conic_residual_or_violation=residual,
                cone_columns=["r", "d", "n", "eta", "rho", "lower", "opt", "upper", "residual"],
                cone_results=cones, table_columns=["r", "d", "n", "lower/n^2", "upper/n^2", "limit"],
                table=rows)


def disjoint():
    rng = np.random.default_rng(516104)
    cases = 0
    worst = 0.
    for n in range(3, 10):
        for r in range(1, n):
            for m in range(1, min(4, r)+1):
                S, _ = universe(n, 1, r, 1)
                for _ in range(16):
                    assignment = np.r_[np.arange(m), rng.integers(0, m+1, n-m)]
                    groups = [list(np.where(assignment == j)[0]) for j in range(m)]
                    vals = rng.integers(-4, 7, n)
                    check = cover_loss(vals, groups, r)
                    feasible = np.logical_and.reduce([S[:, g].sum(axis=1) >= 1 for g in groups])
                    u = S @ vals
                    gap = u.max()-u[feasible].max()
                    worst = max(worst, abs(check["loss"]-gap), abs(sum(check["bins"].values())-gap),
                                gap/m-max(check["quotas"].values()))
                    for J, cost in check["quotas"].items():
                        union = [i for j in J for i in groups[j]]
                        wanted = S[:, union].sum(axis=1) >= len(J)
                        worst = max(worst, abs(cost-(u.max()-u[wanted].max())),
                                    check["bins"].get(J, 0)-cost)
                    cases += 1
    if worst:
        raise ArithmeticError(worst)
    return {"cases": cases, "max_error": float(worst)}


def simultaneous():
    count = cones = multi = 0
    worst = cone_error = rotating = 0.
    table = []
    for n, r, rho, eta in product([1, 2, 3, 4, 5, 8, 13, 19, 24, 63],
                                  range(1, 7), [0., .75, .999], [0., .5, 2.]):
        x = nested(n, r, rho, eta, A=1., C=2.)
        if x["m"] != (n+r)//r or len(x["items"])-x["m"] != n+r-1:
            raise ArithmeticError("joint size")
        worst = max(worst, site_check(x, r, 1, eta, .75, .25), x["lower"]-x["radius"],
                    float(np.abs(x["vectors"] @ x["heads"].T - x["items"]).max()))
        count += 1
        if 2 <= n <= 4 and 2 <= r <= 4 and eta in (0., .5) and rho != .999:
            opt, resid = cone(x, r, 1, rho, eta)
            cone_error = max(cone_error, resid, x["lower"]-opt, opt-x["radius"])
            cones += 1
    for r, n in product((2, 4, 6), (4, 16, 64, 256, 1024, 4096)):
        x = nested(n, r, .75, .7)
        table.append([r, n, len(x["items"]), x["lower"]/n**2, x["radius"]/n**2, x["limit"]])
    for r, n, rho in product([1, 2, 3, 4], [4, 6, 8], [0., .75]):
        path = quota_path(n, r, r, rho, 0., A=1., C=2.)
        S, _ = universe(len(path["items"]), path["m"], r, r)
        covered = np.logical_and.reduce([np.sum(S[:, j:path["m"]:r], axis=1) >= 1 for j in range(r)])
        for site, sign, margin in [(path["z"], 1, .75), (path["y"], -1, .25)]:
            vals = S @ (path["items"] @ np.vstack((site, np.ones(len(site)))))
            gap = vals[covered].max(axis=0)-vals[~covered].max(axis=0)
            rotating = max(rotating, float(max(margin-sign*gap)))
            multi += len(site)
    if worst > 1e-6 or cone_error > 1e-5 or rotating > 1e-6:
        raise ArithmeticError((worst, cone_error, rotating))
    return dict(nested=count, max_violation=worst, cones=cones, max_cone_error=cone_error,
                rotating_sites=multi, rotating_violation=rotating,
                columns=["r", "n", "size", "lower/n^2", "upper/n^2", "limit"], table=table)


if __name__ == "__main__":
    print(json.dumps({"full": complete_lists(), "disjoint": disjoint(), "joint": simultaneous()}, allow_nan=False, indent=2))
