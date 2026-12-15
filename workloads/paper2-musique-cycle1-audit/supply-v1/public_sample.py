"""Draw from the packing once. Materialize blinded packets, leaving the old study read-only."""
from pathlib import Path
from random import Random
from datetime import datetime, timezone
from hashlib import sha256
import copy
import json
import os
import re

import frames
import certify

HERE = Path(__file__).resolve().parent
READER = HERE.parent / "code-v2/agent-review/reader.py"
KEEPERS = {"amber":51615013,"birch":51615014}
HINT = re.compile(
    r"\b(?:[12]\d{3}|\d+(?:st|nd|rd|th)|first|second|third|last|earliest|latest|oldest|"
    r"newest|youngest|current|former|original|modern|previous|next|final|initial|before|after|"
    r"during|between|since|until|prior|while|following|served|as|role|version|season|edition|"
    r"series|year|decade|century|term|era)\b", re.I)


def stamp():
    return datetime.now(timezone.utc).isoformat()


def sha(data):
    return sha256(data).hexdigest()


def detect(row):
    return any(HINT.search(t) for t in [row["question"],*[t for _,t in row["steps"]]])


def draw(pairs, packing):
    if len(set(packing))!=len(packing):
        raise ValueError("repeated pair")
    out, stats = {}, {}
    for label, seed, flag in (("cue",51615011,True),("other",51615012,False)):
        eligible = sorted(i for i in packing if detect(pairs[i][0]) == flag)
        n = min(40,len(eligible))
        stats[label] = dict(N=len(eligible), n=n, seed=seed, inclusion=[n,len(eligible)])
        for i in Random(seed).sample(eligible,n):
            out[i] = label
    return out, stats


def canonical(pairs, selected):
    cases = {}
    for i in selected:
        for side,row in enumerate(pairs[i]):
            tag = f"{i:05d}.{side}"
            cases[tag] = dict(id=tag, question=row["question"], steps=[s for _,s in row["steps"]],
                              pool={f"d{k:02d}":dict(title=a,body=b)
                                    for k,(a,b) in enumerate(row["pool"],1)})
    return cases


def remap(row, name, names):
    def walk(obj):
        if isinstance(obj, list):
            if (len(obj)==5 and isinstance(obj[0],str) and obj[1] in ("body","title")
                    and type(obj[2]) is int):
                return [names[obj[0]], *obj[1:]]
            return [walk(x) for x in obj]
        if isinstance(obj,dict):
            return {k:walk(v) for k,v in obj.items() if k!="pool"}
        return obj
    result = dict(walk(row), id=name)
    if "pool" in row:
        result["pool"] = {names[k]:copy.deepcopy(v) for k,v in row["pool"].items()}
    return result


def packets(cases, seed, cap=10):
    rng = Random(seed)
    ids = sorted({name.split(".")[0] for name in cases})
    rng.shuffle(ids)
    book, lookup = [], {}
    for start in range(0,len(ids),cap):
        twin = [[],[]]
        for pair in ids[start:start+cap]:
            order = [0,1]
            rng.shuffle(order)
            for batch,side in enumerate(order):
                k = pair + "." + str(side)
                c = cases[k]
                names = sorted(c["pool"])
                rng.shuffle(names)
                to_source = {f"p{i:02d}":name for i,name in enumerate(names,1)}
                alias = f"{rng.getrandbits(96):024x}"
                lookup[alias] = dict(k=k, names=to_source)
                view = remap(c,alias,{v:t for t,v in to_source.items()})
                view["pool"] = {p:view["pool"][p] for p in sorted(view["pool"])}
                twin[batch].append(view)
        for group in twin:
            rng.shuffle(group)
            book.append(group)
    rng.shuffle(book)
    return book,lookup


def require(ok, why):
    if not ok:
        raise ValueError(why)


def inspect_book(cases, book, lookup):
    seen = set()
    for batch in book:
        keys, texts = set(), set()
        require(1<=len(batch)<=10, "size")
        for view in batch:
            require(set(view)=={"id","question","steps","pool"},"unsafe columns")
            mapping = lookup[view["id"]]
            k = mapping["k"]
            pair = k.split(".")[0]
            require(k not in seen and pair not in keys, "case or twin repeated")
            keys.add(pair)
            seen.add(k)
            require(all(set(v)=={"title","body"} for v in view["pool"].values()),"unsafe text")
            shared = {(v["title"],v["body"]) for v in view["pool"].values()}
            require(texts.isdisjoint(shared), "passage reused across cases in one packet")
            texts.update(shared)
            require(remap(view,k,mapping["names"])==cases[k], "case roundtrip failed")
    require(len(lookup)==len(seen) and seen==set(cases), "incomplete masking")


def write_once(path, data):
    with path.open("xb") as stream:
        stream.write(data)
    path.chmod(0o400)
    return sha(data)


def as_bytes(item):
    return (json.dumps(item, ensure_ascii=False, allow_nan=False, indent=2)+"\n").encode()


def build(root):
    cert = json.loads((root/"checks/packing-both-0.json").read_text())
    pairs = frames.all_pairs(root)
    require(cert["policy"]=="both" and certify.inspect(certify.rebuild(pairs,"both"),cert)==(692,991),
            "unrecognized baseline")
    selected, counts = draw(pairs,cert["selected"])
    cases = canonical(pairs,selected)
    keys = set()
    for i in selected:
        row = set(frames.tokens(pairs[i],"both"))
        require(not (row & keys),"overlap in draw")
        keys.update(row)
    return cases, dict(strata=counts, ordered_draw=list(selected.items()), blind_hash=frames.key(cases))


def issue(root):
    cases, log = build(root)
    metadata = dict(time=stamp(), files={}, roles={})
    for path in (root/"protocol/registrations.md",root/"protocol/instructions.md",Path(__file__),READER,
                 root/"checks/packing-both-0.json"):
        metadata["files"][path.name] = sha(path.read_bytes())
    base = root/"private/public"
    base.mkdir(mode=0o700)
    metadata["draw"] = write_once(base/"draw.json",as_bytes(log))
    metadata["strata"] = log["strata"]
    metadata["canonical"] = write_once(base/"canonical.json",as_bytes(cases))
    for role,seed in KEEPERS.items():
        book, lookup = packets(cases,seed)
        inspect_book(cases,book,lookup)
        inputs = {}
        mapping = write_once(base/f"{role}.json",as_bytes(lookup))
        for i,batch in enumerate(book, 1):
            packet = role[0]+f"{i:02}"
            p = base / packet
            p.mkdir(mode=0o700)
            inputs[packet] = {file:write_once(p/file, data) for file,data in {
                "instructions.md":(root/"protocol/instructions.md").read_bytes(),
                "cases.json":as_bytes(batch), "reader.py":READER.read_bytes()}.items()}
        metadata["roles"][role] = dict(inputs=inputs, mapping=mapping, seed=seed)
    metadata["ready"] = stamp()
    frames.save(root/"checks/issue-public.json",metadata)
    print(log["strata"], len(cases), len(metadata["roles"]["amber"]["inputs"]))


if __name__ == "__main__":
    issue(Path(os.environ["P516_SUPPLY"]))
