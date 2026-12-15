"""Sensitivity of two evidence drafts to the SAME reference. No change to any frozen score."""
from itertools import product
from analysis_q2 import assertions, score, as_submission, tag


def identified_range(states):
    """Each unit has admissible reference states None (excluded) or (score one,score two).
    All Cartesian combinations are considered, but an empty denominator never yields a score.
    """
    def edge(sign):
        mandatory,optional=[],[]
        for row in states:
            xs=[sign*(t[0]-t[1]) for t in row if t is not None]
            if xs:
                (optional if None in row else mandatory).append(min(xs))
        total,n=sum(mandatory),len(mandatory)
        cand=[total/n] if n else []
        for v in sorted(optional):
            total+=v
            n+=1
            cand.append(total/n)
        return sign*min(cand) if cand else None
    return edge(1),edge(-1)


def witness_sensitivity(data,key,paired):
    rows=[]
    for u,(a,b) in paired.items():
        if not (a["qualified"] or b["qualified"]):
            continue
        if not (a["complete"] and b["complete"]):
            raise ValueError("one of the two witness drafts is unavailable")
        states=[]
        for ref in (a,b):
            if not ref["qualified"]:
                states.append(None)
                continue
            states.append([score(data[u],ref,as_submission(data[u],assertions(label)))["fidelity"]
                           for label in (a,b)])
        rows.append({"case":tag(key,u),"states":states})
    fixed=[r["states"] for r in rows if None not in r["states"]]
    all_rows=[r["states"] for r in rows]
    exact=[]
    for assignment in product(*all_rows):
        delta=[x[0]-x[1] for x in assignment if x is not None]
        if delta:
            exact.append(sum(delta)/len(delta))
    bounds=identified_range(all_rows)
    if exact and (min(exact),max(exact))!=bounds:
        raise ValueError("prefix range differs from exhaustive reference assignments")
    return {"both_qualified":len(fixed),"possible_rows":len(rows),"fixed_reference_range":identified_range(fixed),
            "possible_eligibility_range":bounds,"assignments":len(exact),"by_row":sorted(rows,key=lambda r:r["case"]),
            "interpretation":"Post-lock engineering sensitivity only. Column order is first versus second source draft. A single common reference applies to both drafts on each included row. These are not selector arms, confidence limits or claims about true admissible annotations."}

