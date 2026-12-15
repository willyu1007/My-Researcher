"""Finite stress checks. No asymptotic constants are estimated from these runs."""
from fractions import Fraction as F
from collections import Counter, defaultdict
from itertools import product, combinations
import json


def split_weight(weights):
    """Return one cut in the midpoint binary tree with two balanced signed sums."""
    total = sum(weights)
    if not total or 4*max(map(abs, weights)) >= total:
        raise ValueError("a positive total exceeding four times the largest weight is required")
    i, j = 0, len(weights)
    while j-i >= 2:
        k = (i+j)//2
        left, right = sum(weights[i:k]), sum(weights[k:j])
        if total <= 3*left <= 2*total:
            return (i, k)
        if total <= 3*right <= 2*total:
            return (k, j)
        if 3*left > 2*total:
            j = k
        elif 3*right > 2*total:
            i = k
        else:
            raise ArithmeticError("no large branch")
    raise ArithmeticError("reached a leaf")


def shifted(counts, depth):
    """Monochrome unit packets. Divide exactly by color, with no geometric cut claim."""
    scale = 2**(depth+1)
    if depth < 1 or not counts or min(counts) < scale:
        raise ValueError("use at least one packet per minimum-width part per color")
    shares = [0]*depth
    reunions = [0]*depth
    ratio = error = F(0)
    for n in counts:
        cells = [{i: scale for i in range(n)}]
        for j in range(1, depth+1):
            width = scale//2**j
            new = [defaultdict(int) for _ in range(2**j+1)]
            old_shared = set()
            for k, packets in enumerate(cells):
                if j == 1:
                    parts = [0, 1, 2]
                    sizes = [width//2, width, width//2]
                elif k == 0:
                    parts, sizes = [0, 1], [width//2]*2
                elif k == len(cells)-1:
                    parts, sizes = [2*k-1, 2*k], [width//2]*2
                else:
                    parts, sizes = [2*k-1, 2*k, 2*k+1], [width//2, width, width//2]
                needed = [n*d for d in sizes]
                available = []
                for key, size in packets.items():
                    if size == scale:
                        available.append(key)
                        continue
                    old_shared.add(key)
                    loc = 0 if k > 0 and key in cells[k-1] else -1
                    new[parts[loc]][key] += size
                    needed[loc] -= size
                if min(needed) < 0 or sum(needed) != scale*len(available):
                    raise ArithmeticError("wrong incoming mass")
                if (j+k) % 2:
                    available.reverse()
                index = 0
                consumed = 0
                for tgt, size in zip(parts, needed):
                    private, fractional = 0, []
                    while size:
                        amount = min(size, scale-consumed)
                        new[tgt][available[index]] += amount
                        size -= amount
                        consumed += amount
                        if amount == scale:
                            private += 1
                        else:
                            fractional.append(amount)
                        if consumed == scale:
                            index += 1
                            consumed = 0
                    if fractional and private:
                        ratio = max(ratio, F(max(fractional), scale*private))
                    elif fractional:
                        ratio = max(ratio, F(2))
            branches = defaultdict(list)
            for k, packets in enumerate(new):
                target = n*width//2 if k in (0, 2**j) else n*width
                if sum(packets.values()) != target:
                    raise ArithmeticError("wrong cell mass")
                for key, val in packets.items():
                    branches[key].append((k, val))
            if set(branches) != set(range(n)):
                raise ArithmeticError("missing or foreign packet")
            for key, parts in branches.items():
                if sum(v for k, v in parts) != scale:
                    raise ArithmeticError("nonunit packet")
                if key in old_shared:
                    if len(parts) != 1 or parts[0][0] % 2 != 1:
                        raise ArithmeticError("failed reunion at old boundary")
                    reunions[j-1] += 1
                elif len(parts) > 1:
                    if len(parts) != 2 or parts[0][0]+1 != parts[1][0]:
                        raise ArithmeticError("split at non-neighboring bins")
                    shares[j-1] += 1
            cells = new
        # Match centers within each color to a regular grid of that color.
        positions = sorted(v[0][0]+v[-1][0] for v in branches.values())
        dist = max(abs(2*n*x-(2*i+1)*scale) for i, x in enumerate(positions))
        error = max(error, F(dist, 2*n*scale))
    return dict(counts=counts, depth=depth, new_shares=shares, reunions=reunions,
                intact_packets=sum(counts), max_displacement=str(error),
                max_share_over_private=str(ratio))


def slice_law(n, k):
    """Condition on the number of positives on the first k coordinates.

    Column sums and conditional residual Grams use exact integers at n<=16.
    Every other k-set is a column permutation.
    """
    import numpy as np
    if not 3 <= n <= 16 or not 1 <= k <= n//2:
        raise ValueError("restricted to small full enumerations")
    rows = defaultdict(list)
    p = (n+1)//2
    for positive in combinations(range(n), p):
        rows[sum(i < k for i in positive)].append(
            [1 if i in positive else -1 for i in range(n)])
    result = {}
    for x, data in rows.items():
        matrix = np.array(data, dtype=np.int64)
        count = len(data)
        tilt = F(2*(x*n-k*p), n-k)
        totals = matrix.sum(axis=0)
        global_sum = 2*p-n
        for i in range(n):
            expected = F(global_sum, n)+tilt*((F(1, k) if i < k else 0)-F(1, n))
            if F(int(totals[i]), count) != expected:
                raise ArithmeticError("mean of column")
        # Z contains residuals multiplied by the row count. Squared sums
        # fit signed int64 for count <= binom(16,8).
        z = count*matrix-totals
        gram = z.T @ z
        if np.any(gram[:k, k:]):
            raise ArithmeticError("dependence across groups")
        op = F(0)
        for block in (gram[:k, :k], gram[k:, k:]):
            b = len(block)
            # Recover the nonconstant eigenvalue, then verify the entire form.
            diag = int(block[0, 0])
            if b == 1:
                if diag:
                    raise ArithmeticError("random singleton")
                continue
            if not np.array_equal((b-1)*block, diag*(b*np.eye(b, dtype=np.int64)-1)):
                raise ArithmeticError("nonisotropic residuals")
            op = max(op, F(b*diag, (b-1)*count**3))
        result[x] = dict(count=count, tilt=tilt, operator_norm=op)
    return result


def checks():
    totals = Counter()
    for n in range(5, 13):
        for w in product((-1, 0, 1), repeat=n):
            totals["signed_vectors"] += 1
            s = sum(w)
            if s <= 4:
                continue
            i, j = split_weight(w)
            # Certify the two components independently and check the interval
            # really is a proper midpoint subtree.
            inside = sum(w[i:j])
            outside = sum(w[:i])+sum(w[j:])
            if 3*min(inside, outside) < s or inside+outside != s:
                raise ArithmeticError("unbalanced edge")
            a, b = 0, n
            while (a, b) != (i, j):
                middle = (a+b)//2
                if j <= middle:
                    b = middle
                elif i >= middle:
                    a = middle
                else:
                    raise ArithmeticError("edge not in tree")
            totals["balanced_cuts"] += 1
            totals["mixed_signs"] += int(-1 in w)
    full = shifted((65535, 65537), 4)
    if F(full["max_share_over_private"]) > F(1, 1024):
        raise ArithmeticError("not enough private mass")
    for N in range(3, 17):
        for k in range(1, N//2+1):
            rows = slice_law(N, k)
            totals["size_pairs"] += 1
            totals["conditional_matrices"] += len(rows)
            for record in rows.values():
                totals["sign_rows"] += record["count"]
                totals["op_norm_max"] = max(totals["op_norm_max"], record["operator_norm"])
    if totals["op_norm_max"] > 2:
        raise ArithmeticError("conditional residual bound")
    totals["op_norm_max"] = str(totals["op_norm_max"])
    return dict(synthetic_only=True, totals=totals, exact_packets=full,
                limits=["monochrome packets and exact quotas, not arbitrary cuts",
                        "the full conditional slice is not a finite random library"])


if __name__ == "__main__":
    print(json.dumps(checks(), indent=2, allow_nan=False))
