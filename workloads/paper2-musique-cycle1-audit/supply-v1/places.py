"""Construct state-matched two-place displays from two frozen public products."""
from collections import Counter, defaultdict
from io import StringIO,BytesIO
from pathlib import Path
from random import Random
from zipfile import ZipFile
import os,sys,csv,re

from public_sample import sha,require
from collect import audited,read
import frames,reading

GAZ="2023_Gaz_place_national"
EST="sub-est2023.csv"
PINS=("3c8b23c0dcdb15c0ebd16fee7373e032466e6b585650aa219bc1bee5ac8bd58f",
      "493161c5f342e587b10fcbfbfca6768f8b828c80ff9ac2283ef16225ccd653e9")
Y=("2021","2023")
TOKENS=("LIM","NUV")


def source(root):
    base=root/"private/places"
    a,b=[(base/n).read_bytes() for n in [GAZ+".zip",EST]]
    require((sha(a),sha(b))==PINS,"source pin")
    with ZipFile(BytesIO(a)) as f:
        require(f.namelist()==[GAZ+".txt"],"member")
        gaz=list(csv.DictReader(StringIO(f.read(GAZ+".txt").decode()),delimiter="\t"))
    est=list(csv.DictReader(StringIO(b.decode("cp1252"))))
    require(len(gaz)==32329 and len(est)==81374,"count")
    return gaz,est


def digest(text):
    return sha(text.encode())


def norm(x):
    return " ".join(x.casefold().split())


def includes(a,b):
    return any(a[j:j+len(b)]==b for j in range(len(a)-len(b)+1))


def link(gaz,est):
    stats=Counter(gaz=len(gaz),sub=len(est))
    seen=Counter(r["GEOID"] for r in gaz)
    gname=Counter((r["USPS"],norm(r["NAME"])) for r in gaz)
    subset=[(j,x) for j,x in enumerate(est) if x["SUMLEV"]=="162"]
    stats["places"]=len(subset)
    city=Counter((r["STATE"],norm(r["NAME"])) for j,r in subset)
    sheet=defaultdict(list)
    for j,x in subset:
        if len(x["STATE"])==2 and len(x["PLACE"])==5:
            sheet[x["STATE"]+x["PLACE"]].append((j,x))
    qualified=defaultdict(list)
    for i,r in enumerate(gaz):
        code,name,us=r["GEOID"],r["NAME"],r["USPS"]
        if (r["FUNCSTAT"]!="A" or not re.fullmatch("[0-9]{7}",code) or seen[code]!=1 or
            not re.fullmatch("[A-Z]{2}",us)):
            stats["inactive_or_id"]+=1
            continue
        if len(sheet[code])!=1:
            stats["unmatched"]+=1
            continue
        j,z=sheet[code][0]
        if z["FUNCSTAT"]!="A" or name!=z["NAME"] or not z["STNAME"].strip():
            stats["registry"]+=1
            continue
        if gname[us,norm(name)]!=1 or city[code[:2],norm(name)]!=1:
            stats["homonym"]+=1
            continue
        if (not re.fullmatch("[a-zA-Z .'-]{1,64}",name) or not re.search("[a-zA-Z]",name)
            or reading.SAFETY.search(name) or re.search(r"\b(?:https?|www|execute|ignore|please|"
                  r"print|system|assistant|instruction|return|visit)\b",name,re.I)):
            stats["text"]+=1
            continue
        counts=[z["POPESTIMATE"+y] for y in Y]
        if not all(re.fullmatch(r"[0-9]+",v) and int(v)>=10 and int(v) not in (2021,2023)
                   for v in counts) or int(counts[0])==int(counts[1]):
            stats["numeric"]+=1
            continue
        stats["qualified"]+=1
        qualified[code[:2]].append(dict(g=i,p=j,code=code,state=z["STNAME"],us=us,name=name,n=counts))
    pairs=[]
    for rows in qualified.values():
        rows.sort(key=lambda r:digest("town1/"+r["code"]))
        stats["odd"]+=len(rows)%2
        for i in range(0,len(rows)-1,2):
            a,b=rows[i:i+2]
            u,v=(re.findall("[a-z]+",s["name"].lower()) for s in (a,b))
            if len(set(map(int,a["n"]+b["n"])))!=4:
                stats["population_collision"]+=1
            elif includes(u,v) or includes(v,u):
                stats["alias"]+=1
            elif a["state"]!=b["state"] or a["us"]!=b["us"]:
                stats["state"]+=1
            else:
                pairs.append([a,b])
    pairs.sort(key=lambda v:digest("town2/"+v[0]["code"]+v[1]["code"]))
    stats.update(pairs=len(pairs),subjects=2*len(pairs),queries=4*len(pairs),
                 distinct_names=len({norm(d["name"]) for pair in pairs for d in pair}),
                 states=len({d["state"] for pair in pairs for d in pair}))
    return pairs,dict(flow=stats,by_state=Counter(r[0]["us"] for r in pairs))


def ledger(pair,i,flip):
    rng=Random(51616411+i)
    keys=list(TOKENS)
    rng.shuffle(keys)
    rows=[]
    for j,r in enumerate(pair):
        rows.append(dict(place=r["name"],key=keys[j^int(flip)]))
        for y,w in zip(Y,r["n"],strict=True):
            rows.append(dict(key=keys[j],year=y,population=w))
    rng.shuffle(rows)
    return rows


def readout(deck,name,year):
    roots=[j for j,r in enumerate(deck) if r.get("place")==name]
    require(len(roots)==1,"no unique origin")
    a,=roots
    ends=[k for k,r in enumerate(deck) if r.get("year")==year and r["key"]==deck[a]["key"]]
    require(len(ends)==1,"no unique date on link")
    return a,ends[0]


def trial(root,record):
    pairs,stats=link(*source(root))
    p=root/"private/places/pairs.json"
    note=dict(**stats,key=frames.key(pairs),pins=PINS,code=sha(Path(__file__).read_bytes()))
    audited(p,pairs,record)
    audited(root/"checks/places.json",note,record)
    print(stats["flow"])
    return pairs


if __name__=="__main__":
    require(sys.argv[1:] in (["record"],["check"]),"unsupported")
    trial(Path(os.environ["P516_SUPPLY"]),sys.argv[1]=="record")
