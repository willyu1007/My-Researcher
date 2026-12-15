"""Invented two-step case linking an affine trace to both existing local graders."""
from fractions import Fraction as F
from hashlib import sha256
from itertools import combinations
from pathlib import Path
import json
import sys
from trace_bounds import screen_cost, trace_bounded, trace
from structure import summarize
from verify_trace import validate

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"design"))
from bridge import compare_rules


BODIES = [
    "Lio uses Neri.",
    "Neri set the 2002 rate at 4%. The report was archived.",
    "Neri set the 2003 rate at 7%.",
    "Neri recorded the 2002 rate as 4%.",
    "The footpath opens in spring.",
    "The archive has two windows."]
CASE = dict(id="invented", steps=["Which registry does Lio use?",
            "What rate did that registry set for 2002?"],
            pool={str(i): dict(title="Note "+str(i), body=raw)
                  for i, raw in enumerate(BODIES)})
DOMAIN = (1, 3)
ERROR, MARGIN = F(1, 8), F(1, 2)
LIMIT = 1000


def pos(i, text):
    start = BODIES[i].index(text)
    return [str(i), "body", start, start+len(text), text]


def claim(i, subject, relation, year, value, excerpt):
    return dict(pins=dict(subject=[pos(i, subject)], relation=[pos(i, relation)],
                          scope=[pos(i, year)] if year else [], value=pos(i, value)),
                refs=[pos(i, excerpt)])


def reference():
    # The full excerpt on source 1 includes an extraneous sentence.
    return dict(id=CASE["id"], groups=[
        dict(step=1, accepted=[claim(0, "Lio", "uses", "", "Neri", BODIES[0])],
             incompatible=[]),
        dict(step=2, accepted=[
            claim(1, "Neri", "rate", "2002", "4%", BODIES[1]),
            claim(3, "Neri", "rate", "2002", "4%", BODIES[3])],
            incompatible=[claim(2, "Neri", "rate", "2003", "7%", BODIES[2])])])


def make_draft(ids, style):
    # Prewritten deterministic readings. There is no reference input.
    drafts = []
    if 0 in ids:
        drafts.append(dict(step=1, **claim(0, "Lio", "uses", "", "Neri", "Lio uses Neri.")))
    for i in (1, 2, 3):
        if i in ids and sum(x["step"] == 2 for x in drafts) < 2:
            y, v = ("2003", "7%") if i == 2 else ("2002", "4%")
            excerpt = "Neri set the 2002 rate at 4%." if i == 1 and style == "short" else BODIES[i]
            drafts.append(dict(step=2, **claim(i, "Neri", "rate", y, v, excerpt)))
    return dict(id=CASE["id"], inspected=list(CASE["pool"]),
                selected=list(map(str, ids)), claims=drafts)


def table(r):
    if r not in (2, 4):
        raise ValueError("two illustrative budgets only")
    out = {}
    for s in combinations(range(len(BODIES)), r):
        rates = set(s) & {1, 2, 3}
        a = sum(2*j for j in rates)
        c = (20*int(0 in s)-sum(j*j for j in rates)-30*max(0, len(rates)-1)
             -2*int(4 in s)-3*int(5 in s))
        out[s] = (a, c)
    return out


def digest(x):
    return sha256(json.dumps(x, ensure_ascii=False, separators=(",", ":"), sort_keys=True,
                             allow_nan=False, default=str).encode()).hexdigest()


def replay(r):
    frozen_ref = reference()
    scores = table(r)
    inputs = dict(case=CASE, budget=r, domain=DOMAIN, eta=ERROR, margin=MARGIN, f=1,
                  order="lexicographic", score_rows=list(scores.items()))
    ref_hash, score_hash = digest(frozen_ref), digest(inputs)
    planned = screen_cost(scores, DOMAIN, ERROR, MARGIN, max_pairs=LIMIT)
    selected = list(planned["bands"])
    request_hash = digest([score_hash, list(planned["bands"].items())])
    readings, results, oracle = [], {}, {}
    for style in ("short", "long"):
        labels = {"pins": {}, "excerpt": {}}
        results[style] = {}
        for s in scores:
            comparison = compare_rules(CASE, frozen_ref, make_draft(s, style),
                                       inspections=6, passages=r, slots=4)
            f = {key: comparison[rule]["fidelity"]
                 for key, rule in (("pins", "pin_rule"), ("excerpt", "excerpt_rule"))}
            for key, value in f.items():
                labels[key][s] = value == 1
            if s in selected:
                readings.append(dict(style=style, ids=s, fidelity=f))
        for key, all_labels in labels.items():
            full = trace(scores, all_labels, DOMAIN, ERROR, MARGIN)
            asked = {s: all_labels[s] for s in selected}
            reduced = trace_bounded(scores, asked, DOMAIN, ERROR, MARGIN, max_pairs=LIMIT,
                                    with_adverse=True)
            if reduced["rows"] != full:
                raise ArithmeticError("full and reduced disagree")
            oracle[style+"_"+key] = validate(scores, all_labels, DOMAIN, ERROR, MARGIN)
            results[style][key] = summarize(full)
    if ref_hash != digest(frozen_ref) or score_hash != digest(inputs):
        raise ArithmeticError("mutated input")
    return dict(inputs=inputs, reference_digest=ref_hash, score_digest=score_hash,
                request_digest=request_hash, requested=selected, readings=readings,
                results=results, full_corner_checks=oracle, checked_complete_list=True)


if __name__ == "__main__":
    print(json.dumps(dict(synthetic_only=True, cases=[replay(2), replay(4)]), default=str,
                     ensure_ascii=False, indent=2, allow_nan=False))
