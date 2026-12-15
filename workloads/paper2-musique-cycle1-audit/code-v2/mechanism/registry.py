"""Stage 2. Freeze an observed whole-bundle registry before collecting any new readouts."""
from copy import deepcopy
from hashlib import sha256
from pathlib import Path
import sys

SOURCE = Path(__file__).resolve().parents[1]
PRIOR = SOURCE / "agent-review"
sys.path[:0] = list(map(str, [PRIOR, PRIOR/"verification", SOURCE/"evidence-union",
                              SOURCE/"design", SOURCE]))

from grading import references, bindings, binding_score, readout_key
from reader import compact


def extend(case, base, extras):
    """V is necessary but cannot identify another occurrence, authorize splicing or waive scope."""
    book = deepcopy(base)
    references(case, book)
    log = []
    for n, vote, bundle in extras:
        if vote != "V":
            log.append(vote)
            continue
        if type(n) is not int or not 1 <= n <= len(book["groups"]):
            raise ValueError("unknown step")
        step = book["groups"][n-1]
        if not any(b["pins"]["value"] == bundle["pins"]["value"]
                   for b in base["groups"][n-1]["accepted"]):
            log.append("other_occurrence")
            continue
        trial = deepcopy(book)
        trial["groups"][n-1]["accepted"].append(deepcopy(bundle))
        try:
            references(case, trial)
        except ValueError:
            log.append("invalid")
            continue
        key = lambda b:bindings.key(case,b["pins"],bool(step["incompatible"]))
        if key(bundle) in {key(b) for b in step["accepted"]}:
            log.append("already")
        else:
            book = trial
            log.append("added")
    return book, log

def material(book, ids):
    """Availability of a registered display at each step, not proof of success."""
    return all(any(all(loc[0] in ids for loc in b["refs"]) for b in step["accepted"])
               for step in book["groups"])


def evaluate(case, book, draft, r, votes):
    h = len(case["steps"])
    if len(votes) != h or set(votes)-set("VLXFU-"):
        raise ValueError("one semantic vote per step")
    limits = dict(inspections=20, passages=r, slots=2*h)
    ref = references(case, book)[0]
    grade = binding_score(case, ref, draft, **limits)
    try:
        key = sha256(compact(readout_key(case, draft, **limits)).encode()).hexdigest()
    except ValueError:
        key = None
    checked = []
    for vote, flags in zip(votes, grade["groups"], strict=True):
        if (vote in "-LXF" or set(flags) & {"invalid","invalid_query"} or
                not set(flags)-{"abstain"}):
            checked.append(False)
        else:
            checked.append(None if vote=="U" else True)
    verdict = False if False in checked else None if None in checked else True
    return dict(exact=grade["fidelity"]==1, fraction=grade["fidelity"], key=key,
                semantic=verdict, votes=votes, checked=checked, marks=grade["groups"])
