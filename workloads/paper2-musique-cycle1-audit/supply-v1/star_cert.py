"""Fallback after three broad intervals. Fixed array, no pricing formula from the proposed theorem."""
from collections import defaultdict,Counter
from fractions import Fraction as F
from pathlib import Path
import os,sys

import star_audit as a
import finite_rate as fr
from collect import read,audited
from public_sample import require,sha
from information import jsonable


def axis(r,u):
    # Enumerate small rational late prices at zero early price. Test every profile
    # by averaging ALL labelled columns with that multiset, then certify exactly.
    cols,p=a.problem(r)
    classes=defaultdict(list)
    for j,v in enumerate(cols):
        classes[tuple(sorted(v))].append(j)
    for y in sorted(set(F(i,j) for i in range(1,21) for j in range(1,i+1))):
        weights={z:sum(y**b for t,b in z) for z in classes}
        peak=max(weights.values())
        for z,mass in weights.items():
            if mass!=peak or sum(y**b*b for t,b in z)!=2*u[1]*mass:
                continue
            if sum(y**b*t for t,b in z)<2*u[0]*mass:
                continue
            ids=classes[z]
            joint=[[y**v[i][1]/(mass*len(ids)) if j in ids else F(0)
                  for j,v in enumerate(cols)] for i in range(2*r)]
            if list(map(sum,joint))!=p:
                continue
            result=dict(status="positive",joint=joint,faces=[],exp=[1,y],scale=[2*r/mass]*(2*r))
            lo,hi=fr.confirm(cols,p,u,result)
            if hi-lo<F(1,10**25):
                return result
    return None


def run(root,capture):
    path=root/"checks/star-channels.json"
    cert=read(path)
    hist=read(root/"checks/star.json")
    require(sha(path.read_bytes())==hist["cost"]["sha"],"source changed")
    out={}
    peak=0
    for k,z in cert.items():
        size,u,v=k.split()
        n,target=int(size),(F(u),F(v))
        if z["status"]=="unresolved":
            z=axis(n,target)
            require(z is not None,"no feasible combination")
            out[k]=z
        lo,hi=a.interval(n,target,z)
        peak=max(peak,hi-lo)
    require(len(out)==hist["cost"]["programs"]["unresolved"],"wrong support")
    print(list(out),len(cert),float(peak))
    audited(root/"checks/star-axis.json",jsonable(dict(cert=out,proof=hist["cost"]["sha"],width=peak,
                code=sha(Path(__file__).read_bytes()))),capture)


if __name__=="__main__":
    require(sys.argv[1:] in (["record"],["check"]),"mode")
    run(Path(os.environ["P516_SUPPLY"]),sys.argv[1]=="record")
