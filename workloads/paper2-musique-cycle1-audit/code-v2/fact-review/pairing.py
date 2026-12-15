"""Attach the pre-existing readouts only to anonymized claim review, never to source registration."""
from intake import history, sources, scenarios
from adjudicate import review, packets, read, receive, require


def tasks_from_archive():
    past, cases, meta, earlier, votes = history()
    selected, _, layers = sources()
    books = read(past / "private/registry.json")
    require(set(books) == {k for k,v in layers.items() if v in "QC"}, "complete stratum changed")
    tasks = packets.requests(books,read(past / "private/score/paths.json"))
    raw = receive(past,"read",cases,tasks)
    prior = receive(past,"judge",cases,tasks,raw)
    details = {t:dict(prior=row["votes"]) for t,row in prior.items()}
    for k, layer in layers.items():
        if layer not in "EH":
            continue
        for who in ("a","b"):
            steps = earlier[who][k]["steps"]
            indices = [(i,j) for i,s in enumerate(steps,1) for j in range(1,len(s["accepted"])+1)]
            if not indices:
                continue
            for change in [None, *(x for x in indices if x[1] > 1)]:
                t = f"earlier/{k}/{who}/" + ("base" if not change else "%d-%d" % change)
                targets, line = [], []
                for i, s in enumerate(steps,1):
                    options = s["accepted"]
                    j = change[1] if change and change[0]==i else 1
                    line.append(dict(s=s["s"], accepted=[options[j-1]] if options else [], incompatible=[]))
                    if options and (not change or change[0]==i):
                        targets.append(dict(step=i,option=j,source=who,prior=votes[k][who][(i,"accepted",j)]))
                tasks[t] = (k, sorted(cases[k]["pool"]))
                raw[t] = dict(id=k,steps=line)
                details[t] = dict(targets=targets)
    _, trials = scenarios()
    for t, trial in trials.items():
        k = trial["case"]
        tasks[t] = (k, sorted(selected[k]["pool"]))
        raw[t] = trial["raw"]
        details[t] = dict(intent=trial["intent"], note=trial["note"])
    require(set(tasks)==set(details)==set(raw),"lost task")
    for t,(k,_) in tasks.items():
        review.anonymous(selected[k],raw[t])
    return tasks, raw, details
