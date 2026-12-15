"""Question and table projections of the pinned TAT-QA training file. No answer fields."""
from collections import Counter,defaultdict
from decimal import Decimal
from itertools import combinations,product
from pathlib import Path
import os,sys,json,re
from public_sample import sha,require
from collect import audited
from calendar_transport import REGEX,occurrences,by_hand,category,norm

HEX="2df6e722cdbaaa37efcbfb280f5c9a15be29a6ec18f618ef936fe63cc6d07c69"
NUM=re.compile(r"([+-]?)\s*([$€£¥]?)\s*([+-]?)\s*((?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]+)?)\s*(%?)")


def number(s):
    s=s.strip().replace("\u2212","-")
    neg=s.startswith("(") and s.endswith(")")
    m=NUM.fullmatch(s[1:-1].strip() if neg else s)
    if not m:
        return None
    a,c,b,v,p=m.groups()
    if (a and b) or ((a or b) and neg) or (p and c):
        return None
    return c,p,Decimal(("-" if neg or "-" in a+b else "")+v.replace(",",""))


def matches(question,names):
    return [name for name in names if name in question and
            re.search(r"(?<![^\W_])"+re.escape(name)+r"(?![^\W_])",question)]


def scan(s,tight):
    years=occurrences(s,tight)
    require(years==by_hand(s,tight),"date scanner")
    return years


def comparable(ns):
    return (None not in ns and len({n[:2] for n in ns})==1
            and len(set(n[-1] for n in ns))==len(ns))


def grids(tab,question_years,data):
    if not tab or not tab[0] or not all(len(row)==len(tab[0]) for row in tab):
        return
    data["regular"]+=1
    cols=[(v,j) for j,v in enumerate(tab[0][1:],1) if REGEX[True].fullmatch(v)]
    if len(cols)<2 or len({v for v,j in cols})!=len(cols):
        return
    data["headers"]+=1
    names=Counter(r[0] for r in tab[1:])
    rows={r[0]:{v:number(r[j]) for v,j in cols} for r in tab[1:]
          if names[r[0]]==1 and any(c.isalpha() for c in r[0])
          and not re.search(r"[0-9]{4}",r[0])}
    present=set()
    used=set()
    for q,years in question_years.items():
        tag=category(years)
        if tag not in ("one","two"):continue
        match=matches(q,rows)
        if len(match)!=1:continue
        data["literal_"+tag]+=1
        label,=match
        items=rows[label]
        if not set(years)<=items.keys(): continue
        key=years[0]
        if not items[key]:continue
        if tag=="one":
            present.add((label,key))
        choices=years[1:] if tag=="two" else [k for k in items if k!=key]
        if any(comparable([items[key],items[k]]) for k in choices):
            data["both_"+tag]+=1
            used.add(tag)
    for kind in used:
        data["eligible_cell_table_"+kind]+=1
    # Index the rows by each pair of header years.
    possible=set()
    for x,y in combinations(sorted(dict(cols)),2):
        ok=[r for r in rows if comparable([rows[r][x],rows[r][y]])]
        for u,v in combinations(sorted(ok),2):
            if comparable([rows[k][t] for k,t in product((u,v),(x,y))]):
                possible.add((x,y,u,v))
    alternate=set()
    for r,s in combinations(sorted(rows),2):
        cols2=sorted(k for k in rows[r] if rows[r][k] and rows[s][k])
        for i,j in combinations(cols2,2):
            z=[rows[r][i],rows[r][j],rows[s][i],rows[s][j]]
            if all(a[:2]==b[:2] and a[2]!=b[2] for a,b in combinations(z,2)):
                alternate.add((i,j,r,s))
    require(possible==alternate,"rectangle search")
    if possible:
        data["rectangles"]+=1
        data["placements"]+=len(possible)
        counts=Counter(sum(a in present for a in product((u,v),(x,y))) for x,y,u,v in possible)
        data[f"maximum_{max(counts)}"]+=1
        data["sourced"]+=int(bool(counts[4]))
        data["full_placements"]+=counts[4]
        data["with_one_request"]+=bool(max(counts))


def assess(tab,questions,tight,data):
    body={v for r in tab for cell in r for v in scan(cell,tight)}
    pairs=defaultdict(set)
    qy={q:scan(q,tight) for q in questions}
    singles=[]
    doubles=[]
    flips=set()
    for q,values in qy.items():
        tag=category(values)
        data["local_"+tag]+=1
        if tag=="one":
            singles.append(q)
            pairs[REGEX[tight].sub("\0",q)].add(values[0])
        if tag=="two":
            doubles.append(q)
            data["in_table"]+=all(v in body for v in values)
            flipped=REGEX[tight].sub(lambda m:values[1-values.index(m[0])],q)
            if flipped in questions:
                flips.add(q)
    alt={q for q,r in product(doubles,repeat=2) if qy[q]==qy[r][::-1]
         and REGEX[tight].split(q)==REGEX[tight].split(r)}
    require(flips==alt,"reverse")
    edges={(min(q,r),max(q,r)) for q,r in combinations(singles,2)
           if qy[q]!=qy[r] and REGEX[tight].split(q)==REGEX[tight].split(r)}
    other={(min(q,r),max(q,r)) for s,years in pairs.items() for y,z in combinations(years,2)
           for q,r in [(s.replace("\0",y),s.replace("\0",z))]}
    require(edges==other,"shape")
    counts=Counter(tuple(sorted(y)) for years in pairs.values() for y in combinations(years,2))
    panel=any(v>=2 for v in counts.values())
    require(panel==any(len(a&b)>=2 for a,b in combinations(pairs.values(),2)),"rectangle shape")
    data["families"]+=sum(len(v)>=2 for v in pairs.values())
    data["family_questions"]+=sum(len(v) for v in pairs.values() if len(v)>=2)
    data["family_tables"]+=int(bool(edges))
    data["paired_shapes"]+=int(panel)
    data["two_tables"]+=bool(doubles)
    data["reversed"]+=len(flips)
    data["reverse_tables"]+=bool(flips)
    grids(tab,qy,data)


def measure(all_rows,tight):
    bytab=defaultdict(set)
    data=Counter()
    allq=set()
    for table,questions in all_rows:
        data["contexts"]+=1
        key=tuple(tuple(norm(c) for c in row) for row in table)
        names=bytab[key]
        for q in questions:
            text=norm(q)
            require("\0" not in text,"delimiter")
            data["questions"]+=1
            data[category(scan(text,tight))]+=1
            allq.add(text)
            names.add(text)
    data["tables"]=len(bytab)
    data["unique"]=len(allq)
    for key,local in bytab.items():
        data["table_unique"]+=len(local)
        assess(key,local,tight,data)
    return data


if __name__=="__main__":
    mode,=sys.argv[1:]
    require(mode in ("record","check"),"mode")
    root=Path(os.environ["P516_SUPPLY"])
    blob=(root/"private/annual-tables/train.json").read_bytes()
    require(sha(blob)==HEX,"input")
    scope=[(x["table"]["table"],[q["question"] for q in x["questions"]]) for x in json.loads(blob)]
    report=dict(word=dict(measure(scope,True)),digit=dict(measure(scope,False)),file=HEX,
                code={f:sha(Path(f).read_bytes()) for f in ("table_years.py","calendar_transport.py")})
    require(report["word"].get("rectangles")==report["digit"].get("rectangles"),"date invariant")
    audited(root/"checks/table-years.json",report,mode=="record")
    for v in ["word","digit"]:
        print(v,report[v])
