"""Exact finite screening scenarios. Inputs are counts, never answers or arm outputs."""
from fractions import Fraction
from math import ceil, comb, floor, sqrt
from statistics import NormalDist
import json

Z = NormalDist().inv_cdf(1 - .05 / 16)


def precision(variance):
    return ceil(Z**2 * variance / .05**2)


def capacity(read, review, reserve=96, cap=240, previous=24):
    return max(0, floor((cap - reserve) * 60 / (4 * read + 2 * review)) - previous)


def profile(size, draw, positives):
    return [comb(positives, i) * comb(size-positives, draw-i) for i in range(draw+1)]


class Design:
    """Two independently sampled strata. Exact probabilities in integer counts."""
    def __init__(self, frame, draw):
        if (len(frame) != 2 or len(draw) != 2 or
                any(type(x) is not int for x in (*frame, *draw)) or
                not all(0 < n <= N for N, n in zip(frame, draw))):
            raise ValueError("two positive sizes and admissible sample sizes required")
        self.N, self.n = tuple(frame), tuple(draw)
        self.total = comb(frame[0], draw[0]) * comb(frame[1], draw[1])
        self.profiles = [[profile(N, n, a) for a in range(N+1)]
                         for N, n in zip(frame, draw)]
        self.weights = tuple(Fraction(N, n) for N, n in zip(frame, draw))

    def mass(self, a, b):
        if not (0 <= a <= self.N[0] and 0 <= b <= self.N[1]):
            raise ValueError("impossible population counts")
        x = [0] * (sum(self.n) + 1)
        for i, p in enumerate(self.profiles[0][a]):
            if p:
                for j, q in enumerate(self.profiles[1][b]):
                    x[i+j] += p*q
        return x

    def estimate(self, counts):
        if len(counts) != 2 or any(type(c) is not int or not (0 <= c <= n)
                                   for c, n in zip(counts, self.n)):
            raise ValueError("invalid sample counts")
        return sum(c*w for c, w in zip(counts, self.weights))

    def worst_lower(self, K, observed):
        """Supremum over all latent allocations with K population positives."""
        return max(sum(self.mass(a, K-a)[:observed+1])
                   for a in range(max(0, K-self.N[1]), min(K, self.N[0])+1))

    def upper(self, observed, alpha=Fraction(1, 20)):
        if type(observed) is not int or not 0 <= observed <= sum(self.n) or not 0 < alpha < 1:
            raise ValueError("invalid observation or level")
        # Increasing K adds successes. The worst lower tail cannot increase.
        lo, hi = 0, sum(self.N)+1
        while lo+1 < hi:
            K = (lo+hi)//2
            if self.worst_lower(K, observed) > alpha * self.total:
                lo = K
            else:
                hi = K
        return lo

    def interval(self, least, most, alpha=Fraction(1, 20)):
        if least > most:
            raise ValueError("inverted uncertainty envelope")
        return (sum(self.N) - self.upper(sum(self.n)-least, alpha/2),
                self.upper(most, alpha/2))

    def scenario(self, a, b):
        mass = self.mass(a, b)
        assert sum(mass) == self.total
        return dict(frame_positives=[a, b], mean=sum(i*p for i, p in enumerate(mass))/self.total,
                    p_none=mass[0]/self.total, p_below_five=sum(mass[:5])/self.total,
                    p_ten_or_more=sum(mass[10:])/self.total)

    def summary(self):
        worst = self.upper(0)
        return dict(sizes=self.N, draw=self.n, weights=[str(w) for w in self.weights],
                    inclusion=[str(1/w) for w in self.weights],
                    zero_one_sided_95=worst,
                    tail_at_upper=float(self.worst_lower(worst, 0)/self.total),
                    tail_at_first_rejection=float(self.worst_lower(worst+1, 0)/self.total)
                       if worst < sum(self.N) else None,
                    examples=[dict(observed_range=(i, j), two_sided_95=self.interval(i, j))
                              for i, j in [(0, 0), (0, 2), (1, 1), (3, 3), (5, 5),
                                           (5, 7), (7, 7), (10, 10)]],
                    yields=[self.scenario(a, b) for a, b in
                            [(1, 2), (5, 8), (10, 16), (13, 20), (21, 32),
                             (13, 0), (0, 13), (20, 6), (6, 20)]])


def planning():
    from frame import metadata
    frame = metadata()
    sizes = tuple(frame["strata"][h] for h in ("cue", "other"))
    if sizes != (103, 158):
        raise ValueError("reconsider the allocation in the changed frame")
    scenarios = []
    for read, review in ((12, 8), (18, 10), (20, 12), (25, 12), (30, 15), (40, 20)):
        minutes = 4*read + 2*review
        scenarios.append(dict(reader=read, adjudicator=review, previous_hours=24*minutes/60,
                              max_new_pairs=capacity(read, review),
                              including_96h_reserve={str(n): 96+(24+n)*minutes/60
                                                      for n in (0, 32, 56, 261)}))
    return dict(status="development planning only, no human responses, no selector outcomes",
                family=dict(comparisons=4, budgets=2, z=Z, alpha=.05, half_width=.05,
                            sizes={str(v): precision(v) for v in [1, .5, .25, .1, .05]},
                            largest_variance_for_half_width={str(n): n*.05**2/Z**2
                                                            for n in (3, 7, 32, 56, 261, 1812)},
                            half_width_examples={str(n): [Z*sqrt(v/n) for v in (1, .5)]
                                                for n in (7, 32, 56, 261, 1812)}),
                labor=scenarios, primary=Design(sizes, (24, 32)).summary(),
                low_capacity=Design(sizes, (14, 18)).summary())


if __name__ == "__main__":
    print(json.dumps(planning(), indent=2, sort_keys=True))
