"""Question-only construction on unedited public evidence. No use of answer tuples."""
from collections import Counter
import os
from pathlib import Path
import json
from random import Random
import author
import extra
import frames
from public_sample import HERE,as_bytes,write_once,require,sha,stamp
from reading import SAFETY

TYPES = {"P54":"sports team membership","P39":"public office held",
         "P69":"education at a school / college / university","P108":"employment by an organization"}


def section(r):
    title,*raw=r["paras"]
    bodies = list(dict.fromkeys(v for v in raw if 60<=len(v)<=1800 and v.strip()))
    take = sorted(range(len(bodies)),key=lambda i:(int(i!=0),-len(author.years(bodies[i])),i))[:20]
    pool = [bodies[i] for i in sorted(take)]
    if (len(pool)<3 or not title.strip() or sum(bool(author.years(t)) for t in pool)<2
            or len(set().union(*(author.years(t) for t in pool)))<3):
        return None
    if any(SAFETY.search(t) for t in [title,*pool]):
        return None
    return dict(title=title,category=TYPES[r["type"]],pool=pool)


def choose(rows):
    used,selected,totals=set(),[],{}
    for j,t in enumerate(TYPES):
        positions=[i for i,r in enumerate(rows) if r["type"]==t]
        rng=Random(51615101+j)
        rng.shuffle(positions)
        stats=Counter(released=len(positions))
        for i in positions:
            ready=section(rows[i])
            if not ready:
                continue
            stats["eligible_by_format"]+=1
            if stats["selected"]==24:
                continue
            resource={("link",rows[i]["link"].casefold()),("title",ready["title"].casefold())}
            resource.update(("body",x) for x in ready["pool"])
            if not resource.isdisjoint(used):
                stats["duplicate_before_full"]+=1
                continue
            used.update(resource)
            selected.append((i,t,ready))
            stats["selected"]+=1
        totals[t]=dict(stats)
    rng=Random(51615105)
    rng.shuffle(selected)
    return [(i,t,dict(ready,id=f"{rng.getrandbits(96):024x}")) for i,t,ready in selected],totals


def material(root):
    path=extra.verified(root,"time.train.json")
    return choose(json.loads(path.read_bytes()))


def issue(root):
    selected,stats=material(root)
    base=root/"private/grounded"
    base.mkdir(mode=0o700)
    index={d["id"]:dict(pos=i,category=t) for i,t,d in selected}
    require(len(index)==len(selected),"alias collision")
    mapping=write_once(base/"lookup.json",as_bytes(index))
    files=[root/"protocol/grounded.md",root/"protocol/author.md",Path(__file__),Path(author.__file__),
           HERE/"reading.py",HERE/"extra.py"]
    log=dict(stats=stats,mapping=mapping,files={p.name:sha(p.read_bytes()) for p in files},packets={})
    for start in range(0,len(selected),8):
        docs=[d for _,_,d in selected[start:start+8]]
        name=f"g{start//8+1:02d}"
        p=base/name
        p.mkdir(mode=0o700)
        pins = {n:write_once(p/n,content) for n,content in {
            "articles.json":as_bytes(docs), "instructions.md":(root/"protocol/author.md").read_bytes(),
            "author.py":Path(author.__file__).read_bytes()}.items()}
        log["packets"][name]=pins
    frames.save(root/"checks/issue-grounded.json",dict(**log,ready=stamp()))
    print(stats,len(index),len(log["packets"]))


if __name__=="__main__":
    issue(Path(os.environ["P516_SUPPLY"]))
