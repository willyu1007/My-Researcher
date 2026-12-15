"""Export one blind input or score route-tagged submissions. Standard library, no model calls."""
from pathlib import Path
from random import Random
from hashlib import sha256
import argparse,json,os,struct
import bound_pair as bp
import column_scores as cs
from bound_pair import require

SETS={"places":("paired-ledgers",8,9150,51618200),
      "one":("question-ledgers",4,11579,51618201),
      "two":("predicate-ledgers",4,736,51618202)}
CELL=struct.Struct(">QI32s")
IDS=[f"r{x}" for x in range(1,7)]


def coordinates(name,row):
    if name!="places":
        return row["source"],row["world"]
    return row["display"],2*row["z"]+int(row["flip"])


def order(name,keys):
    _,m,_,seed=SETS[name]
    rng=Random(seed)
    groups={}
    used=set()
    for k in keys:
        g,j=coordinates(name,k)
        row=groups.setdefault(g,{})
        require(j not in row and k["id"] not in used,"duplicate view")
        row[j]=k["id"]
        used.add(k["id"])
    panels=[[] for _ in range(m)]
    for group in sorted(groups):
        row=groups[group]
        require(set(row)==set(range(m)),"incomplete family")
        views=[row[j] for j in range(m)]
        rng.shuffle(views)
        for p,v in zip(panels,views,strict=True):p.append(v)
    for part in panels:rng.shuffle(part)
    return panels


def form(entry):
    x=entry["input"]
    require(sorted(x["records"])==IDS,"six IDs")
    return dict(input=x,answer_schema=dict(oneOf=[dict(type="null"),
           dict(type="array",minItems=2,maxItems=2,items=dict(type="string",enum=IDS))]))


def route(panels,lines):
    data={}
    for line in lines:
        row=bp.line(line)
        require(type(row)==dict and set(row)=={"panel","slot","choice"},"routing fields")
        p,j=row["panel"],row["slot"]
        require(type(p) is type(j) is int and 0<=p<len(panels) and 0<=j<len(panels[p]),"invalid position")
        token=panels[p][j]
        require(token not in data,"duplicate response")
        data[token]=row["choice"]
    return data


def prepare(root,name):
    folder,m,n,_=SETS[name]
    data=root/"private"/folder
    x,k=bp.verified(data)
    require(len(x)==len(k)==m*n,"wrong size")
    panels=order(name,k)
    require(len(panels)==m and all(len(p)==n for p in panels),"panel size")
    return data,x,k,panels


def read_at(root,name,p,j):
    source,m,n,_=SETS[name]
    require(type(p) is type(j) is int and 0<=p<m and 0<=j<n,"invalid slot")
    index=(root/"private/handset"/(name+".bin")).read_bytes()
    meta=bp.line((root/"checks/handset.json").read_bytes())[name]
    require(len(index)==m*n*CELL.size and sha256(index).hexdigest()==meta["index"],"changed routing")
    offset,length,digest=CELL.unpack_from(index,(p*n+j)*CELL.size)
    with (root/"private"/source/"requests.jsonl").open("rb") as f:
        f.seek(offset)
        row=f.read(length)
    require(sha256(row).digest()==digest,"changed input")
    return form(bp.line(row))


def score(name,x,k,responses):
    return bp.report(x,k,responses) if name=="places" else cs.score(x,k,responses)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("name",choices=list(SETS))
    parser.add_argument("--root",type=Path,default=os.environ.get("P516_SUPPLY"))
    command=parser.add_mutually_exclusive_group(required=True)
    command.add_argument("--show",type=int,nargs=2,metavar=("PANEL","SLOT"))
    command.add_argument("--score",type=Path,metavar="RETURNS.jsonl")
    a=parser.parse_args()
    require(a.root is not None,"specify --root or P516_SUPPLY")
    if a.show is not None: result=read_at(a.root,a.name,*a.show)
    else:
        _,x,k,panels=prepare(a.root,a.name)
        with a.score.open("rb") as f:
            result=score(a.name,x,k,route(panels,f))
    print(json.dumps(result,sort_keys=True,ensure_ascii=False))


if __name__=="__main__": main()
