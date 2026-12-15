"""Compare two offline measurements on identical drafts and independent references."""
from pathlib import Path
import sys
import bindings

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import measurement


def _claim(case, entry, scoped):
    pins, refs = entry["pins"], entry["refs"]
    if refs is None:
        raise ValueError("required excerpt missing")
    bindings.key(case, pins, scoped, refs)
    return dict(value=pins["value"][-1], refs=refs)


def compare_rules(case, annotated, draft, *, inspections, passages, slots):
    """Only valid, faithfully projectable records support the paired diagnostic.
    Invalid drafts remain penalized in the original score, with the comparison unavailable.
    """
    pin_ref = dict(id=annotated["id"], groups=[])
    old_ref = dict(id=annotated["id"], complete=True, groups=[])
    for g in annotated["groups"]:
        a, b = dict(step=g["step"]), dict(step=g["step"])
        for kind in ("accepted", "incompatible"):
            a[kind] = [x["pins"] for x in g[kind]]
            b[kind] = [_claim(case, x, bool(g["incompatible"])) for x in g[kind]]
        pin_ref["groups"].append(a)
        old_ref["groups"].append(b)
    pin = bindings.score(case, pin_ref, draft, inspections=inspections, passages=passages, slots=slots)
    if pin["invalid_query"] or any("invalid" in group for group in pin["groups"]):
        return dict(pin_rule=pin, excerpt_rule=None, paired_acceptance=None,
                    reason="invalid envelope or assertion, do not impute an old format")
    old = dict(draft, claims=[])
    for claim in draft["claims"]:
        if "abstain" in claim:
            old["claims"].append(dict(claim))
        else:
            old["claims"].append(dict(step=claim["step"], **_claim(case, claim, False)))
    base = measurement.score(case, old_ref, old, cap=inspections, budget=passages, slots=slots)
    statuses = {(True, True): "both", (False, True): "pins_only",
                (True, False): "excerpt_only", (False, False): "neither"}

    def accepted(row):
        return set(row)-{"abstain"} == {"accepted"}

    paired = [statuses[accepted(a), accepted(b)]
              for a, b in zip(base["groups"], pin["groups"], strict=True)]
    return dict(pin_rule=pin, excerpt_rule=base, paired_acceptance=paired)
