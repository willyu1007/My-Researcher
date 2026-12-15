"""Post hoc finite price scan with separate exact strictness certificates."""
from math import isqrt
import os,sys
from pathlib import Path
import place_noise as noise

SCALE=1<<160


def roots():
    a=b=2*SCALE
    terms=[]
    for j in range(112):
        a,b=isqrt(a*SCALE),isqrt(b*SCALE-1)+1
        terms.append((a,b))
    return terms


ROOTS=roots()


def power(i,n):
    """Enclose SCALE * 2**(i/n). Truncated binary expansion and a positive tail."""
    e,r=divmod(i,n)
    a=b=SCALE<<e
    if not r: return a,b
    for l,h in ROOTS:
        bit,r=divmod(2*r,n)
        if bit:
            a,b=(a*l)//SCALE,(b*h+SCALE-1)//SCALE
        if not r: return a,b
    return a,(b*ROOTS[-1][1]+SCALE-1)//SCALE


def certify(d,j,fixed):
    """Count by cells directly, independently of the vectorized price scan."""
    n=sum(d)
    result=[]
    for k in fixed:
        upper={}
        lower={}
        for code in ("BR","BC","BD","AR","AC","AD"):
            a=b=0
            for z in range(4):
                score=0
                for e,c in enumerate(d):
                    u=z^e
                    g=int(u<2)+int(u==0) if code[0]=="A" else 1
                    h=1+int(u in (0," RCD".index(code[1])))
                    score+=c*(k*g+32*j*h)
                l,r=power(score,512*n)
                a+=l
                b+=r
            lower[code]=a
            upper[code]=b
        winner=max(lower,key=lower.get)
        if any(v>=lower[winner] for code,v in upper.items() if code!=winner):
            raise ValueError("no certified strict winner")
        result.append(winner)
    return result


def search(d,grid=range(1,193)):
    import numpy as np
    n=sum(d)
    p=[w/n for w in d]
    codes=noise.ACTIONS
    early,late=[np.array([noise.convolution(p,noise.profiles(t)[i]) for t in codes]) for i in range(2)]
    x=np.arange(8193)/512
    base=np.exp2(early[:,:,None]*x)
    out=dict(max_changes=0,hits=0,counts=list(d))
    best=-1
    for j in grid:
        v=np.log2(np.einsum("ijk,ij->ik",base,np.exp2(late*j/16)))
        rank=np.argsort(v,axis=0)
        idx=rank[-1]
        col=np.arange(len(idx))
        gap=v[idx,col]-v[rank[-2],col]
        distinct=np.flatnonzero(gap>1e-11)
        if not len(distinct): continue
        cuts=np.flatnonzero(np.diff(idx[distinct]))+1
        out["max_changes"]=max(out["max_changes"],len(cuts))
        if len(cuts)<3: continue
        if len(cuts)>3: raise ValueError("inspect switch count")
        out["hits"]+=1
        groups=np.split(distinct,cuts)
        k=[int(g[np.argmax(gap[g])]) for g in groups]
        worst=min(gap[k])
        if worst>best:
            best=worst
            out["witness"]=dict(j=j,k=k,codes=[codes[idx[i]] for i in k])
    if best>0:
        w=out["witness"]
        if certify(d,w["j"],w["k"])!=w["codes"]: raise ValueError("inconsistent grid")
    return out


def laws(table,language):
    for name in ("first","fraction","literal"):
        m=table["check"]["policies"][name]
        if m["attempted"]!=m["answered"]: raise ValueError("incomplete reporter")
        a,b,u=m["property"],m["condition"],m["all"]
        yield name,[u,a-u,b-u,m["attempted"]-a-b+u]
    for k in ("train","cal","test","confirmed"):
        yield k,language[k]["order"]["table"]


if __name__=="__main__":
    from collect import audited,read
    if sys.argv[1:] not in (["record"],["check"]): raise ValueError("mode")
    base=Path(os.environ["P516_SUPPLY"])/"checks"
    m=read(base/"column-pairs.json")
    l=read(base/"place-results.json")["language"]
    result={k:search(d) for k,d in laws(m,l)}
    audited(base/"measured-grid.json",result,sys.argv[1:]==["record"])
    print(result)
