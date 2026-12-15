"""Checks for the analytical ray threshold, without new measurements."""
from collections import Counter
from itertools import product
from math import exp,log,fsum
from scale import Ray


def direct(p,x,y):
    out={}
    for first,second in product("BA","RCD"):
        total=[]
        start={0,1} if first=="B" else {0,2}
        end={0,1,2,{"R":3,"C":4,"D":5}[second]}
        def twice(v,k):
            return int(k//2 in v)*(1+int(2+k in v))
        for z in range(4):
            a,b=(fsum(p[i]*twice(v,i^z) for i in range(4)) for v in (start,end))
            total.append(x**a*y**b)
        out[first+second]=fsum(total)
    return out


def widths(r):
    rows=[]
    q=r.point()
    for k in [4,6,8,10,12,14,16]:
        delta=2.**-k
        l,t=r.window(q["d"]+delta)
        rows.append(dict(delta=delta,scaled_width=t-l,ratio=(t-l)/(q["width"]*delta**2)))
    return rows


def lattice(n):
    count=Counter()
    for a,b,c in product(range(n+1),repeat=3):
        d=n-a-b-c
        if d<0: continue
        u=a+b-c-d
        v=a-b+c-d
        w=a-b-c+d
        if not u<v<3*u or abs(w)>v: continue
        ray=Ray(v/u,w/u)
        power=u/n
        p=[k/n for k in (a,b,c,d)]
        if max(abs(x-y) for x,y in zip(p,ray.law(power),strict=True))>1e-12: raise ValueError("signs")
        count["rays"]+=1
        count["negative" if w<0 else "nonnegative"]+=1
        for x,y in product([1.01,1.2,2,3,7,50,122,2**16],[1.01,1.2,2,3,7,50,122]):
            z=direct(p,x,y)
            t,s=power*log(y)/2,power*log(x)/4
            if z["AC"]+1e-12*z["AC"]<z["AD"] or z["BC"]+1e-12*z["BC"]<max(z["BD"],z["BR"]):
                raise ValueError("dominance")
            for left,right,wins in (("AR","AC",ray.score(s,t)>0),
                                     ("AC","BC",power>ray.cut(s,t)[0])):
                if abs(log(z[left]/z[right]))<=1e-10:
                    count["near_ties"]+=1
                elif wins!=(z[left]>z[right]): raise ValueError("pair prediction")
                else: count["observations"]+=1
        # At an interior t, brackets must contain four strict winning types after tie identification.
        if power>ray.cap(): power=ray.cap()
        band=ray.window(power)
        if band:
            t=sum(band)/2
            low,high=ray.boundaries(t)
            def code(s):
                # Evaluate on a log scale for large powers.
                import place_noise
                vals=[]
                for name in ("BC","AC","AR"):
                    a1,b1=[place_noise.convolution(p,g) for g in place_noise.profiles(name)]
                    logits=[(4*s*i+2*t*j)/power for i,j in zip(a1,b1,strict=True)]
                    top=max(logits)
                    vals.append((top+log(fsum(exp(x-top) for x in logits)),name))
                vals.sort()
                return vals[-1][1]
            before=low*(1-1e-9)
            labels=[code(min(low/10,1e-4)),code(before),code((low+high)/2),code(2*high)]
            if labels!=["BC","AC","AR","AC"]:
                raise ValueError((a,b,c,d,labels))
            count["windows"]+=1
    return count


def run(n=20):
    r=Ray(7/6,.7)
    figures=widths(r)
    if abs(figures[-1]["ratio"]-1)>.002: raise ValueError("quadratic expansion")
    ranges=[]
    for d in (.38,.45,.5,.6,.68):
        pts=r.window(d)
        ranges.append(dict(d=d,ordinary=[exp(2*v/d) for v in pts] if pts else []))
    return dict(lattice=lattice(n),order=n,contact=r.point(),asymptotic=figures,ranges=ranges)


if __name__=="__main__":
    import os,sys
    from pathlib import Path
    from collect import audited
    if sys.argv[1:] not in (["record"],["check"]): raise ValueError("mode")
    results=run()
    audited(Path(os.environ["P516_SUPPLY"])/"checks/scale-boundary.json",results,sys.argv[1:]==["record"])
    print(results)
