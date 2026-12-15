"""Sharp identification bounds over finite shared-reference states, not CIs."""
from fractions import Fraction


def edge(groups, sign, optional):
    options = [[(mass, sign*gap) for mass, gap in states] for states in groups]
    if optional:
        # A nonempty assignment is a weighted average of its nonempty states.
        ratios = [gap/mass for states in options for mass, gap in states if mass]
        return sign * min(ratios) if ratios else None
    x = Fraction(1)
    while True:
        chosen = [min(states, key=lambda v: (v[1]-x*v[0], -v[0])) for states in options]
        y = sum(g for _, g in chosen) / sum(m for m, _ in chosen)
        if y == x:
            return sign*y
        if y > x:
            raise ArithmeticError("nonmonotone fractional step")
        x = y


def paired_range(clusters):
    groups = []
    for weight, states in clusters:
        w = Fraction(weight)
        if w <= 0 or not states or not states[0] or any(len(st) != len(states[0]) for st in states):
            raise ValueError("positive weight and a fixed number of contexts per cluster required")
        options = []
        for state in states:
            scores = [tuple(map(Fraction, s)) for s in state if s is not None]
            if any(len(pair) != 2 or not all(0 <= v <= 1 for v in pair) for pair in scores):
                raise ValueError("two bounded scores required per retained context")
            options.append((w*len(scores), w*sum(a-b for a, b in scores)))
        groups.append(options)
    optional = all(any(m == 0 for m, _ in states) for states in groups)
    return dict(min=edge(groups, 1, optional), max=edge(groups, -1, optional),
                empty_possible=optional)
