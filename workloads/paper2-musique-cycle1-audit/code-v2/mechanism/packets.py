"""Packet isolation, deterministic scrambling and attested input/return joins."""
from pathlib import Path
from random import Random
import json
import os

import registry as reg
from layout import partition, require
import audit
import chain
import reader
from directions import sheet
from evidence_check import recover


def remap(row, alias, ids):
    def walk(obj):
        if isinstance(obj, list):
            if (len(obj)==5 and isinstance(obj[0],str) and obj[1] in ("body","title")
                    and type(obj[2]) is int):
                return [ids[obj[0]], *obj[1:]]
            return [walk(v) for v in obj]
        if isinstance(obj, dict):
            return {k:walk(v) for k,v in obj.items() if k != "pool"}
        return obj

    result = dict(walk(row), id=alias)
    if "pool" in row:
        result["pool"] = {ids[k]:v for k,v in row["pool"].items()}
    return result


def blind(cases, meta, tasks, seed):
    rng = Random(seed)
    views, index, groups = {}, {}, {}
    for task, (k, ids) in sorted(tasks.items()):
        pool = sorted(ids)
        require(len(set(pool)) == len(ids) and pool, "duplicate or empty passage set")
        rng.shuffle(pool)
        to_source = {f"p{i:02}":x for i,x in enumerate(pool,1)}
        alias = f"{rng.getrandbits(80):020x}"
        require(alias not in views, "id collision")
        views[alias] = dict(cases[k],id=alias,pool={p:cases[k]["pool"][v] for p,v in to_source.items()})
        index[alias] = dict(task=task, to_source=to_source)
        groups[alias] = dict(links=list(meta[k]["links"])+[k,"q/"+cases[k]["question"].strip().casefold()])
    packets = partition(groups,10,rng)
    for group in packets:
        used = set()
        for alias in group:
            links = groups[alias]["links"]
            require(used.isdisjoint(links),"shared material within a packet")
            used.update(links)
    return packets, views, index

def build_books(cases, meta, raw):
    books = {}
    for k, case in sorted(cases.items()):
        ref = sheet(raw["f"][k]["record"])
        if ref["ref"] is None:
            continue
        votes = audit.votes(dict(rows=meta), k, raw)
        extra, log = [], []
        for who in ("a","b"):
            for n, step in enumerate(raw[who][k]["steps"],1):
                for j, b in enumerate(step["accepted"],1):
                    v = votes[who][(n,"accepted",j)]
                    log.append(dict(reader=who, step=n, index=j, vote=v))
                    extra.append((n,v,b))
        book, states = reg.extend(case,ref["ref"],extra)
        for row, state in zip(log, states, strict=True):
            row["state"] = state
        books[k] = dict(book=book, log=log, tier=ref["tier"])
    return books


def requests(books, plans):
    tasks = {}
    for k in sorted(books):
        for r, path in sorted(plans[k]["budgets"].items()):
            for combo in path["request"]:
                ids = combo.split(",")
                key = k+"/"+r+"/"+combo
                require(len(ids)==int(r) and key not in tasks,"wrong size or duplicate request")
                tasks[key] = (k, ids)
    return tasks

def issue(root, stage, cases, meta, tasks, seed):
    groups, views, index = blind(cases,meta,tasks,seed)
    folder = root/"private"/stage
    folder.mkdir(parents=True,mode=0o700)
    pins = {}
    for i, group in enumerate(groups,1):
        name = f"{stage[0]}{i:02d}"
        p = folder/name
        p.mkdir(mode=0o700)
        chain.write(p/"cases.json",[views[k] for k in group])
        reader.save(p/"instructions.md",(root/"protocol"/(stage+".md")).read_bytes())
        reader.save(p/"reader.py",(reg.PRIOR/"reader.py").read_bytes())
        pins[name] = chain.inputs(p)
    log = dict(inputs=pins,index=index,seed=seed,time=chain.now())
    chain.write(root/"checks"/f"issued-{stage}.json",log)
    return log


def verify_manifest(path):
    base = path.parent.parent if path.parent.name=="protocol" else path.parent
    for line in path.read_text().splitlines():
        digest, name = line.split("  ",1)
        require(chain.digest((base/name).read_bytes())==digest, "changed input "+name)


def prepare(root, old):
    for name in ("start","design","score","prejoin","reference"):
        verify_manifest(root/"protocol"/(name+".sha256"))
    verify_manifest(old/"checksums.sha256")
    cases, meta, raw = recover(old, ["initial","independent","review"])
    plans = json.loads((root/"private/score/paths.json").read_bytes())
    require(set(cases)==set(plans), "wrong source pool")
    books = build_books(cases,meta,raw)
    tasks = requests(books,plans)
    require(len(books)==19 and len({meta[k]["pair"] for k in books})==19, "C strata changed")
    expected = json.loads((old/"private/directions.json").read_bytes())["rows"]
    for k,b in books.items():
        for x in b["log"]:
            vote = expected[k]["votes"][x["reader"]][f"{x['step']}|accepted|{x['index']}"]
            require(x["vote"]==vote, "reader alignment")
    chain.write(root/"private/registry.json",books)
    log = issue(root,"read",cases,meta,tasks,516121401)
    print({p:len(json.loads((root/"private/read"/p/"cases.json").read_bytes()))
           for p in log["inputs"]})


if __name__ == "__main__":
    prepare(Path(os.environ["P516_MECHANISM"]),Path(os.environ["P516_AGENT_STUDY"]))
