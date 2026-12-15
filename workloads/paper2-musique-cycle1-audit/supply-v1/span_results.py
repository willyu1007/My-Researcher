"""Preserve a position for every step, including null, blocked and unattributed."""
from collections import Counter
from collect import decide,read,audited
from public_sample import require
from evaluate import guarded_chain,confusion
from span_audit import opinion
from measures import agreement,decision_pair,ratio

METHODS=("all","none","tag","R","W","O","probe")
REFS=("value","binding","guarded")


def label(z):
    return {True:"yes",False:"no",None:"open"}[z]


def scored(k,case,answers,roles,registers,value_votes,binding_votes,scores):
    rows=[]
    a,b=registers
    for j,x in enumerate(answers):
        submitted=x["type"]=="span"
        role=roles[j] if roles is not None else {"type":"absent"}
        tagged=role["type"]=="tagged"
        require(not tagged or submitted,"invalid attribution")
        tag=dict(type=x["type"],submitted=submitted,tagged=tagged,
                 value=False,binding=False,guarded=False)
        if submitted:
            val="".join(v[j] for v in value_votes)
            tag.update(value=opinion(val),value_votes=val)
            loc=[any(y["pins"]["value"]==x["pin"] for y in s["steps"][j]["accepted"]) for s in (a,b)]
            tag.update(exact_occurrences=sum(loc))
            tag.update({m:(m=="all" or m=="tag" and tagged) for m in METHODS})
        if tagged:
            claim=role["claim"]
            votes="".join(t[j] for t in binding_votes)
            lv="".join(decide.grade_relation(r["steps"][j],claim) for r in (a,b))
            g=decide.judgment(lv,votes)
            tag.update(binding=g["semantic"],binding_votes=votes,guarded=g["guarded"],levels=lv,
                       route=g["route"],R=lv=="RR",W=g["route"] in ("R","W"),O=g["route"]!="U",
                       probe=scores[f"{k}/{j}"]>=0.5)
        rows.append(tag)
    chains={r:decide.summary(guarded_chain(case["steps"],[s[r] for s in rows])) for r in REFS}
    return dict(C=decision_pair(a,b,"C")[0],Q=decision_pair(a,b,"Q")[0],items=rows,chains=chains)


def count_steps(rows):
    all_steps=[i for r in rows for i in r["items"]]
    spans=[x for x in all_steps if x["submitted"]]
    tagged=[x for x in spans if x["tagged"]]
    return all_steps,spans,tagged


def counts(seq,field):
    return Counter(label(i[field]) for i in seq)


def by_position(steps):
    sub=[x for x in steps if x["submitted"]]
    roles=[x for x in sub if x["tagged"]]
    return dict(total=len(steps),reader=Counter(i["type"] for i in steps),
                submitted=len(sub),tagged=len(roles),value=counts(sub,"value"),
                binding=counts(roles,"binding"),guarded=counts(roles,"guarded"),
                occurrence=Counter(str(x["exact_occurrences"]) for x in sub))


def summarize_rows(rows):
    all_steps,spans,tagged=count_steps(rows)
    chains={r:dict(steps=[sum(x["chains"][r][m] for x in rows) for m in ("lo","hi")],
                   whole=[sum(x["chains"][r]["whole"] is a or (a is None and x["chains"][r]["whole"] is True)
                              for x in rows) for a in (True,None)]) for r in REFS}
    out=dict(contexts=len(rows),positions=len(all_steps),submitted=len(spans),tagged=len(tagged),
             all_submitted=sum(all(a["submitted"] for a in r["items"]) for r in rows),
             all_tagged=sum(all(a["tagged"] for a in r["items"]) for r in rows),
             missing=Counter(x["type"] for x in all_steps if not x["submitted"]),
             coverage=ratio(len(spans),len(all_steps)),role_loss=ratio(len(spans)-len(tagged),len(spans)),
             chains=chains,agreement={},whole=by_position(all_steps),
             positions_by_step=[by_position([r["items"][j] for r in rows]) for j in range(2)],
             levels=Counter(i["levels"] for i in tagged),routes=Counter(i["route"] for i in tagged),
             value_binding=Counter(label(x["value"])+"|"+(label(x["binding"]) if x["tagged"] else
                                   "untagged") for x in spans),
             support_route=Counter(i["route"]+"|"+label(i["binding"]) for i in tagged))
    for seq,r in ((spans,"value"),(tagged,"binding")):
        pairs=[i[r+"_votes"] for i in seq]
        out["agreement"][r]=dict(agreement((p=="V",q=="V",1) for p,q in pairs),votes=Counter(pairs))
        out[r+"_tests"]={m:confusion((x[m],x[r]) for x in seq) for m in METHODS}
    return out


def summarize(root,kind,cases,answers,values,roles,exams,scores,capture):
    if kind=="composed":
        path=root/"private/grounded"
        names=("iris","jade")
    else:
        path=root/"private/iirc/register"
        names=("north","ocean")
    refs=[read(path/f"register-{n}.json") for n in names]
    rows={}
    keys=set()
    for k,c in cases.items():
        val=[s[k]["votes"] for s in values if k in s]
        binding=[s[k]["votes"] for s in exams if k in s]
        r=scored(k,c,answers[k],roles.get(k),[a[k] for a in refs],val,binding,scores)
        keys.update(f"{k}/{j}" for j,x in enumerate(r["items"]) if x["tagged"])
        rows[k]=r
    require(keys==set(scores),"extra predictions")
    audited(root/f"private/point-{kind}/results.json",rows,capture)
    groups={"all":list(rows.values()),"C":[r for r in rows.values() if r["C"]],
            "Q":[r for r in rows.values() if r["Q"]]}
    metrics={g:summarize_rows(v) for g,v in groups.items()}
    audited(root/f"checks/answers-{kind}.json",metrics,capture)
    print(metrics["all"]["whole"],metrics["all"]["chains"])
    return metrics
