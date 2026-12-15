"""Build small canonical linked-source pools from the eligible unedited IIRC questions only."""
from html.parser import HTMLParser
from collections import Counter
from pathlib import Path
from math import log,fsum
import hashlib
import os
import json
import re
import sys

from public_sample import require,sha
from collect import read,audited
import iirc_frame
import mapping
from reading import terms,SAFETY
from frames import key


class Visible(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.chars=[]
        self.off=0

    def handle_starttag(self,tag,attrs):
        if tag in ("script","style","ref"):
            self.off+=1
        if tag in ("br","li","p"):
            self.chars.append(" ")

    def handle_endtag(self,tag):
        if tag in ("script","style","ref"):
            self.off=max(0,self.off-1)

    def handle_data(self,data):
        if not self.off:
            self.chars.append(data)


def plain(line):
    parser=Visible()
    parser.feed(line)
    parser.close()
    return " ".join("".join(parser.chars).split())


def choose_passages(rows):
    """First four are pure ranking after de-duplication. Remaining slots cover sources first."""
    ordered=sorted(rows,key=lambda v:(-v["score"],v["title"],v["index"],v["body"]))
    used,selected,seen,backup=set(),[],set(),[]
    for r in ordered:
        if r["body"] in seen:
            continue
        seen.add(r["body"])
        if len(selected)<4 or r["title"] not in used:
            selected.append(r)
            used.add(r["title"])
        else:
            backup.append(r)
    return (selected+backup)[:19]


def rank(row,items):
    query=Counter(terms(row["question"]+" "+row["question"]+" "+
                       re.sub(r"#\d+","", " ".join(row["steps"]))+" "+row["title"]))
    vocab=[set(terms(v["title"]+" "+v["body"])) for v in items]
    full=Counter(w for bag in vocab for w in bag)
    for item,words in zip(items,vocab,strict=True):
        score=fsum(min(query[w],4)*log((len(items)+1)/(full[w]+.5)) for w in sorted(words&query.keys()))
        title=fsum(min(query[w],3) for w in sorted(set(terms(item["title"]))&query.keys()))
        item["score"]=round(score+1.3*title+1.5/(1+item["index"]),12)


def candidates(todo,mains,pages):
    cases,logs={},{}
    for k,row in todo.items():
        main=mains[row["i"]]
        require(main["title"]==row["title"] and row["question"] in main["questions"],"wrong anchor")
        n_lines=0
        stats=Counter()
        pool={"d01":dict(title=main["title"],body=main["text"])}
        items=[]
        for ref in sorted({t.casefold() for t in main["links"]}):
            if ref not in pages:
                stats["missing_targets"]+=1
                continue
            title,article=pages[ref]
            require(title.casefold()==ref,"wrong external index")
            stats["scanned_pages"]+=1
            for idx,raw in enumerate(article.splitlines()):
                n_lines+=1
                if len(raw)<60:
                    continue
                body=plain(raw)
                if not 60<=len(body)<=1800 or body==main["text"] or not title.strip():
                    continue
                if SAFETY.search(title+" "+body):
                    stats["withheld_lines"]+=1
                    continue
                items.append(dict(body=body,title=title,index=idx,sha=sha(raw.encode())))
        rank(row,items)
        selected=choose_passages(items)
        links={}
        for i,r in enumerate(selected,2):
            p=f"d{i:02}"
            pool[p]=dict(title=r["title"],body=r["body"])
            links[p]=dict(source_digest=r["sha"],line=r["index"],lexical=r["score"])
        cases[k]=dict(id=k,question=row["question"],steps=row["steps"],pool=pool)
        logs[k]=dict(stats,scanned_lines=n_lines,candidates=len(items),selected=links)
    return cases,logs


def build(root,capture=False):
    kept=mapping.kept(root)
    mains=iirc_frame.pages(root)
    wanted={t.casefold() for v in kept.values() for t in mains[v["i"]]["links"]}
    pages={}
    digest=hashlib.sha256()
    with (root/"private/link_subset.jsonl").open("rb") as f:
        for line in f:
            digest.update(line)
            title,text=json.loads(line)
            if title.casefold() in wanted:
                require(title.casefold() not in pages,"ambiguous link")
                pages[title.casefold()]=(title,text)
    require(digest.hexdigest()==read(root/"checks/iirc-draw.json")["projected_links"],"article drift")
    cases,meta=candidates(kept,mains,pages)
    base=root/"private/iirc"
    totals=Counter()
    for d in meta.values():
        totals.update({k:v for k,v in d.items() if k!="selected"})
    stats=dict(flow=totals,contexts=len(cases),sizes=Counter(len(v["pool"]) for v in cases.values()),
               pool=key(cases),retrieval=key(meta),source_code=sha(Path(__file__).read_bytes()))
    audited(base/"canonical.json",cases,capture)
    audited(base/"retrieval.json",meta,capture)
    audited(root/"checks/iirc-pool.json",stats,capture)
    return cases,stats


if __name__=="__main__":
    print(build(Path(os.environ["P516_SUPPLY"]),sys.argv[1:]==["capture"])[1])
