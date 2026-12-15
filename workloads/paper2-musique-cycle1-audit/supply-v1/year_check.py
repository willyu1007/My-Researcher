"""Verify every selected year and answer against independent string-level source reads."""
from collections import Counter
from pathlib import Path
import gzip,json,re,os,sys
from hashlib import file_digest

from collect import read,audited
from public_sample import require
import frames,hotpot,queries
from reading import SAFETY

LOCK="98d28f9a604eb0dad6f76fd54e26c225f3866111097feff4ed52d6968a282b08"


def key(s):
    return "".join(ch for ch in s.casefold() if ch.isalnum())


def parse(src):
    require(src.startswith("<Tr>") and src.endswith("</Tr>"),"row marks")
    rest=src[4:-5].strip()
    out=[]
    while rest:
        tag=rest[:4]
        require(tag in ("<Th>","<Td>"),"not a plain cell")
        term="</"+tag[1:]
        raw,end,rest=rest[4:].partition(term)
        require(end and "<" not in raw and ">" not in raw,"cell markup")
        out.append(raw.strip())
        rest=rest.lstrip()
    return out


def reachable(printed,word,hidden=()):
    choices=[i for i,v in printed.items() if key(word)==key(v) and i not in hidden]
    require(len(choices)<=1,"ambiguous year")
    if not choices:
        return [None,None]
    y=choices[0]
    return [y,None if y+1 in hidden else printed.get(y+1)]


def task_checks(printed):
    years=sorted(printed)
    require(4<=len(years)<=20 and len(set(map(key,printed.values())))==len(years),"bad years or cues")
    for i,y in enumerate(years[:-1]):
        word=printed[y]
        require(years[i+1]==y+1 and 1500<=y<2025,"out of order")
        require(reachable(printed,word)==[y,printed[y+1]],"answer drift")
        require(reachable(printed,word,{y})==[None,None],"missing bridge")
        require(reachable(printed,word,{y+1})==[y,None],"missing target")
        other=years[(i+2)%len(years)]
        require(reachable(printed,word,{other})==[y,printed[y+1]],"unnecessary row")
    return dict(steps=2*(len(years)-1),years=len(years),private=len(years)//2,
                deletions=3*(len(years)-1),overlap=len(years)-1)


def verify(item,raw):
    a,b=item["start"],item["end"]
    table=raw[a:b]
    site=raw.split("<H1>",1)[0].strip()
    require(site.endswith((" - wikipedia"," - Wikipedia")) and site[:-12].strip()==item["title"],"heading")
    require(hotpot.compact("table",table)==item["table"] and table.startswith("<Table>")
            and table.endswith("</Table>"),"wrong source")
    pos=7
    blocks=[]
    while True:
        left=table.find("<Tr>",pos)
        if left<0:
            break
        right=table.index("</Tr>",left)+5
        blocks.append((a+left,a+right,table[left:right]))
        pos=right
    locators={v:i for i,v in enumerate(blocks)}
    data=list(map(parse,[r[-1] for r in blocks]))
    def locate(r):
        p=r["start"],r["end"],r["raw"]
        require(p in locators and raw[p[0]:p[1]]==p[2] and not SAFETY.search(p[2]),"invalid source span")
        return locators[p]
    col,j=item["col"],item["year"]
    require(locate(item["header"])==0 and data[0][col]==item["field"] and
            data[0][j].casefold() in ("year","season") and
            sum(key(h)==key(item["field"]) for h in data[0])==1,"column drift")
    x=Counter(key(r[col]) for r in data[1:])
    y=Counter(r[j] for r in data[1:])
    m={}
    for row in item["rows"]:
        idx=locate(row)
        year=str(row["y"])
        v=data[idx][col]
        require(idx and data[idx][j]==year and row["text"]==v and x[key(v)]==y[year]==1,"ambiguous or stale")
        m[row["y"]]=v
    require(list(m)==[x["y"] for x in item["rows"]]==sorted(m),"changed order")
    return task_checks(m)


def audit(root,capture=False):
    pool=read(root/"private/annual/sequences.json")
    ledger=read(root/"checks/annual.json")
    require(frames.key(pool)==ledger["records"]==LOCK,"wrong archive")
    groups={d["i"]:d for d in pool}
    require(len(groups)==len(set(key(x["title"]) for x in pool))==len(pool),"title conflict")
    results=Counter()
    texts=set()
    a=root/"private/nq/train.jsonl.gz"
    with a.open("rb") as f:
        require(file_digest(f,"sha256").hexdigest()==queries.PIN,"release changed")
        f.seek(0)
        with gzip.GzipFile(fileobj=f) as archive:
            for i,line in enumerate(archive):
                if i not in groups:
                    continue
                r=groups.pop(i)
                for t in r["rows"]:
                    sig=" ".join((r["header"]["raw"]+" "+t["raw"]).casefold().split())
                    require(sig not in texts,"repeated row")
                    texts.add(sig)
                results.update(verify(r,json.loads(line)["document_text"]))
    require(not groups and results["years"]==len(texts)==ledger["visible"]
            and results["private"]==ledger["private"] and results["overlap"]==ledger["overlapping"],"lost rows")
    receipt=dict(results,verified=len(pool),input=LOCK)
    audited(root/"checks/annual-check.json",receipt,capture)
    print(receipt)


if __name__=="__main__":
    audit(Path(os.environ["P516_SUPPLY"]),sys.argv[1:]==["capture"])
