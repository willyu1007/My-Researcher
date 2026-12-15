"""One reproducible, development-only clarification. Never reads a support label or sealed source."""
import json
from collections import defaultdict, Counter
from pathlib import Path
from hashlib import sha256
import argparse
import os
import shutil

CODE=Path(__file__).resolve().parent
W=CODE.parent
HERE=Path(os.environ.get("P516_STUDY",W/".run_cache"/"qualification-v2")).expanduser().resolve()
Q=W/"data/corpus/musique_dev_audit_blinded.jsonl"
OLD=W/".run_cache/run_a52b9a1e872843c61846db367447c6d3/audited_cases_manifest.json"
QHASH="ec0bea3bbb6c53d27d13f4e79445893a72d0a0d4c4a75ebcd1c64548af21ce67"
OLDHASH="3e37b5d40b5d7cbfbf476a8dc2a0b40aeb4169d5cb059c95f38b6fd87b40c40c"
SEED="P516.Q2.0.dev.clarification.20261213"
READERS={"cedar":"X","maple":"X","birch":"Y","elm":"Y"}


def pack(o):
    return json.dumps(o,ensure_ascii=False,separators=(",",":"),sort_keys=True)


def h(*fields):
    return sha256(pack([SEED,*fields]).encode()).hexdigest()


def pinned(p,digest):
    b=p.read_bytes()
    if sha256(b).hexdigest()!=digest:
        raise ValueError("unexpected source digest")
    return b.decode()


def prepare():
    records=[json.loads(line) for line in pinned(Q,QHASH).splitlines()]
    by_key={r["case_uid"]:r for r in records}
    seen_records=[by_key[a["case_uid"]] for a in json.loads(pinned(OLD,OLDHASH))]
    def key(r):
        return r["question"].strip().lower()
    def ids(r):
        return {i["id"] for i in r["sub_questions"]}
    used={key(r) for r in seen_records}
    known=set().union(*(ids(r) for r in seen_records))
    twins=defaultdict(list)
    for r in records:
        twins[key(r)].append(r)
    if any(len(rows)!=2 or len({r["musique_id"] for r in rows})!=1 for rows in twins.values()):
        raise ValueError("unpaired context")
    eligible=[q for q,rows in twins.items() if q not in used and all(not (ids(r)&known) for r in rows)]
    selected=sorted(eligible,key=lambda q:h("pair",q))[:24]
    data,assignment={},{}
    for i,q in enumerate(selected,1):
        ordered=sorted(twins[q],key=lambda r:h("side",q,r["paragraphs"]))
        for side,r in zip("XY",ordered):
            uid=h("id",q,side)[:12]
            pool=sorted(r["paragraphs"],key=lambda p:h("paragraph",uid,p["idx"]))
            display={f"p{j:02d}":p for j,p in enumerate(pool,1)}
            data[uid]={"id":uid,"question":r["question"],"steps":[s["question"] for s in r["sub_questions"]],
                       "pool":{k:{"title":p["title"],"body":p["paragraph_text"]} for k,p in display.items()}}
            assignment[uid]={"pair":i,"side":side,"key":r["case_uid"],"hop":r["hop_type"],
                             "overlap":sorted(ids(r)&known),"steps":sorted(ids(r)),"pool":{k:p["idx"] for k,p in display.items()}}
    count=Counter(j for a in assignment.values() if a["side"]=="X" for j in a["steps"])
    stats={"source_sha256":QHASH,"old_manifest_sha256":OLDHASH,"seed":SEED,"dev_rows":len(records),
           "question_count":len(twins),"seen_questions":len(used),"old_subquestions":len(known),
           "additional_shared_subquestion_exclusions":len(twins)-len(used)-len(eligible),
           "eligible_questions":len(eligible),"pairs":len(selected),"rows":len(data),
           "steps":sum(len(r["steps"]) for r in data.values()),"pool_sizes":dict(Counter(len(r["pool"]) for r in data.values())),
           "shared_step_ids_within_sample":sum(n>1 for n in count.values()),
           "pair_hops":dict(Counter(a["hop"] for a in assignment.values() if a["side"]=="X"))}
    return data,assignment,stats


def issue(root):
    data,links,meta=prepare()
    root.mkdir(parents=True,exist_ok=False)
    for folder in ("private","protocol","human"):
        (root/folder).mkdir()
    target=root/"private"/"key.json"
    with target.open("x") as f:
        print(pack(links),file=f)
    with (root/"protocol"/"sample.json").open("x") as f:
        print(pack(meta),file=f)
    for reader,side in READERS.items():
        dest=root/"human"/reader
        dest.mkdir(exist_ok=False)
        (dest/"cases").mkdir()
        keys=sorted([k for k in data if links[k]["side"]==side],key=lambda k:h("order",reader,k))
        for j,k in enumerate(keys,1):
            (dest/"cases"/f"{j:02d}.json").write_text(pack(data[k])+"\n")
        for name in ("measurement.py","protocol/reader.md","check.py"):
            shutil.copyfile(CODE/name,dest/Path(name).name)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description="Rebuild the predeclared sample into a new, empty destination.")
    parser.add_argument("--out",type=Path,required=True,help="A non-existent local study folder, outside source control.")
    issue(parser.parse_args().out)

