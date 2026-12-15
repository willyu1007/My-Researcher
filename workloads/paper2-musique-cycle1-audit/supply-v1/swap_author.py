"""Mechanical intake for matched event requests. Never proposes a substantive example."""
from pathlib import Path
import sys
import re
import json
from datetime import datetime,timezone
from author import require,clean,proof,encoded,save


def parse(docs,raw,partial=False):
    values=json.loads(raw)
    require(type(values) is list and len(values)<=len(docs) and (partial or len(values)==len(docs)),
            "need an array of the correct length")
    out=[]
    for n,(d,x) in enumerate(zip(docs,values),1):
        try:
            require(type(x) is dict,"expected an object")
            if set(x)=={"skip"}:
                clean(x["skip"])
                out.append(dict(id=d["id"],skip=x["skip"]))
                continue
            require(set(x)=={"items","target","why"} and type(x["items"]) is list and
                    len(x["items"]) in (2,3),"need items (two or three), target and why")
            clean(x["why"])
            texts=[clean(x["target"])]
            require(re.findall(r"#\d*",texts[0])==["#1"],"target must have one #1")
            answers=[]
            for r in x["items"]:
                require(type(r) is dict and set(r)=={"q","bridge","a","b"},"wrong item fields")
                a,b=proof(d,r["a"],"a"),proof(d,r["b"],"b")
                require(a["year"][4]==b["year"][4] and a["quote"][0]!=b["quote"][0],
                        "bridge and target require equal year in different paragraphs")
                u,v=clean(r["q"]),clean(r["bridge"])
                require("#" not in u+v,"step reference belongs in target")
                answers.append(dict(question=r["q"],steps=[r["bridge"],x["target"]],a=a,b=b))
                texts.extend([u,v])
            for key in ("year","value"):
                keys=[clean(z["b"][key][4]) for z in answers]
                require(len(set(keys))==len(keys),"repeated "+key)
                for v in keys:
                    require(not any(re.search(r"(?<!\w)"+re.escape(v)+r"(?!\w)",s) for s in texts),
                            key+" in question/step")
            require(len(set(texts[1::2]))==len(answers)==len(set(texts[2::2])),"requests must differ")
            out.append(dict(id=d["id"],requests=answers,why=x["why"]))
        except ValueError as exc:
            raise ValueError(f"row {n}: {exc}") from None
    return out


def run(root,args):
    docs=json.loads((root/"articles.json").read_bytes())
    if args and args[0]=="show":
        require(len(args)>1,"show N [N ...]")
        for n in map(int,args[1:]):
            require(1<=n<=len(docs),"unknown row")
            r=docs[n-1]
            print("Row",n,"of",len(docs),r["title"],"|",r["category"])
            for i,body in enumerate(r["pool"],1):
                print(i,"|",body)
        return
    require(args in (["check"],["seal"]) and not (root/"sealed.json").exists(),"already sealed or unknown action")
    raw=(root/"work.json").read_bytes()
    history=root/"attempts"
    history.mkdir(mode=0o700,exist_ok=True)
    origin=history/f"{1+len(list(history.glob('*.raw'))):03d}"
    meta=dict(stamp=datetime.now(timezone.utc).isoformat(),operation=args[0],
              digest=save(origin.with_suffix(".raw"),raw))
    try:
        items=parse(docs,raw,partial=args[0]=="check")
    except ValueError as exc:
        save(origin.with_suffix(".json"),encoded(dict(meta,error=str(exc))))
        raise
    save(origin.with_suffix(".json"),encoded(dict(meta,rows=len(items))))
    print("rows",len(items),"of",len(docs))
    if args[0]=="seal":
        print("SHA256",save(root/"sealed.json",encoded(items)))


if __name__=="__main__":
    try:
        run(Path(__file__).resolve().parent,sys.argv[1:])
    except ValueError as e:
        raise SystemExit(str(e))
