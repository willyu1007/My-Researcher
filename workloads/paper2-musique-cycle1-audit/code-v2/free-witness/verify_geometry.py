"""Small finite shared-corpus witnesses. Enumerations restrict the template as stated."""
from collections import Counter
from itertools import combinations, permutations, islice, product
from math import comb, factorial, sqrt, lcm
import json
import numpy as np
from geometry import (nodes, tree_rows, extend, realize, five_certificate,
                      circuit_order, circuit_rows)
from paths import roles, schedule, lines, assign, margins, pack_passive


def optimal_energy_orders(N):
    """All rank assignments. Compare exact integer costs of the mean extension."""
    if N not in (3, 5, 7, 9):
        raise ValueError("use 3,5,7,9 (explicit factorial enumeration)")
    parts = nodes(N)
    scale = lcm(*(hi-lo for lo, hi, _, _ in parts))
    B = np.zeros((len(parts), N), dtype=np.int64)
    for i, (lo, hi, _, _) in enumerate(parts):
        B[i, lo:hi] = scale//(hi-lo)
    diff = np.stack([B[i]-B[parent] for i, (_, _, parent, _) in enumerate(parts) if i])
    best = {}
    source = permutations(range(N))
    while batch := list(islice(source, 4096)):
        ranks = np.array(batch, dtype=np.int64)
        energy = np.sum((ranks @ diff.T)**2, axis=1)
        codes = (ranks % 2) @ (1 << np.arange(N))
        for code in np.unique(codes):
            indices = np.flatnonzero(codes == code)
            i = indices[energy[indices].argmin()]
            key = tuple(np.flatnonzero(ranks[i] % 2).tolist())
            item = (int(energy[i]), batch[i])
            if key not in best or item < best[key]:
                best[key] = item
    return {key: (z/(scale*N)**2, order) for key, (z, order) in best.items()}



def direct(features, scores, words, sites, rho, r, m, eta, all_sets=True):
    """Only the actual document/head dot products feed the site checks."""
    D, heads, factors = realize(features, scores, rho)
    gram = np.array([[1, rho], [rho, 1.]])
    error, checks, least = 0., 0, float('inf')
    for Y, word, P, factor in zip(scores, words, heads, factors, strict=True):
        expected = factor*(Y-Y.mean(axis=0))
        error = max(error, float(abs(P.T @ P-gram).max()),
                    float(abs(D @ P-expected).max()/max(1, abs(expected).max())))
        coeff = D @ P
        values = coeff @ np.vstack((sites, np.ones(len(sites))))
        for i, x in enumerate(values.T):
            if r == 1:
                positive = (np.array(word) == (1-i%2))
                gap = x[positive].max()-x[~positive].max()-2*eta
            elif all_sets:
                gap = margins(word, x, r, eta, not i%2)[1]
            else:
                # Unrestricted top-r at an even site is a rainbow.
                # At odd sites compare best nonrainbow to best rainbow.
                c = np.array(word)
                good = sum(x[c == j].max() for j in range(r))
                bad = max(np.sort(x[c != j])[-r:].sum() for j in range(r))
                gap = (-1)**i*(good-bad)-2*r*eta
            least = min(least, float(gap))
            checks += 1
    if least < m-1e-6 or error > 1e-7 or min(factors) < 1-1e-10:
        raise ArithmeticError((least, m, error))
    return dict(N=len(D), r=r, queries=len(words), sites_checked=checks,
                rho=rho, m=m, eta=eta, dimension=D.shape[1],
                radius=float(np.linalg.norm(D, axis=1).max()),
                least_margin_or_lower_bound=least, relative_or_gram_error=error)


def binary():
    records = []
    for N in (3, 5, 7, 9):
        choices = optimal_energy_orders(N)
        if len(choices) != comb(N, N//2):
            raise ArithmeticError("missing binary query")
        words = [[1-int(i in key) for i in range(N)] for key in choices]
        orders = [np.array(p) for _, p in choices.values()]
        tree = tree_rows(N)
        circuit = circuit_rows(N)
        t = np.arange(1., N+1.)
        for rho, eta in product((0., .5, .98), (0., .25, 1.)):
            m = .5
            b = m+2*eta
            ys = [b*np.column_stack((2*t[p], -t[p]**2)) for p in orders]
            entry = direct(tree, ys, words, t, rho, 1, m, eta)
            entry["design"] = "mean_tree"
            entry["all_rank_assignments"] = factorial(N)
            entry["max_min_energy"] = max(z for z, _ in choices.values())
            records.append(entry)
            if N >= 8:
                ys = [b*circuit_order(w)[1] for w in words]
                entry = direct(circuit, ys, words, t, rho, 1, m, eta)
                entry["design"] = "affine_constraints"
                if entry["dimension"] > N-N//8:
                    raise ArithmeticError("did not save axes")
                records.append(entry)
    return records


def constructions(packed):
    for n, r, block in [(3, 2, 2), (2, 3, 1), (12, 2, 3), (32, 2, 8),
                        (64, 3, 8), (64, 4, 8), (120, 5, 10)]:
        offset = 0
        if packed:
            if (n, r) == (2, 3):
                block, offset = 2, 2
            pairs = schedule(n+offset, r, block)[offset:]
            req = pack_passive(pairs, r, 2*r+2)
        else:
            req = lines(schedule(n, r, block), r, block=block)
        yield n, r, block, offset, req


def many_slots(packed=False):
    rng = np.random.default_rng(516104)
    all_results = []
    # Preserve the first construction's extra documents where needed.
    for n, r, block, offset, req in constructions(packed):
        supply, need = Counter(roles(n, r)), Counter(d.color for d in req)
        if packed and need-supply:
            raise ArithmeticError((n, r, "original supply insufficient"))
        colors = list((supply | need).elements())
        words = [rng.permutation(colors).tolist() for _ in range(6)]
        docs = [assign(req, w, n) for w in words]
        # x = n (t - 1) / 3, fixed interval [1,4].
        t = np.linspace(1., 4., 2*n+1)
        for rho, eta in product((0., .7), (0., .25)):
            m = .5
            y = [(m+2*r*eta)*np.array([[d.slope*n/3, d.intercept-d.slope*n/3]
                                       for d in items]) for items in docs]
            entry = direct(tree_rows(len(colors)), y, words, t, rho, r, m, eta, n <= 3)
            entry.update(n=n, run=block, original_N=2*n+r, added=len(colors)-(2*n+r),
                         all_competing_sets=n <= 3)
            if packed:
                entry.update(run_length=block, gap_offset=offset, requests=len(req),
                             max_passive_sites=2*r+2)
            all_results.append(entry)
    return all_results


def checks():
    pentagon = five_certificate()
    results, many, packed = binary(), many_slots(), many_slots(True)
    return dict(exact_five=pentagon, tighter_five=five_certificate(tight=True),
                binary=results, multigroup=many, packed=packed,
                packed_pairs=sum(z["queries"] for z in packed),
                packed_sites=sum(z["sites_checked"] for z in packed),
                packed_max_error=max(z["relative_or_gram_error"] for z in packed),
                packed_least_bound=min(z["least_margin_or_lower_bound"] for z in packed),
                head_pairs=sum(z["queries"] for z in results+many),
                sites=sum(z["sites_checked"] for z in results+many),
                max_error=max(z["relative_or_gram_error"] for z in results+many),
                least_bound=min(z["least_margin_or_lower_bound"] for z in results+many))


if __name__ == '__main__':
    print(json.dumps(checks(), indent=2, allow_nan=False))
