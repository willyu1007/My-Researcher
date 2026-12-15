"""P516. Pure development tools. No file, service or label access by the scorer."""
def spans(case, refs):
    """Resolve a unique unchanged excerpt in one field. Offsets count Python Unicode code points."""
    if not isinstance(refs, list) or not refs:
        raise ValueError("no references")
    result = []
    for r in refs:
        if not isinstance(r, list) or len(r) not in (2,3) or any(not isinstance(t,str) or not t.strip() for t in r):
            raise ValueError("use [pid, quote] for body, [pid, title, quote] for a title")
        p, q, f = r[0], r[-1], "body" if len(r)==2 else r[1]
        if p not in case["pool"] or f not in ("body","title"):
            raise ValueError(f"unknown source {p}/{f}")
        src = case["pool"][p][f]
        i = src.find(q)
        if i < 0 or i != src.rfind(q):
            raise ValueError(f"quote absent or nonunique in {p}/{f} {q!r}")
        result.append([p, f, i, i+len(q), q])
    return result

import re
import unicodedata


def norm(t):
    return " ".join(unicodedata.normalize("NFC",t).casefold().split())


def check_fields(obj, required, optional=()):
    if not isinstance(obj,dict) or not set(required)<=set(obj)<=set(required)|set(optional):
        raise ValueError(f"expected {required} with optional {optional}")
    for key in set(required)-{"refs","steps","claims","slots","inspected","selected"}:
        if not isinstance(obj[key],str) or not obj[key].strip():
            raise ValueError(f"nonempty string required for {key}")


def witness(case, event):
    loc = spans(case,event["refs"])
    if not any(x[1]=="body" for x in loc):
        raise ValueError("title only")
    if "value" in event and not any(event["value"] in x[-1] for x in loc):
        raise ValueError(f"value {event['value']!r} must appear verbatim in quoted text")
    return {"value":event.get("value"), "refs":loc}


def adjudicable(case,record):
    """Mechanical validity and eligibility conditional on a reader's semantic calls."""
    check_fields(record,["id","steps"])
    if record["id"]!=case["id"] or not isinstance(record["steps"],list) or not record["steps"] or len(record["steps"])!=len(case["steps"]):
        raise ValueError("wrong ID or group count")
    groups, state = [], []
    for i,(q,a) in enumerate(zip(case["steps"],record["steps"]),1):
        check_fields(a,["s","why"],["value","refs","contrast","alternatives"])
        s=a["s"]
        if s not in {"S","M","A","I","D","U"}:
            raise ValueError("invalid step code")
        dep=[int(n) for n in re.findall(r"#(\d+)",q)]
        if any(not 0<j<i for j in dep):
            if s!="U":
                raise ValueError("ill-formed dependency, record U")
        elif (s=="D") != any(state[j-1]!="S" for j in dep):
            raise ValueError(f"check dependency at step {i}")
        state.append(s)
        g={"step":i,"s":s,"why":a["why"],"accepted":[],"incompatible":[],"other_refs":[]}
        if s=="S":
            check_fields(a,["s","why","value","refs"],["contrast","alternatives"])
            g["accepted"].append(witness(case,a))
            if not isinstance(a.get("alternatives",[]),list):
                raise ValueError("alternatives must be list")
            for b in a.get("alternatives",[]):
                check_fields(b,["value","refs"])
                g["accepted"].append(witness(case,b))
            if "contrast" in a:
                x=a["contrast"]
                check_fields(x,["cue","target","other","value","refs","why"])
                if (x["cue"] not in q and x["cue"] not in case["question"]) or norm(x["target"])==norm(x["other"]):
                    raise ValueError("condition unanchored or unchanged")
                if norm(x["value"]) in {norm(w["value"]) for w in g["accepted"]}:
                    raise ValueError("value collides with a valid value")
                g["incompatible"].append(x|witness(case,x))
        else:
            check_fields(a,["s","why"],["refs"])
            if "refs" in a or s=="I":
                if not a.get("refs"):
                    raise ValueError("I needs source evidence")
                g["other_refs"]=witness(case,a)["refs"]
        groups.append(g)
    tier=next((out for k,out in [("U","unresolved"),("A","ambiguous"),("I","inapplicable_only"),("M","missing")] if k in state),
              "qualified" if any(g["incompatible"] for g in groups) else "supported_only")
    return {"id":record["id"],"groups":groups,"tier":tier,"complete":all(s=="S" for s in state),"qualified":tier=="qualified"}


