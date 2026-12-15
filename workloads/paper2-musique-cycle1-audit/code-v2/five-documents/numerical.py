"""Optional floating point controls. The proof does not depend on the solver."""
import json
from importlib.metadata import version
import warnings
import numpy as np

from cuts import ACTIVE, INACTIVE, parse
from fixed import root_box, matrices


def vectors():
    K = np.array(matrices(root_box()[0])[0], dtype=float)
    eig, Q = np.linalg.eigh(K)
    # Realize the documents in a 4-flat, reserving the fifth coordinate for both heads.
    D = np.zeros((5,5))
    D[:,:4] = Q[:,1:] * np.sqrt(eig[1:])
    orders = ACTIVE + INACTIVE
    t = np.arange(1,6)
    jumps = np.diff(np.column_stack((2*t,t*t)), axis=0)
    residuals = [np.max(np.abs(D @ D.T - K))]
    gaps, scales = [],{}
    for order in orders:
        path = D[list(parse(order))]
        rows = np.diff(path, axis=0)
        heads = rows.T @ np.linalg.solve(rows@rows.T, jumps)
        scales[order] = float(1/np.linalg.svd(heads, compute_uv=False)[0])
        heads *= scales[order]
        d, V = np.linalg.eigh(np.eye(2) - heads.T@heads)
        heads[4] = V[:,-1] * np.sqrt(max(0,d[-1]))
        residuals.append(np.max(np.abs(heads.T@heads - np.eye(2))))
        # Signed head convention. Compare even against other documents of the same label.
        scores = np.column_stack((t, -np.ones(5))) @ heads.T @ path.T
        gaps.extend(scores[i,i]-s for i,row in enumerate(scores) for j,s in enumerate(row) if i!=j)
    return dict(orders=len(orders), comparisons=len(gaps), min_gap=float(min(gaps)),
                worst_residual=float(max(residuals)), scales=scales)


def gram_program(orders):
    """Fix only the winner at each site. No assumption on increments or symmetry."""
    import cvxpy as cp
    K, tau = cp.Variable((5,5),symmetric=True), cp.Variable()
    cons = [cp.diag(K) <= tau]
    count = 0
    for order in orders:
        p = parse(order)
        X = cp.Variable((5,2))
        cons.append(cp.bmat([[K,X],[X.T,np.eye(2)]]) >> 0)
        for i, winner in enumerate(p):
            scores = (i+1)*X[:,0] + X[:,1]
            for j, other in enumerate(p):
                if (j-i)%2:
                    cons.append(scores[winner]-scores[other] >= 1)
                    count += 1
    task = cp.Problem(cp.Minimize(tau), cons)
    with warnings.catch_warnings(record=True) as messages:
        warnings.simplefilter("always")
        value = task.solve(solver="CLARABEL", tol_gap_rel=1e-10, tol_gap_abs=1e-10,
                           tol_feas=1e-10, max_iter=400)
    return dict(orders=list(orders), comparisons=count, radius_sq=float(value),
                status=task.status, warnings=[str(m.message) for m in messages],
                max_constraint_violation=max(float(np.max(c.violation())) for c in cons))


def run_controls():
    sets = [("01234",), ACTIVE, ACTIVE + INACTIVE[:4], ACTIVE + INACTIVE[1:]]
    return dict(versions={k:version(k) for k in ("numpy","cvxpy","clarabel")},
                realization=vectors(), fixed_winners=[gram_program(o) for o in sets])


if __name__=="__main__":
    print(json.dumps(run_controls(), indent=2, allow_nan=False))
