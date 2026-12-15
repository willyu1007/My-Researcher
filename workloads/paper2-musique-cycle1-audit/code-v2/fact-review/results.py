"""Pair each fixed assertion with two independent prior registrations and two blind opinions."""
from fact_cases import controls
from handoff import keepers, ballots
from pairing import tasks_from_archive, review
from intake import sources, read, require
from decide import evaluate, norm
from stability import analyze
from summary_counts import agreement, bit, counts, tabulate
from pathlib import Path
import registry
import os


def grade_one(c, layer, pool, raw, registration, votes, book=None, prior=None):
    require((layer in {"C","Q"}) == (book is not None and prior is not None),
            "prior comparison population")
    claims = review.anonymous(c,raw)["claims"]
    draft = dict(controls.out(c,claims),selected=pool)
    r = len(pool)
    scoped = [bool(x["incompatible"]) for x in book["groups"]] if book else [False]*len(claims)
    result = evaluate(c,*registration,draft,r,scoped,*votes)
    result["forced"] = any(x["status"]!="valid" for x in result["steps"])
    def signature(step):
        return (step["s"],frozenset(norm(x["pins"]["value"][-1]) for x in step["accepted"]),
                bool(step["incompatible"]))
    result["disputed"] = (votes[0]!=votes[1] or any(signature(x)!=signature(y) for x,y in
        zip(registration[0]["steps"],registration[1]["steps"],strict=True)))
    if book:
        first = registry.evaluate(c,book,draft,r,prior)
        bits = "".join(str(int(set(g)-{"abstain"}=={"accepted"})) for g in first["marks"])
        require(first["exact"]==("0" not in bits), "old exact scorer disagreement")
        result.update(exact=first["exact"], original_bits=bits, old_votes=prior)
    return result


def source_agreement(keys, registrations):
    rows = [[registrations[w][k] for w in ("alpha","beta")] for k in keys]
    steps = [x for a,b in rows for x in zip(a["steps"],b["steps"],strict=True)]
    def table(pairs, flag):
        return agreement("".join("V" if flag(x) else "N" for x in pair) for pair in pairs)
    return dict(Q=table(rows,lambda r:r["tier"]=="qualified"),
                C=table(rows,lambda r:r["tier"] in ("qualified","supported_only")),
                S=table(steps,lambda s:s["s"]=="S"),
                X=table(steps,lambda s:bool(s["incompatible"])),
                tiers=counts(a["tier"]+"/"+b["tier"] for a,b in rows),
                support=counts(a["s"]+b["s"] for a,b in steps))


def diagnostic(pairs):
    steps = [r["steps"][i] for r,i in pairs]
    return dict(judgments=agreement(s["votes"] for s in steps),
                routes=counts(s["route"] for s in steps),structural=counts(s["status"] for s in steps),
                guarded=counts(r["guarded"]["bits"][i] for r,i in pairs),
                semantic=counts(r["semantic"]["bits"][i] for r,i in pairs),
                joint=counts(s["votes"]+"/"+s["route"]+"/"+r["guarded"]["bits"][i]
                             for (r,i),s in zip(pairs,steps,strict=True)))


def on_path(k, r, plan, grades):
    labels = {x:"k"+str(j) for j,x in enumerate(sorted(plan["bands"]),1)}
    atoms = [[a,b,[labels[s] for s in keys]] for a,b,keys in plan["atoms"]]
    active = [x[2] for x in atoms]
    require(set(labels.values())==set().union(*active), "key not on closed path")
    views = {}
    for s in plan["request"]:
        grade = grades[f"{k}/{r}/{s}"]
        views[labels[s]] = dict(exact=grade["exact"],guarded=grade["guarded"]["whole"],
                                 semantic=grade["semantic"]["whole"],forced=grade["forced"],
                                 disputed=grade["disputed"])
    return dict(atoms=atoms, views=views, certificate=analyze(active,views))


