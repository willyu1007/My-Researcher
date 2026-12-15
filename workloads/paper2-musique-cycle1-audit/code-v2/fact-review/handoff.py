"""Sealed one-time handoffs and read-only receipts. No network calls."""
from intake import KEEPERS, validate_forms, verify_manifest, sources
from pairing import tasks_from_archive
from adjudicate import chain, packets, read, match, remap, require, issue_judges, receive, reader


EXAMINERS = dict(gamma=5161403, delta=5161404)


def locks(root, *names):
    for name in names:
        verify_manifest(root / "protocol" / (name + ".sha256"))


def keepers(root, *, capture=False):
    locks(root,"start","plan","keepers")
    cases, meta, layers = sources()
    tasks = {k:(k,list(c["pool"])) for k,c in cases.items()}
    tables = {}
    starts, stops = [], []
    for stage in KEEPERS:
        log = validate_forms(root,stage,cases,meta,tasks)
        starts.append(log["time"])
        out, seals = {}, {}
        for name, pins in log["inputs"].items():
            p = root / "private" / stage / name
            seal = chain.inspect(p,pins)
            require(set(pins)=={"instructions.md","cases.json","reader.py"}, "extraneous material")
            require((p / "instructions.md").read_bytes() == (root/"protocol/keeper.md").read_bytes()
                    and (p / "reader.py").read_bytes() == (packets.reg.PRIOR/"reader.py").read_bytes(),
                    "keeper contract")
            require(seal["first_checked"] >= log["time"] and seal["first_checked"] <= seal["sealed"],
                    "keeper order")
            for view, row in zip(read(p/"cases.json"),seal.pop("records"),strict=True):
                a = view["id"]
                link = log["index"][a]
                k, ids = link["task"], link["to_source"]
                require(row["id"] == a and k not in out and remap(view,k,ids)==cases[k],
                        "ambiguous source")
                out[k] = remap(row,k,ids)
            seals[name] = seal
        require(set(out)==set(cases), "incomplete registration")
        match(seals,read(root/"checks"/f"delivery-{stage}.json"))
        receipt = root / "checks" / f"receipt-{stage}.json"
        register = root / "private" / f"register-{stage}.json"
        if capture:
            chain.write(register,out)
            chain.write(receipt,dict(rows=len(out),seals=seals,time=chain.now()))
        accepted = read(receipt)
        require(accepted["seals"]==seals and accepted["rows"]==len(out) and
                max(s["sealed"] for s in seals.values())<=accepted["time"] and read(register)==out,
                "keeper drift")
        tables[stage] = out
        stops.extend(s["first_checked"] for s in seals.values())
    require(max(starts)<=min(stops), "late keeper assignment")
    return tables


def issue_review(root):
    require((root/"protocol/registered.sha256").exists(),"register both source tables first")
    locks(root,"registered")
    keepers(root)
    cases, meta, _ = sources()
    tasks, raw, details = tasks_from_archive()
    sizes = {}
    for stage, seed in EXAMINERS.items():
        reader.save(root / "protocol" / (stage + ".md"), (root / "protocol/examiner.md").read_bytes())
        issue_judges(root, stage, cases, meta, tasks, raw, seed)
        log = validate_forms(root, stage, cases, meta, tasks, seed=seed)
        for name in log["inputs"]:
            sizes[name] = len(read(root / "private" / stage / name / "cases.json"))
    return sizes


def check_sequence(keeper, issued, returned):
    require(set(keeper)==set(KEEPERS) and set(issued)==set(returned)==set(EXAMINERS),
            "absent phase")
    require(max(x["time"] for x in keeper.values()) <= min(x["time"] for x in issued.values()) and
            max(x["time"] for x in issued.values()) <=
            min(s["first_checked"] for v in returned.values() for s in v["seals"].values()),
            "overlap between registration, distribution or review")


def ballots(root, *, capture=False):
    locks(root,"registered","issued")
    cases, meta, layers = sources()
    tasks, raw, details = tasks_from_archive()
    issued, accepted, votes = {}, {}, {}
    for stage, seed in EXAMINERS.items():
        issued[stage] = validate_forms(root,stage,cases,meta,tasks,seed=seed)
        for name,ids in issued[stage]["inputs"].items():
            require(set(ids)=={"instructions.md","cases.json","claims.json","reader.py","verify_claims.py"},
                    "review exposure")
            path = root / "private" / stage / name
            require((path / "instructions.md").read_bytes()==(root/"protocol/examiner.md").read_bytes(),
                    "examiner instruction")
        votes[stage] = receive(root,stage,cases,tasks,raw,write=capture)
        accepted[stage] = read(root / "checks" / f"receipt-{stage}.json")
    check_sequence({s:read(root / "checks" / f"receipt-{s}.json") for s in KEEPERS},issued,accepted)
    return votes
