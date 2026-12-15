"""Standalone slot grammar and audit trail. Brackets locate role R. Braces insert whole values."""
from pathlib import Path
from datetime import datetime,timezone
import hashlib
import json
import re
import sys

PROMPTS={"q":"as","one":"a","two":"s"}
TEXTS={"link":"ac","fact":"scv","alt":"scv","no":"scv","foil":"scv"}
VARIANTS="ascv"
FIELDS=set(PROMPTS)|set(TEXTS)|set(VARIANTS)
SLOT=re.compile(r"\{([ascv])\}|\[([^\[\]{}]+)\]")


def need(ok,msg):
    if not ok:
        raise ValueError(msg)


def render(form,mapping):
    out={}
    last=0
    result=""
    for m in SLOT.finditer(form):
        result+=form[last:m.start()]
        name=m[1] or "r"
        value=m[2] if name=="r" else mapping[name]
        need(name not in out and value.strip()==value and value,"repeated or blank slot")
        out[name]=[len(result),len(result)+len(value)]
        result+=value
        last=m.end()
    return dict(out,text=result+form[last:])


def validate(row):
    need(type(row) is dict,"expected object")
    if set(row)=={"skip"}:
        need(type(row["skip"]) is str and row["skip"].strip(),"skip requires a reason")
        return
    need(set(row)==FIELDS,"use exactly "+str(sorted(FIELDS)))
    for name in VARIANTS:
        values=row[name]
        need(type(values) is list and len(values)==4,"four slot entries for "+name)
        need(all(type(t) is str and 2<=len(t)<=65 and t.strip()==t and
                 not re.search(r"[\[\]{}#\n]",t) for t in values),"bad slot literal "+name)
    flat=[v.casefold() for k in VARIANTS for v in row[k]]
    need(len(set(flat))==16,"duplicate literal across slots")
    for name,slots in {**PROMPTS,**TEXTS}.items():
        form=row[name]
        need(type(form) is str and 4<=len(form)<=250 and "\n" not in form,"bad template "+name)
        hidden=SLOT.sub("",form)
        need(not re.search(r"[\[\]{}]",hidden),"bad brackets "+name)
        need(re.findall("#[0-9]*",form)==(["#1"] if name=="two" else []),"dependency in "+name)
        text=render(form,{s:row[s][0] for s in VARIANTS})
        required=set(slots)|{"text"}|({"r"} if name in TEXTS else set())
        need(set(text)==required,f"wrong slots in {name}, expected {sorted(required)}")
    need(len({row[name].casefold() for name in ("fact","alt","foil","no")})==4,"duplicate template")
    need(re.search(r"\b(?:not|never|no)\b|n't",re.search(r"\[([^\]]+)\]",row["no"])[1],re.I),
         "include explicit denial within predicate brackets")


def parse(data,partial=False):
    items=json.loads(data)
    need(isinstance(items,list) and len(items)<=6 and (partial or len(items)==6),"six families")
    for i,k in enumerate(items,1):
        try:
            validate(k)
        except ValueError as exc:
            raise ValueError(f"row {i}: {exc}") from None
    return items


def save(path,data):
    with path.open("xb") as f:
        f.write(data)
    path.chmod(0o400)
    return hashlib.sha256(data).hexdigest()


def run(root,cmd):
    need(cmd in ("check","seal") and not (root/"sealed.json").exists(),"check or seal before lock")
    raw=(root/"work.json").read_bytes()
    h=root/"attempts"
    h.mkdir(exist_ok=True,mode=0o700)
    p=h/f"{1+len(list(h.glob('*.raw'))):03d}"
    m={"sha":save(p.with_suffix(".raw"),raw),"time":datetime.now(timezone.utc).isoformat(),"cmd":cmd}
    try:
        rows=parse(raw,partial=cmd=="check")
    except ValueError as exc:
        save(p.with_suffix(".json"),json.dumps(dict(m,error=str(exc))).encode())
        raise
    save(p.with_suffix(".json"),json.dumps(dict(m,n=len(rows))).encode())
    print("rows",len(rows))
    if cmd=="seal":
        print("SHA256",save(root/"sealed.json",raw))


if __name__=="__main__":
    try:
        run(Path(__file__).resolve().parent,sys.argv[1])
    except ValueError as exc:
        raise SystemExit(str(exc))
