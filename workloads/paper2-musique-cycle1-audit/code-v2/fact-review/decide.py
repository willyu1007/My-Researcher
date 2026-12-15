"""Read-only scoring with fixed denominators. Uncertainty is a third state, never a credit."""
from unicodedata import normalize

LEVELS = "UOWR"
ROLES = ("subject","relation","scope")


def positions(locations):
    """Each submitted location has already passed a literal check against the source."""
    return {(p,f,i+d) for p,f,i,_,s in locations for d,x in enumerate(s) if not x.isspace()}


def norm(s):
    return " ".join(normalize("NFC",s).casefold().split())


def grade_relation(source_step, claim):
    """Highest level met by a SINGLE witness. W/O describe review routes only."""
    def one(option):
        p, q = option["pins"], claim["pins"]
        if norm(p["value"][-1]) != norm(q["value"][-1]):
            return "U"
        if p["value"] != q["value"] or not positions(option["refs"]) <= positions(claim["refs"]):
            return "O"
        return "R" if all(positions(p[x])==positions(q[x]) for x in ROLES) else "W"
    return max(map(one,source_step["accepted"]),key=LEVELS.index,default="U")


def judgment(levels, votes):
    if len(levels)!=2 or len(votes)!=2 or set(levels)-set(LEVELS) or set(votes)-set("VLXFU"):
        raise ValueError("two independent registrations and two substantive votes required")
    route = min(levels, key=LEVELS.index)
    semantic = True if votes=="VV" else False if set(votes)<=set("LXF") else None
    veto = (semantic is True and route=="U") or (semantic is False and route=="R")
    return dict(route=route, levels=levels, votes=votes, semantic=semantic,
                guarded=None if veto else semantic)


def mechanical(case, output, r, scoped):
    """One substantive answer per step. Inspect every raw event before deduplication."""
    from fact_cases import controls
    from grading import bindings, coverage
    h = len(case["steps"])
    if not h or len(scoped)!=h or any(type(v) is not bool for v in scoped) or type(r) is not int or r<0:
        raise ValueError("missing denominator or budget")
    if not bindings.envelope(case,output,(20,r,2*h)):
        return [("invalid_query",None)]*h
    groups = [("missing",None)]*h
    for raw in output["claims"]:
        i = raw["step"]-1
        if set(raw)=={"step","abstain"} and raw["abstain"] is True:
            continue
        try:
            if set(raw)!={"step","pins","refs"}:
                raise ValueError("malformed claim")
            quotes = [q for q in coverage(case,raw["refs"]) if q[4].strip()]
            bindings.key(case,raw["pins"],scoped[i],quotes)
            candidate = ("valid",raw)
            if groups[i][0]!="missing" and groups[i]!=candidate:
                raise ValueError("more than one answer to the same step")
        except ValueError:
            candidate = ("invalid",None)
        groups[i] = candidate
    return groups


def conjunction(bits):
    return False if False in bits else None if None in bits else True


def summary(bits):
    return dict(bits="".join({True:"1", False:"0", None:"?"}[b] for b in bits),
                lo=bits.count(True), hi=len(bits)-bits.count(False), whole=conjunction(bits))


def evaluate(case, first, second, output, r, prior_scope, left, right):
    import re
    h, rows = len(case["steps"]), []
    if any(a["id"]!=case["id"] or len(a["steps"])!=h for a in (first,second)):
        raise ValueError("wrong book")
    if any(len(v)!=h or set(v)-set("VLXFU-") for v in (left,right)) or len(prior_scope)!=h:
        raise ValueError("unaligned ballots")
    scoped = [bool(a or b["incompatible"] or c["incompatible"])
              for a,b,c in zip(prior_scope,first["steps"],second["steps"],strict=True)]
    complete = {"semantic":[], "guarded":[]}
    for i,(state,item) in enumerate(mechanical(case,output,r,scoped)):
        votes = left[i]+right[i]
        if state == "valid":
            levels = "".join(grade_relation(a["steps"][i],item) for a in (first,second))
            result = judgment(levels,votes)
        else:
            if state=="missing" and votes!="--":
                raise ValueError("vote for missing claim")
            result = dict(votes=votes,semantic=False,guarded=False,route="-",levels="--")
        deps = sorted({int(x) for x in re.findall(r"#(\d+)",case["steps"][i])})
        if any(x<1 or x>i for x in deps):
            raise ValueError("unresolved predecessor index")
        rows.append(dict(status=state,dependencies=deps,scoped=scoped[i],**result))
        for channel,bits in complete.items():
            bits.append(conjunction([result[channel], *(bits[j-1] for j in deps)]))
    return dict(h=h,steps=rows,**{k:summary(v) for k,v in complete.items()})
