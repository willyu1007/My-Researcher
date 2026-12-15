"""Cost profiles on invented nonadditive lists. No natural references or data."""
from fractions import Fraction as F
from itertools import combinations
from hashlib import sha256
import json

import numpy as np
from trace_bounds import trace_bounded, screen_cost


def checks():
    domain, eta, m, cap = (1, 20), F(1, 4), F(1, 2), 200_000
    results = []
    rng = np.random.default_rng(516811)
    for r in (2, 3, 4, 5, 6):
        keys = list(combinations(range(20), r))
        for rule in ("separation_two", "near_tied", "flat"):
            y = {}
            for key in keys:
                pairs = sum(i+2 in key for i in key)
                if rule == "separation_two":
                    a = sum(2*(i+1) for i in key)
                    b = -sum((i+1)**2 for i in key)+F(5*pairs, 2)
                elif rule == "near_tied":
                    a, b = 0, -2*int(pairs > 0)
                else:
                    a, b = 0, 0
                y[key] = a, b
            answer = screen_cost(y, domain, eta, m, max_pairs=cap)
            bands = answer.pop("bands")
            record = dict(slots=r, rule=rule, **answer)
            results.append(record)
            if bands is None:
                record.update(status="screen_capped", requests=None, probe_points=0)
                continue
            digest = sha256(json.dumps([[k, list(map(str, v))] for k, v in bands.items()],
                                      separators=(",", ":")).encode()).hexdigest()
            labels = {k: len({i % r for i in k}) == r for k in bands}
            out = trace_bounded(y, labels, domain, eta, m, max_pairs=cap, with_adverse=True)
            if out["cost"]["bands"] != bands:
                raise ArithmeticError("changed mask")
            record.update(status=out["status"], requests=len(bands), request_digest=digest,
                          adverse_bound=out["adverse_bound"], probe_points=0)
            # Compute all raw scores at half-grid sites, in quarters. Compare all
            # nominal co-/near-winners plus 3 seeded box corners at every point.
            slopes, offsets = np.array([(2*a, int(4*b)) for a, b in y.values()],
                                      dtype=np.int64).T
            ids = np.array(keys, dtype=np.int64)
            for t2 in range(2, 41):
                score = slopes*t2+offsets
                for i in range(4):
                    values = score if not i else score+rng.choice([-1, 1], 20)[ids].sum(axis=1)
                    winners = np.flatnonzero(values > values.max()-2)
                    t = F(t2, 2)
                    # Many ties repeat across corners. Verify whole-interval
                    # status once outside this loop on the flat fixture.
                    if rule == "flat":
                        if not i and t2 == 2 and (
                            len(bands) != len(keys) or not all(x.has(1) and x.has(20)
                                                            for x in bands.values())):
                            raise ArithmeticError("missing tied candidate")
                    elif any(keys[q] not in bands or not bands[keys[q]].has(t)
                             for q in winners):
                        raise ArithmeticError(("missed near-winner", t, i))
                    record["probe_points"] += 1
    return dict(synthetic_only=True, domain=domain, eta=str(eta), margin=str(m),
                pair_cap=cap, results=results)


if __name__ == "__main__":
    print(json.dumps(checks(), indent=2, allow_nan=False))
