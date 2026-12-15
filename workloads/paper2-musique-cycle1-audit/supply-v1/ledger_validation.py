"""Reconstruct all assigned joins, verify item isolation and every ordered answer pair."""
from collections import Counter,defaultdict
from itertools import product
from pathlib import Path
from random import Random
from io import BytesIO
from zipfile import ZipFile
import os,sys,csv,re
import bound_pair as b
import place_packets as pp
import ledger_export as led
from collect import read,audited
from public_sample import require,sha


def check_item(public,reference,name,year):
    require(set(public)=={"id","input"} and public["id"]==reference["id"],"id")
    frame=public["input"]
    require(set(frame)=={"instruction","records","state","question"} and
            frame["instruction"]==led.HINT,"contaminated")
    records=frame["records"]
    require(set(records)=={f"r{k}" for k in range(1,7)},"id fields")
    starts={i:t for i,t in records.items() if set(t)=={"place","key"}}
    leaves={i:t for i,t in records.items() if set(t)=={"year","key","population"}}
    require(len(starts)==2 and len(leaves)==4 and
            len({r["population"] for r in leaves.values()})==4,"cardinality")
    target=[i for i,t in starts.items() if t["place"]==name]
    require(len(target)==1,"place")
    root=target[0]
    k=starts[root]["key"]
    match=[i for i,r in leaves.items() if r["key"]==k and r["year"]==year]
    other=[i for i,r in leaves.items() if r["key"]==k and r["year"]!=year]
    require(len(match)==len(other)==1 and match==reference["ref"][1:]
            and reference["ref"][0]==root and other==[reference["alternative"]]
            and leaves[match[0]]["population"]==reference["value"],"source")
    quality=Counter()
    for i,j in product(records,repeat=2):
        a,c=records[i],records[j]
        value=None
        if i not in starts or j not in leaves:
            cat="type"
        elif a["key"]!=c["key"]:
            cat="link"
        else:
            value=c["population"]
            cat="subject" if a["place"]!=name else "condition" if c["year"]!=year else "exact"
        actual=b.evaluate(records,reference["ref"],[i,j])
        require(actual==(cat,int(i==root),value),"independent count")
        quality[cat]+=1
    require(quality==dict(exact=1,condition=1,subject=2,link=4,type=28),"status census")
    for v,tag in [(None,"abstain"),([root,"r7"],"unknown"),(b.MISSING,"absent"),(0,"shape")]:
        require(b.evaluate(records,reference["ref"],v)[0]==tag,"negative control")
    return quality


def restore(root):
    source=root/"private/places"
    with ZipFile(source/"2023_Gaz_place_national.zip") as z:
        g=[v.split("\t") for v in z.read("2023_Gaz_place_national.txt").decode().splitlines()[1:]]
    e=list(csv.reader((source/"sub-est2023.csv").read_bytes().decode("cp1252").splitlines()))[1:]
    pin=read(root/"checks/places.json")
    require([sha((source/k).read_bytes()) for k in ("2023_Gaz_place_national.zip","sub-est2023.csv")]
            ==pin["pins"],"inputs")
    return g,e


def independent_intent(frame,author,task):
    # Match positions in the issued fictitious wording to names in the new display.
    q=frame["question"]
    base=author
    groups=([v["place"] for v in frame["records"].values() if "place" in v],["2021","2023"])
    intent=[]
    for kind,old,new,want in zip(("A","B"),(task["places"],task["years"]),groups,task["want"],strict=True):
        def locate(s,t):
            p=list(re.finditer(r"(?<!\w)"+re.escape(t)+r"(?!\w)",s))
            require(len(p)==1,"nonunique mention")
            return p[0].start()
        i=sorted(old,key=lambda x:locate(base,x))
        j=sorted(new,key=lambda x:locate(q,x))
        intent.append(j[i.index(want)])
        for pos in (0,1):
            token="@"+kind+"@"* (pos+1)
            base=re.sub(r"(?<!\w)"+re.escape(i[pos])+r"(?!\w)",token,base)
            q=re.sub(r"(?<!\w)"+re.escape(j[pos])+r"(?!\w)",token,q)
    require(q==base,"wording drift")
    return tuple(intent)


