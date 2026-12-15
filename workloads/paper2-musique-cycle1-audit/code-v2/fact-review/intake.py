"""Replay only authorized local receipts. The old frames remain unchanged."""
from pathlib import Path
from hashlib import sha256
import os
from fact_cases import scenarios
from adjudicate import packets, read, require, verify_manifest


def history():
    first = Path(os.environ["P516_AGENT_STUDY"])
    prior = Path(os.environ["P516_MECHANISM"])
    for folder in (first, prior):
        verify_manifest(folder / "checksums.sha256")
    cases, meta, raw = packets.recover(first, ["initial", "independent", "review"])
    votes = {k: packets.audit.votes(dict(rows=meta), k, raw) for k in cases}
    return prior, cases, meta, raw, votes


def sources():
    _, cases, meta, data, votes = history()
    layers, reserve = {}, []
    for k in sorted(cases):
        r = packets.sheet(data["f"][k]["record"])
        if r["ref"]:
            layers[k] = "Q" if r["tier"] == "qualified" else "C"
            continue
        accepted = [v for row in votes[k].values() for (_,typ,_),v in row.items() if typ=="accepted"]
        if set(accepted) - {"V"}:
            layers[k] = "E"
        elif accepted:
            reserve.append(k)
    key = lambda k: sha256(("fr516/" + k).encode()).hexdigest()
    for k in sorted(reserve, key=key)[:5]:
        layers[k] = "H"
    subset = {k:cases[k] for k in layers}
    links = {k:dict(links=meta[k]["links"]) for k in layers}
    fiction, _ = scenarios()
    require(set(fiction).isdisjoint(cases), "scenario id collision")
    for k, c in fiction.items():
        subset[k], links[k], layers[k] = c, dict(links=[k]), "F"
    return subset, links, layers


KEEPERS = dict(alpha=5161401, beta=5161402)


def validate_forms(root, stage, cases, meta, tasks, *, seed=None):
    log = read(root / "checks" / f"issued-{stage}.json")
    if seed is None:
        seed = KEEPERS[stage]
    groups, views, index = packets.blind(cases, meta, tasks, seed)
    require(log["seed"] == seed and log["index"] == index, "wrong assignment")
    require(len(log["inputs"]) == len(groups), "wrong packet count")
    for i, g in enumerate(groups,1):
        name = f"{stage[0]}{i:02d}"
        path = root / "private" / stage / name
        require(packets.chain.inputs(path) == log["inputs"][name], "replaced packet")
        require(read(path / "cases.json") == [views[a] for a in g], "changed anonymous views")
        seen = set()
        for a in g:
            corpus = {(v["title"],v["body"]) for v in views[a]["pool"].values()}
            require(seen.isdisjoint(corpus), "shared complete passage")
            seen.update(corpus)
    return log


def issue_keepers(root):
    cases, meta, layers = sources()
    tasks = {k:(k,list(c["pool"])) for k,c in cases.items()}
    counts = {}
    for stage, seed in KEEPERS.items():
        packets.reader.save(root / "protocol" / (stage + ".md"), (root / "protocol/keeper.md").read_bytes())
        packets.issue(root, stage, cases, meta, tasks, seed)
        log = validate_forms(root, stage, cases, meta, tasks)
        for name in log["inputs"]:
            counts[name] = len(read(root / "private" / stage / name / "cases.json"))
    return counts
