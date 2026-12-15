"""Design calculations for already adjudicated strata. No reader authentication or issuance."""
from planning import Design


def summarize(frame, strata):
    """Use an unresolved row twice, once pessimistically and once optimistically."""
    design = Design(frame, tuple(map(len, strata)))
    if any(len(row) != 2 or any(x not in {"Q", "N", "U"} for x in row)
           for stratum in strata for row in stratum):
        raise ValueError("two complete dispositions required per sampled question")
    out = {}
    for unit in ("pair", "context"):
        sample, expansion = [], []
        for allowed in ({"Q"}, {"Q", "U"}):
            counts = []
            for stratum in strata:
                tokens = [sum(y in allowed for y in row) for row in stratum]
                counts.append(sum(bool(n) for n in tokens) if unit == "pair" else sum(tokens))
            sample.append(sum(counts))
            expansion.append(float(sum(w*c for w, c in zip(design.weights, counts))))
        out[unit+"_sample_range"] = sample
        out[unit+"_expansion_range"] = expansion
    out["pair_frame_95"] = list(design.interval(*out["pair_sample_range"]))
    return out


def paired(frame, strata, *, replicates=10000, seed=5162026):
    """Descriptive fixed-eligibility measurement contrast. None = ex ante excluded.
    Each stratum is a sequence of pairs, each pair two scores (A,B) per retained side.
    A missing output on a retained context must already have been coded as a score of zero.
    """
    import numpy as np
    d = Design(frame, tuple(map(len, strata)))
    if min(d.n) < 2 or replicates < 1:
        raise ValueError("resampling requires at least two pairs per stratum")
    groups = []
    for stratum in strata:
        rows = []
        for pair in stratum:
            if len(pair) != 2:
                raise ValueError("both sides must be accounted for")
            both = [a for a in pair if a is not None]
            if any(len(a) != 2 or not all(0 <= s <= 1 for s in a) for a in both):
                raise ValueError("two bounded scores per included context")
            rows.append((sum(a-b for a, b in both), len(both)))
        groups.append(np.array(rows, dtype=float))
    gap, total = sum(N*G.mean(axis=0) for G, N in zip(groups, d.N))
    if not total:
        return dict(difference=None, linearized_se=None, diagnostic_95=None, raw_empty_fraction=1.)
    ratio = gap/total
    variance = 0.
    replicates_table = np.zeros((replicates, 2))
    raw_counts = np.zeros(replicates)
    rng = np.random.default_rng(seed)
    for G, N, n in zip(groups, d.N, d.n):
        residual = G[:, 0]-ratio*G[:, 1]
        variance += N**2*(1-n/N)*np.var(residual, ddof=1)/n
        # n-1 draws with replacement, then multiply the centered change by sqrt(1-f).
        draws = G[rng.integers(0, n, size=(replicates, n-1))].mean(axis=1)
        raw_counts += draws[:, 1]
        base = G.mean(axis=0)
        replicates_table += N*(base + np.sqrt(1-n/N)*(draws-base))
    ratios = replicates_table[:, 0]/replicates_table[:, 1]
    return dict(difference=float(ratio), linearized_se=float(np.sqrt(variance)/total),
                diagnostic_95=np.quantile(ratios, [.025, .975]).tolist(),
                raw_empty_fraction=float(np.mean(raw_counts == 0)))
