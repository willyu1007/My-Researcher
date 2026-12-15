"""Exact co-presence of positive and conflicting witnesses in different display units."""
from itertools import product


def atoms(w):
    return frozenset((p,field,z) for p,field,i,j,_ in w["refs"] for z in range(i,j))


def documents(display):
    return frozenset(p for p,_,_ in display)


def trim(sets):
    final=set()
    for w in sorted(set(sets),key=len):
        if not any(old<=w for old in final):
            final.add(w)
    return final


def minimal(positives):
    covers={frozenset()}
    for group in positives:
        covers=trim(w|frozenset(v) for w in covers for v in group)
    return covers


def transversal(edges):
    # None means a residual empty edge, hence no extension can be safe.
    if not edges:
        return 0
    normalized=trim(edges)
    v=min(normalized,key=len)
    if not v:
        return None
    return 1+min(transversal([w for w in normalized if a not in w]) for a in v)


def core_stats(cores,negatives,h,measure):
    hit=lambda w:sum(e<=w for e in negatives)
    z=[hit(w) for w in cores]
    safe=[w for w in cores if not hit(w)]
    n=min(map(measure,cores),default=None)
    clean=min(map(measure,safe),default=None)
    return dict(minimal=len(cores),min_rivals=min(z,default=None),max_rivals=max(z,default=None),
                size=n,smallest=clean,any=bool(safe),within1=clean is not None and clean<=h,
                within2=clean is not None and clean<=h+2)


def test(docs,groups,forbidden,h):
    docs=frozenset(docs)
    negatives=[frozenset(v) for v in forbidden]
    cores=minimal(groups)
    assert all(x<=docs for x in list(cores)+negatives)
    cap=len(docs)
    spans=[]
    for w in cores:
        t=transversal([v-w for v in negatives])
        if t is not None:
            spans.append((len(w),cap-t))
    def fits(i,j):
        return any(l<=i and j<=r for l,r in spans)
    s=core_stats(cores,negatives,h,len)
    return dict(s,positive1=any(len(w)<=h<=cap for w in cores),
                positive2=any(len(w)<=h+2<=cap for w in cores),
                safe1=fits(h,h),safe2=fits(h+2,h+2),nested=fits(h,h+2),
                largest=max((r for l,r in spans),default=None))


def choices(a,b,label):
    # For a shared occurrence demand entire displays from both registrations.
    for x,y in product(a[label],b[label]):
        if x["pins"]["value"]==y["pins"]["value"]:
            if label=="accepted":
                yield atoms(x)|atoms(y)
            else:
                yield atoms(x)
                yield atoms(y)


def analyze(docs,h,pos,neg):
    nor=[*dict.fromkeys(neg)]
    assert all(documents(w)<=set(docs) for ws in list(pos)+[nor] for w in ws)
    assert all(w for w in nor) and all(w for ws in pos for w in ws)
    gp=[[documents(w) for w in g] for g in pos]
    return dict(whole=test(docs,gp,list(map(documents,nor)),h),
                displays=core_stats(minimal(pos),nor,h,lambda w:len(documents(w))))


def compare(docs,one,two):
    assert len(one)==len(two)>0 and all(r["s"]=="S" for r in [*one,*two])
    n=len(one)
    p1,p2=([[atoms(w) for w in step["accepted"]] for step in table] for table in (one,two))
    m1,m2=([atoms(w) for step in table for w in step["incompatible"]] for table in (one,two))
    same=[list(choices(a,b,"accepted")) for a,b in zip(one,two)]
    m3=[w for a,b in zip(one,two) for w in choices(a,b,"incompatible")]
    return {k:analyze(docs,n,p,m) for k,p,m in
            (("A",p1,m1),("B",p2,m2),("dual",p1+p2,m1+m2),("same",same,m1+m2),("strict",same,m3))}
