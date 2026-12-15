"""Path summaries for a single prequalified context. No estimator of effectiveness."""
from fractions import Fraction as F


def summarize(rows):
    """Integrate the returned atom partition in inverse-weight units.

    A return means success, failure and success in that order. With unknown
    labels this gives conservative bounds. A tied point can have zero length.
    """
    if not rows:
        raise ValueError("a completed screen is required")
    lo, hi = rows[0]["band"].lo, rows[-1]["band"].hi
    first, last = [len(rows)]*2, [-1]*2
    for i, item in enumerate(rows):
        for k, active in enumerate(item["all_good"]):
            if active:
                first[k] = min(first[k], i)
                last[k] = i
    result = {}
    for flag in ("all_good", "all_bad", "some_bad"):
        if any(x[flag] is None for x in rows):
            result[flag] = None
            continue
        span = tuple(sum((x["band"].hi-x["band"].lo for x in rows if x[flag][i]), F())
                     for i in range(2))
        result[flag] = dict(width=span, fraction=(tuple(v/(hi-lo) for v in span)
                                                 if hi > lo else None))
        if flag != "all_good":
            result[flag]["return_bounds"] = tuple(
                any(first[k] < i < last[k] and item[flag][k] for i, item in enumerate(rows))
                for k in range(2))
    return result
