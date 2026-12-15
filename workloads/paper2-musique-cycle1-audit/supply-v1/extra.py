"""Training-only projections for IIRC and TimeQA. Private raw source, no downloaded code."""
from collections import Counter
from pathlib import Path
import io
import os
import json
import tarfile
import hashlib
from frames import save, pack, key
from public_sample import require

DIGESTS = {
    "time.train.json":"390b3a488f275b5fde62c966d336fca4c2233654c7b7cc9f7d8f47769f32d4e8",
    "iirc.train.json":"00a88b97dbbda56c32c620254eb7f0ac0a41507152c2de21f21164052ffcdaa5",
    "linked.tar.gz":"d239390a27ed3f4aa868afe126187e6d108990a7bcc2a3efb6cae5de917264c7",
}


def verified(root, file):
    path=root/"private"/file
    require(not path.is_symlink(), "must be private regular file")
    with path.open("rb") as inp:
        require(hashlib.file_digest(inp,"sha256").hexdigest()==DIGESTS[file], "unexpected input bytes")
    return path


def object_items(source, block=2**18):
    """Iterate a large JSON dictionary of string pairs with bounded buffering."""
    decoder = json.JSONDecoder()
    buf, pos = "",0

    def refill():
        nonlocal pos,buf
        more = source.read(block)
        if not more:
            return False
        buf, pos = buf[pos:]+more,0
        if len(buf)>2**25:
            raise ValueError("item too long")
        return True

    def token():
        nonlocal pos
        while True:
            while pos<len(buf) and buf[pos] in " \r\n\t":
                pos+=1
            if pos<len(buf):
                return buf[pos]
            if not refill():
                return None

    def string():
        nonlocal pos
        if token()!='"':
            raise ValueError("expected JSON string")
        while True:
            try:
                s,pos = decoder.raw_decode(buf,pos)
                return s
            except json.JSONDecodeError:
                if not refill():
                    raise ValueError("truncated string") from None

    require(token()=="{","expected object")
    pos+=1
    if token()!="}":
        while True:
            label = string()
            require(token()==":","expected colon")
            pos+=1
            yield label, string()
            c = token()
            if c=="}":
                break
            require(c==",","bad separator")
            pos+=1
    pos+=1
    require(token() is None,"trailing content")


def project_iirc(x):
    return dict(title=x["title"],text=x["text"],links=[l["target"] for l in x["links"]],
                questions=[q["question"] for q in x["questions"]])


def index_iirc(rows):
    def norm(x):
        return " ".join(x.casefold().split())
    freq = Counter(t for r in rows for t in set(l.casefold() for l in r["links"]))
    return dict(questions=sum(len(r["questions"]) for r in rows),
                distinct_questions=len({norm(q) for r in rows for q in r["questions"]}),
                main_rows=len(rows),titles=len({r["title"] for r in rows}),
                bodies=len({r["text"] for r in rows}),
                title_body=len({(r["title"],r["text"]) for r in rows}),
                link_targets=len(freq),multi_main_targets=sum(z>1 for z in freq.values()),
                most_anchors_per_target=max(freq.values(),default=0),
                cue_only=sum(bool(TIME.search(q)) for r in rows for q in r["questions"]))


import re
TIME = re.compile(r"\b(?:[12]\d{3}|in which year|the same year|when|before|after|during|while|at the time|first|last|former)\b",re.I)


def article_pairs(root):
    path = verified(root,"linked.tar.gz")
    with tarfile.open(path,"r:gz") as archive:
        member = archive.next()
        require(member.isfile() and member.name=="context_articles.json"
                and member.size==1151197025,"unexpected member")
        with io.TextIOWrapper(archive.extractfile(member),encoding="utf-8") as stream:
            yield from object_items(stream)


def link_counts(root,rows):
    needed = {t.casefold() for r in rows for t in r["links"]}
    n,covered = 0,Counter()
    output = root/"private/link_subset.jsonl"
    with output.open("x") as target:
        for page,article in article_pairs(root):
            n+=1
            if page.casefold() in needed:
                target.write(pack([page,article])+"\n")
                covered[page.casefold()]+=1
    return dict(all_article_keys=n, hit=len(covered), missing=len(needed-set(covered)),
                nonunique=sum(x>1 for x in covered.values()),
                all_links_covered=sum(all(t.casefold() in covered for t in r["links"]) for r in rows),
                hit_questions=sum(len(r["questions"]) for r in rows if any(
                    t.casefold() in covered for t in r["links"])))


def time_counts(rows):
    return dict(records=len(rows), unique_subject_links=len({x["link"] for x in rows}),
                unique_paragraph_lists=len({key(x["paras"]) for x in rows}),
                unique_literal_paragraphs=len({s for x in rows for s in x["paras"]}),
                property_counts=Counter(x["type"] for x in rows),
                time_entries=sum(len(x["questions"]) for x in rows),
                lengths=Counter(len(x["questions"]) for x in rows))


if __name__=="__main__":
    root=Path(os.environ["P516_SUPPLY"])
    q = [project_iirc(x) for x in json.loads(verified(root,"iirc.train.json").read_bytes())]
    m = index_iirc(q)
    t = time_counts(json.loads(verified(root,"time.train.json").read_bytes()))
    print("IIRC",m,flush=True)
    print("TimeQA",{k:v for k,v in t.items() if not isinstance(v,dict)},flush=True)
    a = link_counts(root,q)
    print("links", a)
    save(root/"checks/extra-counts.json",dict(inputs=DIGESTS,iirc=m,time=t,anchors=a))
