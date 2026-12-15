"""Verify disjoint-packing certificates on a fresh pass, independently of the LP and greedy code."""
import json
from pathlib import Path
import os
import frames


def rebuild(pairs, mode):
    rows, mapping = [], {}
    for pair in pairs:
        ids = set()
        for t in frames.tokens(pair, mode):
            if t not in mapping:
                mapping[t] = len(mapping)
            ids.add(mapping[t])
        rows.append(sorted(ids))
    return rows


def inspect(rows, record):
    from collections import Counter
    def require(ok):
        if not ok:
            raise ValueError("inconsistent packing certificate")
    require(record["id"] == frames.PIN and record["incidence"] == frames.key(rows))
    s = record["selected"]
    require(all(type(i) is int and 0 <= i < len(rows) for i in s))
    counts = Counter(k for i in s for k in rows[i])
    require(max(counts.values(), default=0) <= 1)
    w = record["weights"]
    all_keys = {str(k) for row in rows for k in row}
    require(set(w) <= all_keys and all(type(n) is int and n > 0 for n in w.values()))
    q = record["stats"]["denominator"]
    require(type(q) is int and q >= 1)
    minimum = min(sum(w.get(str(k),0) for k in row) for row in rows)
    require(minimum >= q)
    total = sum(w.values())
    require(record["stats"] == dict(floor=len(s),ceiling=total//q,
                                     total=total, coverage_min=minimum,denominator=q))
    return len(s), total//q


def solve_steps(rows):
    import numpy as np
    from scipy.optimize import milp, LinearConstraint, Bounds
    from scipy.sparse import csr_matrix
    n = len(rows)
    matrix = csr_matrix((np.ones(sum(map(len,rows))),
                         [k for row in rows for k in row],
                         np.cumsum([0]+list(map(len,rows))))).T
    result = milp(c=-np.ones(n), integrality=1, bounds=Bounds(0,1),
                  constraints=LinearConstraint(matrix, -np.inf,1),
                  options=dict(time_limit=180, mip_rel_gap=0))
    if result.x is None:
        raise ValueError("no integer solution returned")
    return np.flatnonzero(result.x > 0.5).tolist()


if __name__ == "__main__":
    import argparse
    p = argparse.ArgumentParser()
    p.add_argument("--solve",action="store_true")
    args = p.parse_args()
    root = Path(os.environ["P516_SUPPLY"])
    pairs = frames.all_pairs(root)
    for mode in ("steps","both","text"):
        rows = rebuild(pairs,mode)
        if args.solve and mode=="steps":
            original = json.loads((root/"checks/packing-steps-5.json").read_text())
            inspect(rows, original)
            original["selected"] = solve_steps(rows)
            original["stats"]["floor"] = len(original["selected"])
            inspect(rows, original)
            frames.save(root/"checks/packing-steps-mip.json", original)
        for path in sorted((root/"checks").glob(f"packing-{mode}-*.json")):
            record = json.loads(path.read_text())
            if mode!=record["policy"]:
                raise ValueError("wrong overlap policy")
            print(path.name,inspect(rows,record),flush=True)
