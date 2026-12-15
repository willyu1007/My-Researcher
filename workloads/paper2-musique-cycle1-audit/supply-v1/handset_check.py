"""Verify the released routing and score controls without producing reader outcomes."""
from hashlib import sha256
from pathlib import Path
import json,os,sys

from public_sample import require,sha
from collect import audited
import handset as h


def audit(root,name):
    _,m,n,_=h.SETS[name]
    d,x,k,panels=h.prepare(root,name)
    payload=(d/"requests.jsonl").read_bytes()
    positions={}
    offset=0
    for line,row in zip(payload.splitlines(keepends=True),x,strict=True):
        positions[row["id"]]=h.CELL.pack(offset,len(line),sha256(line).digest())
        offset+=len(line)
    keys={t["id"]:t for t in k}
    require(set(positions)==set(keys) and offset==len(payload),"asset linkage")
    ids={t:h.coordinates(name,key)[0] for t,key in keys.items()}
    cells=bytearray()
    acc=sha256()
    seen=set()
    for p,rows in enumerate(panels):
        require(len({ids[z] for z in rows})==n,"panel duplicate")
        for slot,i in enumerate(rows):
            require(i not in seen,"duplicate")
            seen.add(i)
            cells+=positions[i]
            x0,x1,digest=h.CELL.unpack(positions[i])
            line=payload[x0:x0+x1]
            row=h.bp.line(line)
            require(row["id"]==i and sha256(line).digest()==digest,"wrong data")
            form=h.form(row)
            require(form["input"]==row["input"] and set(form)=={"input","answer_schema"},"form")
            schema=form["answer_schema"]["oneOf"]
            require(schema[0]=={"type":"null"} and schema[1]["items"]["enum"]==sorted(row["input"]["records"])
                    and schema[1]["minItems"]==schema[1]["maxItems"]==2,"shape")
            printable=json.dumps(form,ensure_ascii=False,sort_keys=True).encode()+b"\n"
            require(i.encode() not in printable,"identifier leak")
            acc.update(printable)
    require(seen==set(keys),"lost view")
    controls={}
    for tag in ("exact","absent","abstain","shape"):
        def choice(z):
            if tag=="exact": return keys[z]["ref"]
            if tag=="abstain": return None
            return ["r2"]
        inputs=() if tag=="absent" else (json.dumps(dict(panel=p,slot=j,choice=choice(z))) for
                      p,part in enumerate(panels) for j,z in enumerate(part))
        routed=h.route(panels,inputs)
        result=h.score(name,x,k,routed)
        sides=[result["original"],result["swapped"]] if name=="places" else result["worlds"]
        require(sum(side[tag] for side in sides)==m*n and all(side["cases"]==side[tag] for side in sides),
                "unmatched fixture")
        controls[tag]=sum(side[tag] for side in sides)
    return bytes(cells),dict(index=sha(cells),panels=m,slots=n,forms=m*n,content=acc.hexdigest(),controls=controls)


def run(root,record):
    path=root/"private/handset"
    if record: path.mkdir(mode=0o700)
    pins={}
    for name in h.SETS:
        data,report=audit(root,name)
        f=path/(name+".bin")
        if record:
            with f.open("xb") as fp: fp.write(data)
            f.chmod(0o400)
        require(f.read_bytes()==data,"schedule change")
        pins[name]=report
        print(name,report["controls"],flush=True)
    pins["code"]={f:sha(Path(f).read_bytes()) for f in ("handset.py","handset_check.py","bound_pair.py","column_scores.py")}
    audited(root/"checks/handset.json",pins,record)
    for name in h.SETS:
        digest=sha256()
        for i,j in [(0,0),(h.SETS[name][1]-1,h.SETS[name][2]-1)]:
            digest.update(json.dumps(h.read_at(root,name,i,j),sort_keys=True).encode())
        print("Boundary forms",name,digest.hexdigest(),flush=True)


if __name__=="__main__":
    require(sys.argv[1:] in (["record"],["check"]),"mode")
    run(Path(os.environ["P516_SUPPLY"]),sys.argv[1:]==["record"])