def path_report(paths):
    reports = [x["certificate"] for x in paths]
    names = ["unconstrained","mechanical","free_disputes","exact","semantic","guarded"]
    return dict(total=len(paths),active=sum(len({k for atom in p["atoms"] for k in atom[2]}) for p in paths),
                read=sum(len(x["views"]) for x in paths),
                statuses={ch: counts("necessary" if p[ch]["unavoidable"] else
                                      "possible" if p[ch]["possible"] else "excluded"
                                      for p in reports) for ch in names},
                distance=counts(str(r["distance"]["cost"]) if r["distance"] else "infinite"
                                for r in reports))


def compute(root):
    tables = keepers(root)
    opinions = ballots(root)
    cases, meta, layers = sources()
    tasks, raw, notes = tasks_from_archive()
    past = Path(os.environ["P516_MECHANISM"])
    old = read(past / "private/registry.json")
    plans = read(past / "private/score/paths.json")
    output = {}
    for t,(k,ids) in sorted(tasks.items()):
        book = old.get(k,{}).get("book")
        regs = [tables[s][k] for s in ("alpha","beta")]
        votes = [opinions[s][t]["votes"] for s in ("gamma","delta")]
        output[t] = grade_one(cases[k],layers[k],ids,raw[t],regs,votes,book,notes[t].get("prior"))
    rows, maps, register, public = {}, {}, {}, []
    identifiers = {}
    for layer in ("Q","C","E","H","F"):
        for i,k in enumerate(sorted(k for k,l in layers.items() if l==layer),1):
            identifiers[k]=f"{layer}{i:02}"
    for layer in ("Q","C","QC","E","H","F"):
        register[layer]=source_agreement(sorted(k for k,l in layers.items() if l in layer),tables)
    for k in sorted(old):
        h=len(cases[k]["steps"])
        for r,p in sorted(plans[k]["budgets"].items()):
            analysis = on_path(k,r,p,output)
            labels = {x:"k"+str(j) for j,x in enumerate(sorted(p["bands"]),1)}
            observed = {}
            for s in p["request"]:
                t=f"{k}/{r}/{s}"
                item=output[t]
                observed[labels[s]]=dict(steps=item["steps"],guards=item["guarded"]["bits"],
                                          semantic=item["semantic"]["bits"],exact=item["original_bits"],
                                          old_votes=item["old_votes"])
            public.append(dict(id=identifiers[k],h=h,r=int(r),observed=observed,**analysis))
    for layer in ("Q","C","QC"):
        for setting in ("both","h","h+2"):
            tag = layer+"."+setting
            def focus(k,r):
                return layers[k] in layer and (setting=="both" or len(cases[k]["steps"])+
                                              (2 if setting=="h+2" else 0)==r)
            batch = [out for t,out in output.items() if focus(tasks[t][0],len(tasks[t][1]))]
            report = tabulate(batch)
            report["exact"]=dict(steps=sum(t["original_bits"].count("1") for t in batch),
                                 whole=sum(t["exact"] for t in batch))
            for typ,letter in (("exact_pass","1"),("exact_reject","0")):
                report[typ]=diagnostic([(t,i) for t in batch for i,s in enumerate(t["steps"])
                                         if t["original_bits"][i]==letter and s["votes"]!="--"])
            rows[tag]=report
            maps[tag]=path_report([p for p in public if p["id"][0] in layer and
                                   (setting=="both" or p["r"]-p["h"]==(2 if setting=="h+2" else 0))])
    extra, fictional = {}, {}
    for label in ("E","H"):
        for vote in "VFLXU":
            pairs = [(output[t],x["step"]-1) for t,(k,ids) in tasks.items() if layers[k]==label
                     for x in notes[t]["targets"] if x["prior"]==vote]
            if pairs:
                extra[label+"."+vote]=diagnostic(pairs)
    for intent in ("yes","no","missing","ambiguous"):
        fictional[intent]=tabulate([g for t,g in output.items() if notes[t].get("intent")==intent])
    details = {t:dict(info=notes[t],case=identifiers[tasks[t][0]],**g) for t,g in output.items()}
    return (dict(registration=register,main=rows,paths=maps,earlier=extra,fiction=fictional),
            details, sorted(public,key=lambda p:(p["id"],p["r"])))