def contains_bundle(claim, witness):
    return norm(claim["value"]) == norm(witness["value"]) and all(
        any(p==a and f==b and l<=i<j<=r for a,b,l,r,_ in claim["refs"])
        for p,f,i,j,_ in witness["refs"])



def source_ok(case, selected, value, refs):
    if not isinstance(value,str) or not value.strip() or not isinstance(refs,list) or not refs:
        return False
    for loc in refs:
        if not isinstance(loc,list) or len(loc)!=5:
            return False
        p,f,l,r,q=loc
        if (p not in selected or f not in ("body","title") or type(l)!=int or type(r)!=int
                or not 0<=l<r<=len(case["pool"][p][f]) or case["pool"][p][f][l:r]!=q):
            return False
    return any(value in ref[-1] for ref in refs)


def score(case, label, output, *, cap=20, budget=4, slots=8):
    """Offline. No arm-dependent decision changes eligibility or the group denominator."""
    groups=label["groups"]
    if label["id"]!=case["id"] or len(groups)!=len(case["steps"]) or not label["complete"] or not all(g["accepted"] for g in groups):
        raise ValueError("not a fixed full evidence group denominator")
    hits=[set() for _ in groups]
    invalid_query=False
    try:
        check_fields(output,["id","inspected","selected","claims"])
        seen,sel,claims=(output[k] for k in ("inspected","selected","claims"))
        if (output["id"]!=case["id"] or not all(isinstance(a,list) for a in (seen,sel,claims))
                or not all(isinstance(p,str) for p in seen+sel) or not set(sel)<=set(seen)<=set(case["pool"])
                or len(seen)>cap or len(sel)>budget or len(claims)>slots):
            raise ValueError("access, selection, output or ID error")
        for claim in claims:
            if not isinstance(claim,dict) or type(claim.get("step"))!=int or not 1<=claim["step"]<=len(groups):
                raise ValueError("unaddressable group")
            k=claim["step"]-1
            g=groups[k]
            if set(claim)=={"step","abstain"} and claim["abstain"] is True:
                status="abstain"
            elif set(claim)!={"step","value","refs"} or not source_ok(case,sel,claim.get("value"),claim.get("refs")):
                if isinstance(claim.get("refs"),list) and any(isinstance(r,list) and r and r[0] not in sel for r in claim["refs"]):
                    raise ValueError("unselected source")
                status="invalid"
            else:
                status=next((s for s in ("accepted","incompatible")
                             if any(contains_bundle(claim,w) for w in g[s])),"unmatched")
            hits[k].add(status)
    except ValueError:
        invalid_query=True
        hits=[{"invalid_query"} for _ in groups]
    return {"id":label["id"],"denominator":len(groups),"invalid_query":invalid_query,
            "fidelity":sum(h-{"abstain"}=={"accepted"} for h in hits)/len(groups),
            "missing":sum("accepted" not in h for h in hits),
            "incompatible":sum("incompatible" in h for h in hits),
            "groups":[sorted(h) for h in hits]}


def macro(frozen, submissions, **caps):
    """An absent or repeated submission receives zero. Never pool separate strata."""
    keys={c["id"] for c,l in frozen}
    if len(keys)!=len(frozen) or len({l["tier"] for c,l in frozen})>1:
        raise ValueError("duplicate frozen ID or mixed strata")
    by_id={}
    for output in submissions:
        if not isinstance(output,dict) or not isinstance(output.get("id"),str) or output["id"] not in keys:
            raise ValueError("unassigned submission cannot be routed to a frozen query")
        k=output["id"]
        by_id[k]=None if k in by_id else output
    rows=[score(c,l,by_id.get(c["id"]),**caps) for c,l in frozen]
    return {"queries":len(rows),"rows":rows,"macro":sum(r["fidelity"] for r in rows)/len(rows) if rows else None}

