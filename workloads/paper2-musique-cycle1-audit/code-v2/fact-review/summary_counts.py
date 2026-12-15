"""Counts over fixed observations. No IID claims or inference from reused drafts."""
from collections import Counter


def ratio(a, b):
    return a/b if b else None


def agreement(votes):
    tab = Counter(votes)
    n = sum(tab.values())
    yes = tab["VV"]
    left = sum(v for k,v in tab.items() if k[0]=="V")
    right = sum(v for k,v in tab.items() if k[1]=="V")
    no = n-left-right+yes
    expected = left*right + (n-left)*(n-right)
    return dict(n=n,cross=dict(tab),both_yes=yes,both_no=no,left=left,right=right,
                same_label=sum(v for k,v in tab.items() if k[0]==k[1]),
                agreement=ratio(yes+no,n),kappa=ratio(n*(yes+no)-expected,n*n-expected),
                positive=ratio(2*yes,left+right),negative=ratio(2*no,2*n-left-right))


def bit(x):
    return {True:"1",False:"0",None:"?"}[x]


def counts(values):
    return dict(Counter(values))


def tabulate(items):
    steps = [s for item in items for s in item["steps"]]
    submissions = [s for s in steps if s["votes"]!="--"]
    result = dict(rows=len(items),h=sum(x["h"] for x in items),
                  missing=len(steps)-len(submissions),submitted=len(submissions),
                  structural=counts(x["status"] for x in steps),
                  levels=counts(x["levels"] for x in submissions),
                  routes=counts(x["route"] for x in submissions),
                  agreement=agreement(s["votes"] for s in submissions))
    for channel in ("semantic","guarded"):
        result[channel]=dict(steps=counts(b for t in items for b in t[channel]["bits"]),
                             whole=counts(bit(t[channel]["whole"]) for t in items),
                             macro=[ratio(sum(t[channel][f]/t["h"] for t in items),len(items))
                                    for f in ("lo","hi")])
    return result