def check(root,record):
    folder=root/"private"/led.OUT
    items,labels=b.verified(folder)
    g,e=restore(root)
    deck=pp.source(root)
    tasks,_=pp.writers()
    authors,_,_=pp.process(root,"author","check")
    pool=[(w,j) for w in sorted(authors) if int(w[1:])>=49 for j in range(4)]
    Random(51616431).shuffle(pool)
    expected={i:pool[i%192] for i in range(len(deck))}
    ix={v["id"]:v for v in items}
    pairs=defaultdict(dict)
    kinds=Counter()
    bank={}
    for row in labels:
        i,z,world=row["display"],row["z"],int(row["flip"])
        a,j=row["writer"],row["template"]
        require(expected[i]==(a,j),"assignment")
        request=ix[row["id"]]
        task=tasks[a]["tasks"][j]
        subject,year=independent_intent(request["input"],authors[a][j],task)
        home=deck[i][z//2]
        origin=deck[i][(z//2+world)%2]
        first=g[row["subject_row"]]
        second=e[row["source_row"]]
        require(first[3]==subject==home["name"] and first[1]==home["code"]
                and second[1]+second[3]==origin["code"] and second[0]=="162"
                and second[9]==request["input"]["state"] and year==["2021","2023"][z%2]
                and second[12+z%2*2]==row["value"],"independent provenance")
        kinds.update(check_item(request,row,subject,year))
        keys=i,z
        require(world not in pairs[keys],"duplicate world")
        pairs[keys][world]=row
        cards=request["input"]["records"]
        require(bank.setdefault((i,world),cards)==cards,"rotation-specific record change")
    require(len(pairs)==36600 and len(bank)==18300 and
            set(pairs)==set(product(range(9150),range(4))),"incomplete")
    for i in range(9150):
        a,c=bank[i,0],bank[i,1]
        for uid,r in a.items():
            require((c[uid]["place"]==r["place"] and c[uid]["key"]!=r["key"])
                    if "place" in r else c[uid]==r,"nonpaired evidence")
        for j in range(4):
            u,v=[pairs[i,j][w] for w in range(2)]
            require(ix[u["id"]]["input"]["question"]==ix[v["id"]]["input"]["question"]
                    and u["value"]!=v["value"] and u["ref"][1]!=v["ref"][1],"broken counterfactual")
    cases={"oracle":{k["id"]:k["ref"] for k in labels},
           "year":{k["id"]:[k["ref"][0],k["alternative"]] for k in labels},
           "none":{}, "abstain":{k["id"]:None for k in labels},
           "repeat":{k["id"]:pairs[k["display"],k["z"]][0]["ref"] for k in labels}}
    data={k:b.report(items,labels,v) for k,v in cases.items()}
    require(data["oracle"]["matched"]["exact_both"]==data["repeat"]["matched"]["exact_10"]==36600
            and data["repeat"]["swapped"]["link"]==36600,"pair control")
    for world in ("original","swapped"):
        require(data["year"][world]["condition"]==data["none"][world]["absent"]==
            data["abstain"][world]["abstain"]==36600,"control labels")
    report=dict(initiated=len(items),world_pairs=len(pairs),sets=len(bank)//2,
                status_enumeration=kinds,exhaustive=sum(kinds.values()),
                other_controls=len(items)*4,tests=data,
                pinned=sha((folder/"manifest.json").read_bytes()),code=sha(Path(__file__).read_bytes()))
    audited(root/"checks/export.json",report,record)
    print(len(items),report["exhaustive"],kinds)


if __name__=="__main__":
    mode,=sys.argv[1:]
    require(mode in ("record","check"),"mode")
    check(Path(os.environ["P516_SUPPLY"]),mode=="record")
