"""Bound joint review work on a hypothetical equal-weight census of qualified cases.

Input is a JSON object mapping eight-character binary masks to positive integer
frequencies. Zero must be backed by proven score identity under common references.
No sampling interval, actual scores, eligibility test or experimental authorization.
"""
import argparse
from collections import Counter
from fractions import Fraction
import json
from pathlib import Path
import re


def parse(text):
    def strict(items):
        if len(dict(items))!=len(items):
            raise ValueError("duplicate pattern")
        return dict(items)
    return json.loads(text,object_pairs_hook=strict)


def bound(h,deficit):
    """Each subset needs its total deficit, even with the highest-degree units first."""
    active=sum(1<<(7-j) for j,d in enumerate(deficit) if d>0)
    best=0
    witness=0
    subset=active
    while subset:
        need=sum(d for j,d in enumerate(deficit) if subset & (1<<(7-j)))
        degrees=Counter()
        for k,count in h.items():
            degrees[(subset & int(k,2)).bit_count()]+=count
        size=0
        for d in range(subset.bit_count(),0,-1):
            take=min(degrees[d],(need+d-1)//d)
            need-=d*take
            size+=take
            if need<=0:break
        if need>0:raise ArithmeticError("infeasible deficit")
        if size>best:best,witness=size,subset
        subset=(subset-1)&active
    return best,format(witness,"08b")


def cover(h,deficit):
    """Cover most outstanding constraints, then delete excess in reverse order."""
    left=dict(h)
    outstanding=deficit.copy()
    used=Counter()
    indices={k:tuple(i for i,v in enumerate(k) if v=="1") for k in h}
    while any(t>0 for t in outstanding):
        gain,k=max((sum(outstanding[i]>0 for i in indices[m]),m)
                   for m in left if left[m]>0)
        if not gain:raise ArithmeticError("no available unit")
        count=min(left[k],min(outstanding[i] for i in indices[k] if outstanding[i]>0))
        left[k]-=count
        used[k]+=count
        for i in indices[k]:outstanding[i]-=count
    for k in reversed(list(used)):
        remove=min(used[k],min(-outstanding[i] for i in indices[k]))
        used[k]-=remove
        for i in indices[k]:outstanding[i]+=remove
    return dict(sorted((k,v) for k,v in used.items() if v))


def plan(histogram,width="1/20"):
    if type(histogram)!=dict or not histogram or any(
            type(k)!=str or not re.fullmatch("[01]{8}",k) or type(n)!=int or n<=0
            for k,n in histogram.items()):
        raise ValueError("use positive integer frequencies and eight-bit strings")
    if type(width)!=str or not re.fullmatch("[0-9]+(/[1-9][0-9]*)?",width):
        raise ValueError("use an exact rational, e.g. 1/20")
    w=Fraction(width)
    if not 0<=w<=1:raise ValueError("width out of bounds")
    n=sum(histogram.values())
    cap=(n*w.numerator)//w.denominator
    potential=[sum(v for k,v in histogram.items() if k[i]=="1") for i in range(8)]
    deficit=[max(0,t-cap) for t in potential]
    low,subset=bound(histogram,deficit)
    picked=cover(histogram,deficit)
    high=sum(picked.values())
    rem=[potential[i]-sum(v for k,v in picked.items() if k[i]=="1") for i in range(8)]
    if (not 0<=low<=high<=n or any(t<0 or t>cap for t in rem)
        or any(v<1 or v>histogram[k] for k,v in picked.items())):
        raise ArithmeticError("invalid certificate")
    return dict(units=n,target_half_width=str(w),cap=cap,potential=potential,lower=low,
                witness_subset=subset,upper=high,cover=picked,certified_minimum=low==high,
                remaining=rem,half_widths=[str(Fraction(t,n)) for t in rem])


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    src=cli.add_mutually_exclusive_group(required=True)
    src.add_argument("--example",action="store_true")
    src.add_argument("--histogram",type=Path)
    cli.add_argument("--width",default="1/20")
    a=cli.parse_args()
    if a.example:
        out={"fictional_shared":plan({"11111111":10,"00000000":90},a.width),
             "fictional_separate":plan({"00000000":20,**{format(1<<i,"08b"):10 for i in range(8)}},a.width)}
    else:out=plan(parse(a.histogram.read_text(encoding="utf-8")),a.width)
    print(json.dumps(out,sort_keys=True,indent=2))
