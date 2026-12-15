"""Target-free temporal contrast inventory, aggregate output only."""
from collections import Counter,defaultdict
from hashlib import file_digest,sha256
from pathlib import Path
import json,os,re,sys
from collect import audited
from public_sample import require
from reading import SAFETY

PIN="0179e86c7bbd5fe2f6ba80ba0323584c06482837d57a6f313c98c7b26b9dee25"
MONTH="jan feb mar apr may jun jul aug sep oct nov dec".split()
DATE="("+"|".join(MONTH)+"), ([0-9]{4})"
CLAUSE=re.compile(r"(.+?) from "+DATE+" to "+DATE+r"\.")
SIDE=re.compile(r"\b(before|after)\b")


def normalize(s):
    return " ".join(s.casefold().split())


def stream(root):
    p=root/"private/temporal/train.json"
    require(p.is_file() and not p.is_symlink(),"temporal path")
    with p.open("rb") as f:
        require(file_digest(f,"sha256").hexdigest()==PIN,"temporal pin")
        f.seek(0)
        for line in f:
            x=json.loads(line)
            yield {k:x[k] for k in ("context","question","fact_context")}


def comparable(intervals,pivot):
    # Independent partial order check. A unique maximum predecessor and
    # minimum successor by dominance must agree with index offsets.
    def left(x,y):return intervals[x][1]<intervals[y][0]
    for i in intervals:
        for j in intervals:
            if i!=j and not (left(i,j) or left(j,i)):return None
    pred=[i for i in intervals if left(i,pivot)]
    succ=[i for i in intervals if left(pivot,i)]
    if not pred or not succ:return None
    pre=[i for i in pred if all(j==i or left(j,i) for j in pred)]
    post=[i for i in succ if all(j==i or left(i,j) for j in succ)]
    require(len(pre)==len(post)==1,"order inconsistency")
    return pre[0],post[0]


def check(suffix,bank,repeats):
    def fail(code):return code,False,None
    if repeats:return fail("repeated_line")
    if len(bank)<3:return fail("short")
    anchor=suffix[:-1].strip() if suffix.endswith("?") else ""
    if not anchor:return fail("punctuation")
    stems={}
    intervals={}
    for f in bank:
        z=CLAUSE.fullmatch(f)
        if not z:return fail("date")
        stem,m0,t0,m1,t1=z.groups()
        stems[f]=stem
        intervals[f]=(int(t0)*12+MONTH.index(m0),int(t1)*12+MONTH.index(m1))
    if any(lo>hi for lo,hi in intervals.values()):return fail("reversed")
    hits=[f for f in bank if stems[f].endswith(" "+anchor)]
    if len(hits)!=1:return fail("anchor")
    pivot=hits[0]
    prefix=stems[pivot][:-len(anchor)]
    if not prefix.strip() or not all(stems[f].startswith(prefix) for f in bank):return fail("prefix")
    if len(set(stems.values()))!=len(bank):return fail("objects")
    seq=sorted(bank,key=intervals.get)
    i=seq.index(pivot)
    links=list(zip(seq,seq[1:]))
    gaps=[intervals[b][0]-intervals[a][1] for a,b in links]
    inside=0<i<len(seq)-1
    loose=inside and min(gaps)>=0 and all(len({v[j] for v in intervals.values()})==len(bank) for j in [0,1])
    direct=comparable(intervals,pivot)
    strict=min(gaps)>0 and inside
    require(strict==(direct is not None),"order disagreement")
    if not strict:return ("endpoint" if min(gaps)>0 else "overlap"),loose,None
    require(direct==(seq[i-1],seq[i+1]) and loose,"inversion")
    return "pass",True,(pivot,*direct)


def inspect(rows):
    questions,articles,banks,joints=set(),set(),set(),set()
    layers={k:defaultdict(set) for k in ("question","facts","joint")}
    counts=Counter()
    first=defaultdict(dict)
    repeated=set()
    directions=Counter()
    distinct=set()
    for x in rows:
        counts["rows"]+=1
        q=normalize(x["question"])
        c=normalize(x["context"])
        article=sha256(c.encode()).hexdigest() if c else ""
        facts=tuple(filter(None,map(normalize,x["fact_context"].splitlines())))
        bank=tuple(sorted(set(facts)))
        questions.add(q)
        if article:articles.add(article)
        if bank:banks.add(bank)
        if bank and article:joints.add((bank,article))
        if any(SAFETY.search(v) for v in [q,c,*facts]):
            counts["withheld"]+=1
            continue
        matches=list(SIDE.finditer(q))
        if len(matches)!=1:continue
        match=matches[0]
        side=match[0]
        key=(q[:match.start()],q[match.end():])
        layers["question"][key].add(side)
        counts["directional_rows"]+=1
        if not bank:continue
        layers["facts"][key,bank].add(side)
        if not article:continue
        group=(key,bank,article)
        layers["joint"][group].add(side)
        directions[group]+=1
        distinct.add((group,side))
        if len(facts)!=len(bank):repeated.add(group)
        first[group].setdefault(side,facts)
    pairs={k:sum(len(z)==2 for z in v.values()) for k,v in layers.items()}
    accepted={}
    losses=Counter()
    adjacency=Counter()
    for g,both in layers["joint"].items():
        if len(both)<2:continue
        counts["matched_rows"]+=directions[g]
        (_,tail),bank,article=g
        why,loose,values=check(tail,bank,g in repeated)
        counts["loose"]+=loose
        if values is None:
            losses[why]+=1
            continue
        accepted[g]={("fact",z) for z in bank}|{("context",article),("bank",bank)}
        pivot,pre,post=values
        for side,neighbor,sign in [("before",pre,-1),("after",post,1)]:
            seq=first[g][side]
            delta=seq.index(neighbor)-seq.index(pivot)
            adjacency["total"]+=1
            adjacency["next_to"]+=abs(delta)==1
            adjacency["on_side"]+=delta==sign
            adjacency["expected_next_to"]+=2/len(seq)
            adjacency["expected_on_side"]+=1/len(seq)
    usage=Counter(v for z in accepted.values() for v in z)
    used=set()
    disjoint=0
    for k in sorted(accepted,key=lambda k:(sum(usage[v]-1 for v in accepted[k]),k)):
        if used.isdisjoint(accepted[k]):
            disjoint+=1
            used.update(accepted[k])
    require(pairs["joint"]==sum(losses.values())+len(accepted),"funnel")
    return dict(rows=counts["rows"],questions=len(questions),contexts=len(articles),banks=len(banks),
                joint_banks=len(joints),withheld=counts["withheld"],directional_rows=counts["directional_rows"],
                distinct_directional_joint=len(distinct),matched_rows=counts["matched_rows"],
                matched_distinct_directional_joint=2*pairs["joint"],both_directions=pairs,losses=dict(losses),
                strict=len(accepted),including_touch=counts["loose"],strict_banks=len({k[1] for k in accepted}),
                strict_contexts=len({k[2] for k in accepted}),sharing_none_lower=disjoint,adjacency=dict(adjacency))


if __name__=="__main__":
    require(len(sys.argv)==2 and sys.argv[1] in ("record","check"),"mode")
    root=Path(os.environ["P516_SUPPLY"])
    result=inspect(stream(root))
    require(result["rows"]==13014,"temporal count")
    audited(root/"checks/temporal.json",result,sys.argv[1]=="record")
    print(json.dumps(result,sort_keys=True))
