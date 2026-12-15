"""Direct permutation SDP, symmetry reduction, exact arithmetic and vector checks."""
from itertools import combinations, permutations, product
from math import sqrt
import json
import numpy as np
from orbit import frontier, build, realize, complete


def comparisons(plan, every=False):
    N, r = len(plan["labels"]), plan["r"]
    candidates = list(combinations(range(N), r))
    mat, target = [], []
    for i, t in enumerate(plan["sites"]):
        w = set(range(i, i+r))
        for S in candidates:
            if set(S) == w or (not every and complete(plan["labels"], S, r) == (i%2 == 0)):
                continue
            delta = np.zeros(N)
            delta[list(w)] += 1
            delta[list(S)] -= 1
            mat.append(np.r_[t*delta, delta])
            target.append(plan["margin"]+plan["eta"]*abs(delta).sum())
    return np.stack(mat), np.array(target)


def solve(plan, full=False, every=False, solver="CLARABEL"):
    import cvxpy as cp
    N = len(plan["labels"])
    # Work in a normalized score scale to keep the Gram matrix well conditioned.
    R = plan["upper"]
    mat, target = comparisons(plan, every)
    t = cp.Variable(nonneg=True)
    if full:
        Y = cp.Variable((N,N), symmetric=True)
        constraints = [cp.diag(Y) <= t]
        queries = permutations(range(N))
    else:
        Y = N/(N-1)*t*np.eye(N)
        constraints = []
        queries = [tuple(range(N))]
    for pi in queries:
        X = cp.Variable((N, 2))
        constraints.append(cp.bmat([[Y, X], [X.T, plan["gram"]]]) >> 0)
        constraints.append(mat @ cp.vec(X[list(pi)], order="F") >= target/R)
    task = cp.Problem(cp.Minimize(t), constraints)
    if solver == "SCS":
        task.solve(solver=solver, eps=1e-8, max_iters=100000)
    else:
        task.solve(solver=solver, tol_gap_abs=1e-9, tol_gap_rel=1e-9, tol_feas=1e-9)
    if task.status not in ("optimal", "optimal_inaccurate"):
        raise ArithmeticError(task.status)
    return R*sqrt(max(0., float(t.value))), max(float(np.max(c.violation())) for c in constraints)


def _positive_flow(edges, vector):
    """Integer positive edge weights with exact prescribed divergence up to scale."""
    from collections import deque, defaultdict
    scale = len(edges)+1
    balances = [scale*x for x in vector]
    N = len(vector)
    start, end = N, N+1
    for a, b in edges:
        balances[a] += 1
        balances[b] -= 1
    total = sum(max(0, x) for x in balances)
    residual = [defaultdict(int) for _ in range(N+2)]
    for a, b in sorted(edges):
        residual[a][b] = total
    for j, z in enumerate(balances):
        if z < 0:
            residual[start][j] = -z
        elif z > 0:
            residual[j][end] = z
    sent = 0
    while sent < total:
        reached = {start: start}
        queue = deque([start])
        while queue and end not in reached:
            u = queue.popleft()
            for v, capacity in residual[u].items():
                if capacity and v not in reached:
                    reached[v] = u
                    queue.append(v)
        if end not in reached:
            return False
        k, v = total, end
        while v != start:
            u = reached[v]
            k = min(k, residual[u][v])
            v = u
        v = end
        while v != start:
            u = reached[v]
            residual[u][v] -= k
            residual[v][u] += k
            v = u
        sent += k
    verify = [0]*N
    for a, b in edges:
        mass = 1+residual[b][a]
        verify[a] -= mass
        verify[b] += mass
    if verify != [scale*t for t in vector]:
        raise ArithmeticError("invalid dual flow")
    return True


def exact_dual(n, r):
    """Derive directed comparisons from actual roles and optimum boundary ties.
    Use coordinates 2j-(r-1), sites 2i and integer score gap 4r.
    """
    from orbit import roles
    labels = roles(n, r)
    N = len(labels)
    x = [2*j-r+1 for j in range(N)]
    tight = {}
    for i in range(2*n+1):
        w = set(range(i, i+r))
        scores = [4*i*z-z*z for z in x]
        lower = min(scores[j] for j in w)
        upper = max(scores[j] for j in range(N) if j not in w)
        wanted = complete(labels, w, r)
        if lower-upper != 4*r or wanted != (i%2 == 0):
            raise ArithmeticError("wrong window")
        for a in sorted(w):
            if scores[a] != lower:
                continue
            for b in range(N):
                if (b not in w and scores[b] == upper and
                        complete(labels, (w-{a})|{b}, r) != wanted):
                    tight[a, b] = i
    edges = {(a, b) for (a, b), i in tight.items() if a < b and (b,a) in tight and i < tight[b,a]}
    reached = {0}
    while True:
        add = {x for a, b in edges if a in reached or b in reached for x in (a, b)}
        if add <= reached:
            break
        reached.update(add)
    moments = [[i**p for i in x] for p in (1, 2)]
    flows = [_positive_flow(edges, [N*y-sum(u) for y in u]) for u in moments]
    return dict(n=n, r=r, directed_edges=len(edges), connected=len(reached)==N, flows=flows,
                certified=all(flows) and len(reached)==N)


