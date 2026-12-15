"""Coordinator-side structural observations. Human provenance cannot be inferred here."""
import json
from locked import digest, require, pack
from measurement import spans, adjudicable


def distinct(pairs):
    obj = dict(pairs)
    require(len(obj) == len(pairs), "duplicate key")
    return obj


def decode(data):
    return [json.loads(line, object_pairs_hook=distinct) for line in data.decode("utf-8").splitlines()]


def locations(case, row):
    """Count every declared reference including incomplete, alternative and contrast bundles."""
    for step in row["steps"]:
        bundle = []
        for block in [step, *step.get("alternatives", []), step.get("contrast", {})]:
            refs = block.get("refs", [])
            require(isinstance(refs, list), "invalid references")
            for ref in refs:
                try:
                    spans(case, [ref])
                    bundle.append(True)
                except (TypeError, ValueError):
                    bundle.append(False)
        yield bundle, step.get("s") == "S"


def audit(data, cases):
    result = dict(sha256=digest(data), expected=len(cases), lines=0, complete=False,
                  offsets=[0, 0], support=[0, 0], invalid_lines=[])
    try:
        rows = decode(data)
        result["lines"] = len(rows)
        keys = [row["id"] for row in rows]
        require(set(keys) <= cases.keys() and len(set(keys)) == len(keys), "outside or repeated")
    except (KeyError, AttributeError, TypeError, ValueError):
        return result | {"format_or_ids_invalid":True, "offsets":None, "support":None}
    for i, row in enumerate(rows, 1):
        case = cases[row["id"]]
        try:
            counts = list(locations(case, row))
        except (KeyError, AttributeError, TypeError, ValueError):
            return result | {"format_or_ids_invalid":True, "offsets":None, "support":None}
        for matched, supported in counts:
            result["offsets"][0] += sum(matched)
            result["offsets"][1] += len(matched)
            if supported:
                result["support"][1] += 1
                result["support"][0] += int(bool(matched) and all(matched))
        try:
            adjudicable(case, row)
        except (IndexError, KeyError, AttributeError, TypeError, ValueError):
            result["invalid_lines"].append(i)
    result["complete"] = bool(cases) and len(rows) == len(cases) and not result["invalid_lines"]
    return result


def fingerprint(data):
    """A duplicate caution, not authentication. Whole answer sheets only."""
    return digest(pack(sorted(decode(data), key=lambda r: r["id"])).encode())


def diagnostics(q, inputs):
    def check(value, threshold):
        return {"value":value, "threshold":threshold,
                "threshold_met":None if value is None else value >= threshold}

    out = {"human_provenance_verified":False, "Q_kappa":check(q.get("kappa"), .65),
           "Q_raw":check(q.get("raw"), .8), "scope":"structural observations only"}
    for name in ("support","offsets"):
        if not inputs or any(row[name] is None for row in inputs):
            out[name] = check(None, .98)
            continue
        good, total = map(sum, zip(*(row[name] for row in inputs)))
        full = all(row["complete"] for row in inputs)
        out[name] = check(good / total if full and total else None, .98)
        out[name].update(matched=good, declared=total)
    return out
