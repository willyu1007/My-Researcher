"""Independent inverse grammar and CSV equality audit. No generator templates imported."""
import re
from collections import Counter
from public_sample import require
from measures import verify_locations

PARSES=[
    ("B",r"Player (?P<id>\S+) recorded (?P<n>\d+) (?P<relation>at-bats) in the (?P<year>\d{4}) season\."),
    ("B",r"For the (?P<year>\d{4}) season, the number of (?P<relation>official at-bats) credited to player (?P<id>\S+) was (?P<n>\d+)\."),
    ("F",r"Player (?P<id>\S+) recorded (?P<n>\d+) (?P<relation>putouts) at position (?P<pos>\S+) in the (?P<year>\d{4}) season\."),
    ("F",r"In (?P<year>\d{4}), position (?P<pos>\S+), the tally of (?P<relation>putouts) for player (?P<id>\S+) was (?P<n>\d+)\.")]
RULES=[(t,re.compile(r)) for t,r in PARSES]


def decode(pid,record):
    text=record["body"]
    hits=[(t,r.fullmatch(text)) for t,r in RULES if r.fullmatch(text)]
    require(len(hits)==1,"no unique parse")
    t,m=hits[0]
    require(record["title"]=={"B":"Batting record","F":"Fielding record"}[t],"wrong title")
    point=lambda k:[pid,"body",*m.span(k),m[k]]
    p=dict(subject=[point("id")],relation=[point("relation")],value=point("year" if t=="B" else "n"),
           scope=[point("n")] if t=="B" else [point("year"),point("pos")])
    return dict(t=t,id=m["id"],year=int(m["year"]),count=int(m["n"]),pos=m["pos"] if t=="F" else None,
                claim=dict(pins=p,refs=[[pid,"body",0,len(text),text]]))


def verify(c,slots,raw,bats,fields):
    require(set(raw)==set(c["pool"]) and len(raw)==2*len(slots),"key mismatch")
    hist=Counter()
    solved={}
    for pair in slots:
        require(len(pair)==2,"not a pair")
        details=[]
        for letter,claim in zip("BF",pair,strict=True):
            p=claim["pins"]["value"][0]
            require(p in raw and p not in solved,"reused source")
            item=decode(p,c["pool"][p])
            require(item["t"]==letter and item["claim"]==claim,"misplaced or missing role")
            kind,idx=raw[p]
            pool=bats if letter=="B" else fields
            require(kind==letter and idx in pool,"bad table link")
            r=pool[idx]
            require(item["id"]==r["playerID"]==c["id"] and item["year"]==int(r["yearID"]) and
                    item["count"]==int(r["AB" if letter=="B" else "PO"]) and
                    item["pos"]==r.get("POS"),"source field mismatch")
            require(r["lgID"] in ("AL","NL") and r["stint"]=="1" and 1950<=item["year"]<=2020,
                    "filter drift")
            details.append((r["yearID"],r["teamID"],r["lgID"]))
            hist[letter,"n",item["count"]]+=1
            hist[letter,"y",item["year"]]+=1
            solved[p]=item
        require(details[0]==details[1],"incompatible join")
        verify_locations(c,dict(steps=pair))
    require(len({v["pos"] for v in solved.values() if v["t"]=="F"})==1 and
            all(n==1 for n in hist.values()),"uncertain request")
    return solved


def parse_request(c,records):
    m=re.fullmatch(r"In these records, how many putouts at position (\S+) did player (\S+) record in the "
                   r"season with exactly (\d+) at-bats\?",c["question"])
    require(m and m[2]==c["id"] and all(r["pos"] in (None,m[1]) for r in records.values()),"wrong request")
    require(c["steps"]==[f"In these records, which season shows exactly {m[3]} at-bats for player {m[2]}?",
                           f"How many putouts at position {m[1]} did player {m[2]} record in season #1?"],
            "changed steps")
    return int(m[3])


def solve(records,ab):
    years=[v["year"] for v in records.values() if v["t"]=="B" and v["count"]==ab]
    if not years:
        return None,None
    require(len(years)==1,"nonunique year")
    answers=[v["count"] for v in records.values() if v["t"]=="F" and v["year"]==years[0]]
    require(len(answers)<=1,"nonunique putouts")
    return years[0],answers[0] if answers else None


def effect(records,ab,bridge,target):
    def evidence(claim,kind):
        p=claim["pins"]["value"][0]
        row=records[p]
        require(row["t"]==kind and row["claim"]==claim,"submitted occurrence differs")
        return row
    year,po=solve(records,ab)
    first=evidence(bridge,"B")
    valid=first["count"]==ab and first["year"]==year
    if target is None:
        return valid
    other=evidence(target,"F")
    return valid and other["year"]==first["year"] and other["count"]==po
