"""Independent recount from original literal spans, without the scorer's role operations."""
from collections import Counter
from itertools import chain
from unicodedata import normalize
import json
import os
from pathlib import Path


def literal(pool, span):
    p, field, start, end, text = span
    source = pool[p][field]
    if not 0<=start<end<=len(source) or source[start:end]!=text:
        raise ValueError("recorded quote cannot be recovered")
    return text


def mask(pool, spans):
    bits = Counter()
    for span in spans:
        p, f, start, _, _ = span
        for j, ch in enumerate(literal(pool, span), start):
            if not ch.isspace():
                bits[p,f] |= (1<<j)
    return bits


def role_spans(bundle):
    p = bundle["pins"]
    return list(chain(p["subject"], p["relation"], p["scope"], [p["value"]]))


def recount(pool, claim, witnesses):
    def unpack(item):
        p = item["pins"]
        surface = " ".join(normalize("NFC", literal(pool,p["value"])).casefold().split())
        roles = tuple(mask(pool, p[k]) for k in ("relation","scope","subject"))
        return surface, p["value"], mask(pool,item["refs"]), roles
    text, location, display, roles = unpack(claim)
    scores = {"U"}
    for witness in witnesses:
        other, where, quote, spec = unpack(witness)
        if text == other:
            scores.add("O")
            if where == location and all(display[k] & b == b for k,b in quote.items()):
                scores.add("W")
                if roles == spec:
                    scores.add("R")
    return next(k for k in "RWOU" if k in scores)


def audit(root):
    from pairing import tasks_from_archive
    from intake import sources, read, require
    refs = [read(root/"private"/f"register-{x}.json") for x in ("alpha","beta")]
    grades = read(root/"private/grades.json")
    tasks, raw, _ = tasks_from_archive()
    cases, _, layers = sources()
    counts = Counter()
    for book in refs:
        for k, row in book.items():
            for step in row["steps"]:
                for span in step["other_refs"]:
                    literal(cases[k]["pool"],span)
                    counts["source_other"] += 1
                for item in step["accepted"]+step["incompatible"]:
                    for span in role_spans(item):
                        literal(cases[k]["pool"],span)
                        counts["source_roles"] += 1
                    for span in item["refs"]:
                        literal(cases[k]["pool"],span)
                        counts["source_quotes"] += 1
    for t,(k, ids) in tasks.items():
        pool = cases[k]["pool"]
        main = layers[k] in ("Q","C")
        stratum = "main" if main else "fiction" if layers[k]=="F" else "earlier"
        counts[stratum+"_passages_shown"] += len(ids)
        for i,step in enumerate(raw[t]["steps"]):
            observed = grades[t]["steps"][i]
            counts[stratum+"_steps"] += 1
            if not step["accepted"]:
                require(observed["status"]=="missing","omitted row retained")
                continue
            item, = step["accepted"]
            for span in role_spans(item):
                literal(pool,span)
                require(span[0] in ids, "unseen passage")
                counts[stratum+"_roles"] += 1
            for span in item["refs"]:
                literal(pool,span)
                require(span[0] in ids, "unseen quote")
                counts[stratum+"_quotes"] += 1
            if observed["status"]!="valid":
                counts[stratum+"_structurally_blocked"] += 1
                continue
            levels = "".join(recount(pool,item,r[k]["steps"][i]["accepted"]) for r in refs)
            require(levels==observed["levels"],"unreproducible routing")
            counts[stratum+"_comparisons"] += len(levels)
            if main:
                for r in refs:
                    matches = [w for w in r[k]["steps"][i]["accepted"]
                               if w["pins"]["value"] == item["pins"]["value"]]
                    if matches:
                        counts["main_exact_value_occurrence_pairs"] += 1
    return dict(counts)


if __name__=="__main__":
    print(json.dumps(audit(Path(os.environ["P516_FACT"])),indent=2,sort_keys=True))