def checks():
    import cvxpy
    import scs
    from collections import Counter
    rng = np.random.default_rng(260516)
    algebraic = [exact_dual(n, r) for r in range(1, 13) for n in range(r, 35)]
    if not all(q["certified"] for q in algebraic):
        raise ArithmeticError("missing dual flow at n >= r")
    short = exact_dual(1, 2)
    if short["certified"]:
        raise ArithmeticError("short path should fail")
    raw, reduced, table = [], [], []
    norms = Counter()
    for (n, r), rho in product([(1,1), (1,2), (1,3), (2,1)], [0., .25, .75]):
        plan = frontier(n, r, rho)
        R, res = solve(plan, full=True, solver="SCS")
        R0, res0 = solve(plan)
        norms["raw_sdp_residual"] = max(norms["raw_sdp_residual"], res)
        norms["reduced_sdp_residual"] = max(norms["reduced_sdp_residual"], res0)
        norms["symmetry_relative_difference"] = max(norms["symmetry_relative_difference"],
                                                    abs(R-R0)/plan["upper"])
        if n == 1 and r == 2:
            X = plan["scores"].copy()
            for i in range(2):
                X[i::2] -= X[i::2].mean(axis=0)
            pairs, target = comparisons(plan, every=True)
            if np.min(pairs @ X.ravel(order="F")-target) < -1e-9:
                raise ArithmeticError("short-path counterexample")
        raw.append([n, r, rho, plan["lower"], R, R0, plan["upper"], res, res0])
    for r in (1, 2, 3, 4):
        for n, rho in product([r, r+1, r+2], [0., .5, .85]):
            plan = frontier(n, r, rho)
            R, res = solve(plan)
            norms["exact_formula_relative_difference"] = max(
                norms["exact_formula_relative_difference"], abs(plan["upper"]-R)/plan["upper"])
            norms["reduced_sdp_residual"] = max(norms["reduced_sdp_residual"], res)
            reduced.append([n, r, rho, plan["upper"], R, res])
    for r in (1, 2, 4, 8):
        for n in [r, 2*r, 4*r, 16*r, 64*r]:
            plan = frontier(n, r, .5)
            table.append([n, r, plan["upper"]/n**2.5, plan["limit"]])
    count = 0
    for n, r, rho in product([2, 4, 8, 24], [1, 2, 3, 6], [0., .5, .95, .999]):
        if n < r:
            continue
        plan = build(n, r, rho)
        D = plan["documents"]
        for _ in range(20):
            pi = rng.permutation(len(D))
            Q = realize(plan, pi)
            norms["gram_error"] = max(norms["gram_error"], float(np.abs(Q.T@Q-plan["gram"]).max()))
            norms["relative_score_error"] = max(norms["relative_score_error"],
                float(np.abs(D[pi]@Q-plan["scores"]).max()/plan["upper"]))
            result = (D[pi]@Q) @ np.vstack([plan["sites"], np.ones(len(plan["sites"]))])
            for i, values in enumerate(result.T):
                margin = min(values[i:i+r])-max(np.delete(values, range(i, i+r)))
                norms["margin_error"] = max(norms["margin_error"], float(abs(margin-1.)))
            count += 1
    if max(norms.values()) > 1e-5:
        raise ArithmeticError(norms)
    return dict(exact_integer_checks=len(algebraic), dual_cases=algebraic, counterexample=short,
                raw_count=len(raw), reduced_additional_count=len(reduced), vectors=count,
                cvxpy=cvxpy.__version__, scs=scs.__version__, maxima=dict(norms),
                raw_columns=["n","r","rho","lower","full_scs","reduced_clarabel","upper",
                             "scs_residual","clarabel_residual"], raw=raw,
                reduced_columns=["n","r","rho","theorem","reduced","residual"], reduced=reduced,
                asymptotic_columns=["n","r","R/n^(5/2)","limit"], asymptotic=table)


if __name__ == "__main__":
    print(json.dumps(checks(), allow_nan=False, indent=2))
