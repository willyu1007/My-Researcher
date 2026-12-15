"""Create a target-free index of a pinned public TRAIN release. Never follows external links."""
from hashlib import sha256
import json
import os
from pathlib import Path

FILENAME = "musique_full_v1.0_train.jsonl"
PIN = "b1cd998f7e0e2838d6fda024e4ad1eb0e7fc3edefdadb0bd9b5b10b0907f2034"
REVISION = "22873a405dd809893b22ada0b499299fb612d2df"


def project(row):
    return {
        "id": row["id"],
        "question": row["question"],
        "steps": [[s["id"], s["question"]] for s in row["question_decomposition"]],
        "pool": [[p["title"], p["paragraph_text"]] for p in row["paragraphs"]],
    }


def read_train(root):
    path = root / "private" / FILENAME
    if path.is_symlink() or not path.is_file():
        raise ValueError("Expected local training snapshot")
    with path.open("rb") as source:
        from hashlib import file_digest
        if file_digest(source, "sha256").hexdigest() != PIN:
            raise ValueError("Train snapshot digest mismatch")
        source.seek(0)
        for line in source:
            yield project(json.loads(line))


def pack(obj):
    return json.dumps(obj, sort_keys=True, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def key(*parts):
    return sha256(pack(parts).encode()).hexdigest()


def identities(rows):
    """Pair by source identity. Do not expose native IDs in any task."""
    waiting, done = {}, set()
    for r in rows:
        slot = r["id"]
        if slot in done:
            raise ValueError("duplicate identity")
        if slot in waiting:
            first = waiting.pop(slot)
            if (first["steps"] != r["steps"] or first["question"] != r["question"]):
                raise ValueError("inconsistent question identity")
            done.add(slot)
            yield first, r
        else:
            waiting[slot] = r
    if waiting:
        raise ValueError("unpaired identity")


def tokens(pair, mode):
    first = pair[0]
    yield ("q", " ".join(first["question"].casefold().split()))
    if mode in ("steps", "both"):
        for sid, _ in first["steps"]:
            yield "s", sid
    if mode in ("text", "both"):
        for row in pair:
            for title, body in row["pool"]:
                yield "d", key(title, body)


def component_counts(pairs, mode):
    from collections import Counter
    parent = {}
    sizes = {}
    first = {}

    def root(i):
        while i != parent[i]:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for i, pair in enumerate(pairs):
        parent[i] = i
        sizes[i] = 1
        for value in tokens(pair, mode):
            a, b = root(i), root(first.setdefault(value, i))
            if a == b:
                continue
            if sizes[a] < sizes[b]:
                a, b = b, a
            parent[b] = a
            sizes[a] += sizes.pop(b)
    return dict(n=len(parent), clusters=len(sizes), largest=max(sizes.values(), default=0),
                sizes=dict(sorted(Counter(sizes.values()).items())))


def all_pairs(root):
    return list(identities(read_train(root)))


def inventory(pairs):
    from collections import Counter
    seen = Counter(x for pair in pairs for x in set(tokens(pair, "both")))
    return {
        "ids": len(pairs),
        "hops": dict(Counter(len(x["steps"]) for x,_ in pairs)),
        "passages_per_context": dict(Counter(len(x["pool"]) for pair in pairs for x in pair)),
        "question_texts": sum(kind=="q" for kind,_ in seen),
        "unique_steps": sum(kind=="s" for kind,_ in seen),
        "unique_title_body": sum(kind=="d" for kind,_ in seen),
        "duplicate_ids_per_key": {k: dict(sorted(Counter(freq for (kind,_),freq in seen.items()
                                                       if kind==k).items())) for k in ("q","s","d")},
        "components": {mode: component_counts(pairs, mode) for mode in ("steps","text","both")},
    }


def save(path, obj):
    with path.open("x", encoding="utf-8") as f:
        f.write(json.dumps(obj, ensure_ascii=False, allow_nan=False, indent=2) + "\n")


if __name__ == "__main__":
    root = Path(os.environ["P516_SUPPLY"])
    result = inventory(all_pairs(root))
    save(root / "checks/inventory.json", {"sha256": PIN, **result})
    for name, item in result.items():
        if name == "components":
            print({k:(v["clusters"],v["largest"]) for k,v in item.items()})
        elif name != "duplicate_ids_per_key":
            print(name,item)
