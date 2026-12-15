"""Exhaustive design checks and fictitious evidence. No new contexts are drawn."""
from fractions import Fraction
from itertools import product
from random import Random
import json
from planning import Design
from reference_range import paired_range


def finite(design):
    N, n = sum(design.N), sum(design.n)
    intervals = [design.interval(x, x) for x in range(n+1)]
    upper = [design.upper(x) for x in range(n+1)]
    for x in range(n):
        if upper[x] > upper[x+1] or any(intervals[x][j]>intervals[x+1][j] for j in range(2)):
            raise ArithmeticError("non-monotone inversion")
    risk1, risk2, cases = 0, 0, 0
    for a, b in product(*(range(k+1) for k in design.N)):
        mass = design.mass(a, b)
        if sum(mass) != design.total:
            raise ArithmeticError("missing count probability")
        K = a+b
        risk1 = max(risk1, sum(p for p, u in zip(mass, upper) if u < K))
        risk2 = max(risk2, sum(p for p, (l, u) in zip(mass, intervals) if K < l or K > u))
        cases += 1
    if 20*max(risk1, risk2) > design.total:
        raise ArithmeticError("coverage below .95")
    return dict(allocations=cases, largest_one_sided_risk=risk1/design.total,
                largest_two_sided_risk=risk2/design.total, population=N,
                columns=["observed", "lower_95", "upper_95", "upper_one_sided_95"],
                table=[[x, *intervals[x], upper[x]] for x in range(n+1)])


def ranges():
    rng = Random(5162026)
    def value():
        return None if rng.random() < .37 else (Fraction(rng.choice(range(4)),3),
                                               Fraction(rng.choice(range(5)),4))
    total = 0
    for _ in range(1000):
        cases = [(Fraction(rng.randint(1, 5), rng.randint(1, 4)),
                  [[value(), value()] for _ in range(rng.randint(1, 3))])
                 for _ in range(rng.randint(1, 6))]
        answers, empty = [], False
        for choice in product(*(states for w, states in cases)):
            num, den = 0, 0
            for state, (w, _) in zip(choice, cases):
                for row in state:
                    if row is not None:
                        num += w*(row[0]-row[1])
                        den += w
            if den:
                answers.append(num/den)
            else:
                empty = True
            total += 1
        check = paired_range(cases)
        if (check["min"], check["max"], check["empty_possible"]) != (
                min(answers, default=None), max(answers, default=None), empty):
            raise ArithmeticError("reference family failed")
    return dict(seed=5162026, families=1000, joint_assignments=total)


def illustrative():
    # This fixed test uses the already published advisory table, not any new judgment.
    rows = [(1, [[(1,1)], [None]]), (1, [[(1,1)], [(Fraction(1,2),1)]]),
            (1, [[(1,Fraction(1,2))], [(1,1)]])]
    return {n: {k: float(x) if isinstance(x, Fraction) else x
                for k, x in paired_range(r).items()}
            for n, r in [("13X_and_16Y", rows[1:]), ("with_optional_03X", rows)]}


if __name__ == "__main__":
    print(json.dumps(dict(development_only=True, hypothetical_no_human_or_system_run=True,
                          coverage={str(sum(n)): finite(Design((103, 158), n))
                                    for n in [(24, 32), (14, 18)]},
                          joint_references=ranges(), post_hoc_Q20=illustrative()),
                     indent=2, sort_keys=True))
