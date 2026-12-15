"""Text-free, path-local labels. Research artifact for local verification only."""
from collections import Counter
from pathlib import Path
import os

from adjudicate import source, receive, chain, read, require
from recount import geometry


def page(alias,c,plan,r,detail,records):
    book={}
    keys={}
    for s,band in sorted(plan["bands"].items()):
        item=detail["seen"].get(s) if detail else None
        entry=dict(band=band,requested=s in plan["request"],grade=None,blind=None,
                   display=detail["available"][s] if detail else None,key=None)
        if item:
            token=item["key"]
            key=keys.setdefault(token,len(keys)+1) if token else None
            row=records[c["id"]+"/"+str(r)+"/"+s]
            claims=[v for x in row["steps"] for v in x["accepted"]]
            shown=sorted({loc[0] for claim in claims for loc in claim["refs"]})
            pinned=set()
            for claim in claims:
                p=claim["pins"]
                for loc in p["subject"]+p["relation"]+p["scope"]+[p["value"]]:
                    pinned.add(loc[0])
            require(pinned<=set(shown)<=set(s.split(",")),"unpaid source")
            entry.update(key=key,pinned=sorted(pinned),shown=shown,grade=item["exact"],
                         blind=item["semantic"],states=item["states"],votes=item["votes"],
                         marks=item["marks"],slots=len(row["steps"]))
        book[s]=entry
    atoms=[]
    for lo,hi,row in plan["atoms"]:
        seen={book[s]["key"] for s in row}-{None}
        atoms.append(dict(lo=lo,hi=hi,closed=lo==hi,active=row,keys=len(seen),
                          unknown=sum(book[s]["grade"] is None for s in row),
                          blind_unknown=sum(book[s]["blind"] is None for s in row)))
    return dict(context=alias,h=len(c["steps"]),r=r,inspected=len(c["pool"]),sets=plan["count"],
                atoms=atoms,candidates=book,geometry=geometry(plan["bands"]),
                decisions=detail["channels"] if detail else None)

def count_usage(docs):
    stats=Counter()
    for record in docs:
        seen=[v for v in record["candidates"].values() if v["grade"] is not None]
        stats["known"]+=len(seen)
        stats["unused_pins"]+=sum(record["r"]-len(v["pinned"]) for v in seen)
        stats["unused_display"]+=sum(record["r"]-len(v["shown"]) for v in seen)
        stats["sets_using_all"]+=sum(record["r"]==len(v["pinned"]) for v in seen)
        stats["no_assertions"]+=sum(not v["pinned"] for v in seen)
        stats["selected"]+=len(seen)*record["r"]
        shared=Counter(v["key"] for v in seen if v["key"])
        stats["groups_sharing_a_key"]+=sum(n>1 for n in shared.values())
        stats["sets_sharing_a_key"]+=sum(n for n in shared.values() if n>1)
        stats["shared_with_claims"]+=sum(n>1 and any(v["pinned"] for v in seen if v["key"]==k)
                                         for k,n in shared.items())
    return dict(stats)


def build(root,old):
    cases,_,tasks=source(root,old)
    records=receive(root,"read",cases,tasks)
    details=read(root/"private/certificates.json")
    plans=read(root/"private/score/paths.json")
    books=read(root/"private/registry.json")
    cnt=Counter()
    contexts=[]
    allpaths=[]
    for k,case in sorted(cases.items()):
        group="X" if k not in books else "Q" if books[k]["tier"]=="qualified" else "C"
        cnt[group]+=1
        alias=f"{group}{cnt[group]:02d}"
        pages=[page(alias,case,plan,int(r),details.get(k+"/"+r),records)
               for r,plan in sorted(plans[k]["budgets"].items())]
        contexts.append(dict(context=alias,coefficients=plans[k]["scores"],budgets=pages))
        allpaths.extend(pages)
    return dict(counts=cnt,contexts=sorted(contexts,key=lambda x:x["context"]),
                usage=count_usage(allpaths))


if __name__=="__main__":
    root=Path(os.environ["P516_MECHANISM"])
    output=build(root,Path(os.environ["P516_AGENT_STUDY"]))
    chain.write(root/"checks/pathbook.json",output)
    print(output["usage"])
