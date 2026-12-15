"""Transform the draft alone. No cross-reader or reference input enters an edit."""
from copy import deepcopy
import re
from locked import pack, require
from measurement import spans, source_ok

EXPAND = (1,2,4,8,16,32,64)
NAMES = ("original","split","duplicate", *("expand_"+str(x) for x in EXPAND), "whole")


def footprint(draft):
    """All covered source coordinates, separately for each claim."""
    return [frozenset((p,f,i) for p,f,l,r,_ in c["refs"] for i in range(l,r))
            for c in draft["claims"]]


def split_ref(case, value, ref):
    p, f, a, b, text = ref
    if f != "body":
        return [ref]
    options = []
    for word in re.finditer(r"\S+", text):
        l, r = word.span()
        if not text[:l].strip() or not text[r:].strip():
            continue
        head, tail = text[:r], text[l:]
        if value in text and not (value in head or value in tail):
            continue
        try:
            pieces = spans(case, [[p, head],[p, tail]])
        except ValueError:
            continue
        require(pieces[0][2:4] == [a,a+r] and pieces[1][2:4] == [a+l,b], "ambiguous splice")
        options.append((abs(len(head)-len(tail)), l, pieces))
    return min(options)[-1] if options else [ref]


def expand(case, ref, pad):
    p, f, l, r, _ = ref
    text = case["pool"][p][f]
    left, right = (0,len(text)) if pad is None else (max(l-pad,0),min(len(text),r+pad))
    return [p,f,left,right,text[left:right]]


def combine(case, split, plans):
    out = deepcopy(split)
    for c, counts in zip(out["claims"],plans,strict=True):
        parts = iter(c["refs"])
        refs = []
        for count in counts:
            a = next(parts)
            if count == 1:
                refs.append(a)
                continue
            b = next(parts)
            require(count==2 and a[:2]==b[:2] and a[2]<b[2]<a[3]<b[3], "invalid overlap")
            p, f, l = a[:3]
            refs.append([p,f,l,b[3],case["pool"][p][f][l:b[3]]])
        require(not list(parts), "extra fragments")
        c["refs"] = refs
    return out


def variants(case, draft):
    outputs = {key:deepcopy(draft) for key in NAMES}
    plans = []
    for i, c in enumerate(draft["claims"]):
        pieces = [split_ref(case,c["value"],ref) for ref in c["refs"]]
        plans.append(list(map(len,pieces)))
        for name, out in outputs.items():
            target = out["claims"][i]
            if name=="split":
                target["refs"] = [z for pair in pieces for z in pair]
            elif name=="duplicate":
                target["refs"] = [z for z in c["refs"] for _ in range(2)]
            elif name!="original":
                pad = None if name=="whole" else int(name.split("_")[1])
                target["refs"] = [expand(case,ref,pad) for ref in c["refs"]]
            require(source_ok(case,out["selected"],c["value"],target["refs"]), "changed source or lost value")
    require(footprint(draft)==footprint(outputs["split"]), "lost coordinates")
    require(pack(combine(case,outputs["split"],plans)) == pack(draft), "irreversible split")
    return outputs, plans


def compatible(draft, group):
    from measurement import norm
    return [w for w in group["accepted"] if norm(w["value"])==norm(draft["value"])]


def survives(draft, split, plan, group):
    """Use only originally covering arcs. Split kills exactly those crossing both cuts."""
    arcs = []
    k = 0
    for (p,f,a,b,_), n in zip(draft["refs"],plan,strict=True):
        cuts = None if n==1 else (split["refs"][k+1][2], split["refs"][k][3])
        arcs.append((p,f,a,b,cuts))
        k += n

    def covered(ref):
        u, g, l, r, _ = ref
        for p,f,a,b,cuts in arcs:
            if p==u and g==f and a<=l<r<=b:
                if not cuts or not (l < cuts[0] and r > cuts[1]):
                    return True
        return False

    return any(all(map(covered,w["refs"])) for w in compatible(draft, group))


def extra_width(draft,group):
    """Exact minimum symmetric padding to contain an entire submitted witness."""
    def needs(ref):
        u,g,l,r,_ = ref
        return min((max(0, a-l, r-b) for p,f,a,b,_ in draft["refs"] if p==u and f==g),
                   default=float("inf"))
    best = min((max(map(needs, w["refs"])) for w in compatible(draft,group)),
                default=float("inf"))
    return None if best==float("inf") else best
