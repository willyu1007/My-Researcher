"""Re-read every released coordinate; check all attempted fictional worlds and deletions."""
from pathlib import Path
from io import BytesIO
from zipfile import ZipFile
from collections import Counter
from itertools import product
import csv,os,sys,re

from public_sample import sha,require
from collect import read,audited
import frames,places


def traces(rows,name,year):
    return [(i,j,r["population"]) for i,t in enumerate(rows) if t.get("place")==name
            for j,r in enumerate(rows) if r.get("key")==t["key"] and r.get("year")==year]


def verify(pair,a,b):
    n=m=0
    require(len(a)==len(b)==6 and all((x==y if "year" in x else
            x["place"]==y["place"] and x["key"]!=y["key"]) for x,y in zip(a,b)),"worlds")
    for s,t in product(range(2),repeat=2):
        name=pair[s]["name"]
        year=["2021","2023"][t]
        values=[]
        for direction,rows in enumerate([a,b]):
            found=traces(rows,name,year)
            require(len(found)==1,"trace")
            i,j,value=found[0]
            require(i!=j and traces([rows[i],rows[j]],name,year)==[(0,1,value)]
                    and value==pair[(s+direction)%2]["n"][t],"provenance")
            require((i,j)==places.readout(rows,name,year),"independent location match")
            require(len([x for x in rows if x.get("year")==year])==2,"single date shortcut")
            require(sum("year" in v and v["key"]==rows[i]["key"] and v["year"]!=year and
                        v["population"]!=value for v in rows)==1,"rival")
            for index in i,j:
                require(not traces([v for z,v in enumerate(rows) if z!=index],name,year),"deletion")
                m+=1
            n+=1
            values.append(value)
        require(values[0]!=values[1],"no switch")
    return n,m


def evaluate(root,record):
    p=root/"private/places"
    x=(p/"2023_Gaz_place_national.zip").read_bytes()
    y=(p/"sub-est2023.csv").read_bytes()
    info=read(root/"checks/places.json")
    require([sha(x),sha(y)]==info["pins"],"sources")
    with ZipFile(BytesIO(x)) as z:
        g=[s.split("\t") for s in z.read(z.namelist()[0]).decode("utf-8").splitlines()[1:]]
    e=list(csv.reader(y.decode("cp1252").splitlines()))[1:]
    require(len(g)==32329 and len(e)==81374,"rows")
    pack=read(p/"pairs.json")
    require(len(pack)==info["flow"]["pairs"] and frames.key(pack)==info["key"],"sample")
    def norm(s):
        return " ".join(s.lower().split())
    count_g=Counter(v[1] for v in g)
    count_e=Counter((v[1],v[3]) for v in e if v[0]=="162")
    names_g=Counter((v[0],norm(v[3])) for v in g)
    names_e=Counter((v[1],norm(v[8])) for v in e if v[0]=="162")
    passed=set()
    trace=deletions=0
    for i,pair in enumerate(pack):
        nums=[]
        for person in pair:
            u=g[person["g"]]
            v=e[person["p"]]
            require([u[0],u[1],u[3],u[5]]==[person["us"],person["code"],person["name"],"A"]
                    and v[0]=="162" and v[1]==u[1][:2] and v[3]==u[1][2:] and v[7]=="A"
                    and v[8]==u[3] and v[9]==person["state"] and [v[12],v[14]]==person["n"],"fact drift")
            require(u[1] not in passed and count_g[u[1]]==count_e[v[1],v[3]]==
                    names_g[u[0],norm(u[3])]==names_e[v[1],norm(v[8])]==1,"duplicate")
            passed.add(u[1])
            nums.extend(map(int,person["n"]))
        require(len(set(nums))==4 and min(nums)>=10 and not {2021,2023}.intersection(nums) and
                pair[0]["state"]==pair[1]["state"],"collision")
        n,m=verify(pair,places.ledger(pair,i,False),places.ledger(pair,i,True))
        trace+=n
        deletions+=m
    res=dict(original_rows=2*len(passed),groups=len(pack),original_traces=trace//2,constructed=trace//2,
             distinct_subjects=len(passed),deletions=deletions,source=info["key"],code=sha(Path(__file__).read_bytes()))
    audited(root/"checks/place-check.json",res,record)
    print(res)


if __name__=="__main__":
    require(sys.argv[1:] in (["record"],["check"]),"unsupported")
    evaluate(Path(os.environ["P516_SUPPLY"]),sys.argv[1]=="record")
