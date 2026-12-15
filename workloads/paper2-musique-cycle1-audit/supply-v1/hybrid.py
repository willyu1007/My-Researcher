"""Minimal HybridQA train projection and manifest-bound WikiTables source joins."""
from collections import Counter
from hashlib import file_digest,sha256
from pathlib import Path
import json
import os
import sys
import tarfile

import frames
from public_sample import require
from collect import audited

QUESTIONS="db22fda8c5951438fade3c69d75b350335ba93b3"
CORPUS="dc066e1a6d5281511d8b73a6107d5ad2824cc2b2"
PINS={"train.json":"b33aa73638959a2383e1e1638fd6abe87818b7379c7a42eac1621475d2d959e2",
      "sources.tar.gz":"df9a79f5080ec5372af6f4133f4cb95c9381c620fd9634b4d11808a069bc7036"}


def records(raw):
    out=[]
    for row in raw:
        t,q=row["table_id"],row["question"]
        require(type(t) is str and "/" not in t and t not in ("",".","..") and type(q) is str,
                "unsafe key or non-text question")
        out.append((t,q))
    return out


def checked(path,pin):
    require(not path.is_symlink() and path.is_file(),"invalid asset")
    with path.open("rb") as f:
        require(file_digest(f,"sha256").hexdigest()==pin,"unexpected source")


def archives(path,keys,prefix,pin):
    checked(path,pin)
    parts={k:{} for k in ("request_tok","tables_tok")}
    byfile={k+".json":k for k in keys}
    with tarfile.open(path,"r|gz",bufsize=2**18) as archive:
        for f in archive:
            s=f.name.split("/")
            if len(s)!=3 or s[0]!=prefix or s[1] not in parts or s[2] not in byfile:
                continue
            batch=parts[s[1]]
            k=byfile[s[2]]
            require(f.isfile() and f.size<=4*2**20 and k not in batch,"unexpected archive entry")
            batch[k]=json.load(archive.extractfile(f))
    return parts["request_tok"],parts["tables_tok"]


def load(root):
    base=root/"private/hybrid"
    checked(base/"train.json",PINS["train.json"])
    qs=records(json.loads((base/"train.json").read_bytes()))
    texts,tables=archives(base/"sources.tar.gz",{k for k,q in qs},
                          "WikiTables-WithLinks-"+CORPUS,PINS["sources.tar.gz"])
    return qs,texts,tables


def plain(t):
    return " ".join(t.casefold().split())


def digest(t):
    return sha256(plain(t).encode()).digest()


def links(table):
    return {v for row in [table["header"],*table["data"]] for t,s in row for v in s}


def table_stats(table,passages):
    h=table["header"]
    body=table["data"]
    paths=links(table)
    require(type(table["title"]) is str and type(h) is list and
            all(type(t) is str and type(urls) is list and all(type(x) is str for x in urls)
                for row in [h,*body] for t,urls in row),"source format")
    return dict(n=len(body),width=len(h),rectangular=all(len(row)==len(h) for row in body),
                links=len(paths),missing=sum(not passages.get(k) for k in paths),
                associated=len(passages),title=bool(plain(table["title"])),
                heading_names=len({plain(t) for t,s in h if plain(t)}))


def inventory(qs,texts,tables):
    names=Counter(k for k,q in qs)
    text_use=Counter()
    titles=Counter()
    articles=Counter()
    table_links=Counter()
    measurements={}
    for k in sorted(names.keys()&tables.keys()&texts.keys()):
        t=tables[k]
        p=texts[k]
        m=table_stats(t,p)
        titles[digest(t["title"])]+=1
        articles[digest(t["url"])]+=1
        used=links(t)
        table_links.update(set(map(digest,used)))
        text_use.update({digest(p[u]) for u in used if p.get(u)})
        measurements[k]=m
    dist={u:Counter(str(t[u]) for t in measurements.values()) for u in ("n","width","links","associated")}
    def quartiles(values):
        z=sorted(values)
        return [z[(len(z)-1)*i//100] for i in (0,10,25,50,75,90,100)]
    def exposure(incidence):
        return dict(resources=len(incidence),shared=sum(v>1 for v in incidence.values()),
                    appearances=sum(incidence.values()),maximum=max(incidence.values()))
    return dict(pins=PINS,questions=len(qs),surfaces=len({plain(q) for k,q in qs}),ids=len(names),
                question_counts=Counter(str(v) for v in names.values()),tables=len(tables),texts=len(texts),
                joined_tables=len(measurements),joined_questions=sum(names[k] for k in measurements),
                sizes={u:quartiles(t[u] for t in measurements.values()) for u in dist},distributions=dist,
                conformance=Counter(rectangular=sum(t["rectangular"] for t in measurements.values()),
                      full_passages=sum(not t["missing"] for t in measurements.values()),
                      all_headers=sum(t["heading_names"]==t["width"] for t in measurements.values()),
                      titled=sum(t["title"] for t in measurements.values())),
                titles=exposure(titles),pages=exposure(articles),links=exposure(table_links),
                body=exposure(text_use),questions_digest=frames.key(qs),summary_digest=frames.key(measurements))


if __name__=="__main__":
    root=Path(os.environ["P516_SUPPLY"])
    result=inventory(*load(root))
    audited(root/"checks/hybrid-inventory.json",result,sys.argv[1:]==["capture"])
    print({k:v for k,v in result.items() if not k.endswith("digest")
           and k not in ("pins","question_counts","distributions")})
