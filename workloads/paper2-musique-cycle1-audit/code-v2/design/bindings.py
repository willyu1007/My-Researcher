"""Candidate offline agreement instrument. No file, model or service access."""
ROLES = ("subject", "relation", "scope")


def check_span(case, loc):
    if not isinstance(loc, list) or len(loc) != 5:
        raise ValueError("malformed span")
    source, field, i, j, literal = loc
    if (not isinstance(source, str) or source not in case["pool"] or
            field not in ("title", "body") or type(i) is not int or type(j) is not int or
            not isinstance(literal, str) or not literal.strip()):
        raise ValueError("invalid coordinates")
    text = case["pool"][source][field]
    if not 0 <= i < j <= len(text) or text[i:j] != literal:
        raise ValueError("literal mismatch")


def key(case, pins, scoped, excerpts=None):
    if (not isinstance(pins, dict) or set(pins) != {*ROLES, "value"} or
            any(not isinstance(pins[r], list) or (not pins[r] and (r != "scope" or scoped))
                for r in ROLES)):
        raise ValueError("missing binding role")
    atoms = [p for r in ROLES for p in pins[r]] + [pins["value"]]
    for loc in atoms:
        check_span(case, loc)
    if not any(p[1] == "body" for p in pins["relation"]):
        raise ValueError("a title alone cannot establish a predicate")
    if excerpts is not None:
        if not isinstance(excerpts, list) or not excerpts:
            raise ValueError("empty evidence")
        for loc in excerpts:
            check_span(case, loc)
        for p, field, i, j, _ in atoms:
            if not any(p == a and field == b and lo <= i < j <= hi
                       for a, b, lo, hi, _ in excerpts):
                raise ValueError("pin outside evidence")
    return tuple(tuple(sorted(tuple(loc) for loc in pins[k])) for k in ROLES) + (tuple(pins["value"]),)


def envelope(case, output, limits):
    if (not isinstance(output, dict) or set(output) != {"id", "inspected", "selected", "claims"}
            or output["id"] != case["id"]):
        return False
    parts = [output[k] for k in ("inspected", "selected", "claims")]
    if any(not isinstance(part, list) or len(part) > b for part, b in zip(parts, limits)):
        return False
    seen, selected, claims = parts
    if (any(not isinstance(x, str) for x in seen + selected)
            or not set(selected) <= set(seen) <= set(case["pool"])):
        return False
    for claim in claims:
        if (not isinstance(claim, dict) or type(claim.get("step")) is not int
                or not 1 <= claim["step"] <= len(case["steps"])):
            return False
        refs = claim.get("refs")
        locs = list(refs) if isinstance(refs, list) else []
        pins = claim.get("pins")
        if isinstance(pins, dict):
            locs.append(pins.get("value"))
            for role in ROLES:
                if isinstance(pins.get(role), list):
                    locs.extend(pins[role])
        if any(isinstance(p, list) and p and isinstance(p[0], str) and p[0] not in selected
               for p in locs):
            return False
    return True


def compile_reference(case, ref):
    if (not isinstance(ref, dict) or set(ref) != {"id", "groups"} or ref["id"] != case["id"]
            or not isinstance(ref["groups"], list) or not ref["groups"]
            or len(ref["groups"]) != len(case["steps"])):
        raise ValueError("reference identity or denominator mismatch")
    signatures = []
    for step, group in enumerate(ref["groups"], 1):
        if (not isinstance(group, dict) or set(group) != {"step", "accepted", "incompatible"}
                or type(group["step"]) is not int or group["step"] != step
                or not isinstance(group["accepted"], list) or not group["accepted"]
                or not isinstance(group["incompatible"], list)):
            raise ValueError("reference must contain every supported group in order")
        matches = {}
        for kind in ("accepted", "incompatible"):
            for pins in group[kind]:
                signature = key(case, pins, bool(group["incompatible"]))
                if matches.setdefault(signature, kind) != kind:
                    raise ValueError("overlapping reference classes")
        signatures.append(matches)
    return signatures


def score(case, ref, output, *, inspections, passages, slots):
    """Score a prequalified row or separately labeled complete control."""
    signatures = compile_reference(case, ref)
    groups = ref["groups"]
    limits = (inspections, passages, slots)
    if any(type(n) is not int or n < 0 for n in limits):
        raise ValueError("invalid budget")
    if not envelope(case, output, limits):
        return dict(invalid_query=True, denominator=len(groups), missing=len(groups), incompatible=0,
                    groups=[["invalid_query"] for _ in groups], fidelity=0)
    statuses = [set() for _ in groups]
    for claim in output["claims"]:
        i = claim["step"] - 1
        if set(claim) == {"step", "abstain"} and claim["abstain"] is True:
            statuses[i].add("abstain")
            continue
        scoped = bool(groups[i]["incompatible"])
        try:
            if set(claim) != {"step", "refs", "pins"} or claim["refs"] is None:
                raise ValueError("malformed claim")
            signature = key(case, claim["pins"], scoped, claim["refs"])
        except ValueError:
            statuses[i].add("invalid")
            continue
        statuses[i].add(signatures[i].get(signature, "unmatched"))
    return dict(invalid_query=False, denominator=len(groups), groups=[sorted(s) for s in statuses],
                missing=sum("accepted" not in s for s in statuses),
                incompatible=sum("incompatible" in s for s in statuses),
                fidelity=sum(s - {"abstain"} == {"accepted"} for s in statuses)/len(groups))


def batch(frozen, outputs, **limits):
    """A single frozen complete stratum, preserving original order. No re-eligibility."""
    ids = {case["id"] for case, ref in frozen}
    if len(frozen) != len(ids):
        raise ValueError("duplicate case in frozen stratum")
    by_id = {}
    for output in outputs:
        if (not isinstance(output, dict) or not isinstance(output.get("id"), str)
                or output["id"] not in ids):
            raise ValueError("cannot route output to a frozen row")
        k = output["id"]
        by_id[k] = None if k in by_id else output
    return [dict(id=c["id"], **score(c, ref, by_id.get(c["id"]), **limits)) for c, ref in frozen]
