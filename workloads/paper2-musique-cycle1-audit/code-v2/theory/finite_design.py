"""The prescribed-site LP and its uniform-cardinality realization.
The program solves one specified partition. All singleton classes allow any merging.
"""
from fractions import Fraction
from math import lcm
import itertools
import numpy as np
from scipy.optimize import linprog
from scipy.sparse import coo_matrix


def design(z,y,colors,E,gamma=1,delta=0,fixed=False):
    n=len(y)
    z,y=np.asarray(z,dtype=float),np.asarray(y,dtype=float)
    if (len(z)!=n+1 or n<1 or len(colors)!=n or min(gamma,z[0])<=0 or min(E,delta)<0 or
             not ((z[:-1]<y)&(y<z[1:])).all()):
        raise ValueError("invalid prescribed sites")
    ids={name:k for k,name in enumerate(dict.fromkeys(colors))}
    use=np.array([ids[c] for c in colors])
    m=len(ids)
    tau=gamma+delta
    left=tau/(y-z[:-1])
    right=tau/(z[1:]-y)
    # Variables s, q, directed costs, W. Sparse matrices keep the triangle system small.
    size=2*n+m*m+1
    col=lambda u,v: 2*n+u*m+v
    rows=[]
    cols=[]
    vals=[]
    rhs=[]
    def limit(entries,val):
        for k,w in entries:
            rows.append(len(rhs))
            cols.append(k)
            vals.append(w)
        rhs.append(val)
    bounds=[(v,None) for v in left]+[(0,0)]+[(None,None)]*(n-1)
    for u,v in itertools.product(range(m),repeat=2):
        bounds.append((0,0) if u==v else (E,E) if fixed else (0,2*E))
        if v>u:
            limit([(col(u,v),1),(col(v,u),1)],2*E)
    if not fixed:
        for u,v,w in itertools.permutations(range(m),3):
            limit([(col(u,w),1),(col(u,v),-1),(col(v,w),-1)],0)
    bounds.append((0,None))
    for i in range(n):
        limit([(i,1),(size-1,-1)],-right[i])
        for j in range(n):
            if j==i:
                continue
            dt=y[j]-y[i]
            limit([(n+i,1),(n+j,-1),(i,dt),(col(use[i],use[j]),-1)],
                  -abs(dt)*(right[i] if dt>0 else left[i]))
    matrix=coo_matrix((vals,(rows,cols)),shape=(len(rhs),size)).tocsr()
    objective=np.zeros(size)
    objective[-1]=1
    r=linprog(objective,A_ub=matrix,b_ub=rhs,bounds=bounds,method="highs")
    if not r.success:
        raise RuntimeError(r.message)
    return {"width":r.fun,"s":r.x[:n],"q":r.x[n:2*n],"d":r.x[2*n:-1].reshape(m,m),
            "y":y,"z":z,"colors":use,"left":left,"right":right,"delta":delta}


def to_pairs(result):
    """Realize the two witnesses for each rival as affine lines with a penalty table."""
    y=result["y"]
    s=result["s"]
    bad=np.column_stack((s,result["q"]-s*y))
    good=np.repeat(bad,2,axis=0)
    adjustment=np.column_stack((-result["left"],result["right"])).reshape(-1)
    good[:,0]+=adjustment
    good[:,1]-=result["delta"]+adjustment*y.repeat(2)
    c=result["colors"]
    p=result["d"][c.repeat(2)[:,None],c[None,:]]
    return {"good":good,"bad":bad,"penalty":p}


def block_embed(result,limit=40000):
    """Rationalize a small LP solution and build literal incidence. Fail if quantization
    would exceed memory or disagree with the input solution, rather than approximate silently.
    """
    model=to_pairs(result)
    p=model["penalty"]
    n=len(result["y"])
    den=lcm(*(Fraction(float(t)).limit_denominator(10000).denominator for t in p.flat))
    if den>100000 or not np.allclose(p*den,np.rint(p*den),atol=1e-8,rtol=0):
        raise ValueError("not a small rational solution")
    d=np.rint(p*den).astype(int)
    J=max(1,d.max())
    r=n*J+1
    if 3*n*r>limit:
        raise ValueError("large block instance, use the abstract penalty table")
    items=np.zeros((3*n,3*n*r),dtype=int)
    for i in range(n):
        items[2*n+i,i*r:(i+1)*r]=1
    for k in range(2*n):
        for i in range(n):
            items[k,i*r:i*r+J-d[k,i]]=1
        start=(n+k)*r
        items[k,start:start+r-items[k].sum()]=1
    eta=.5/den
    penalty=eta*(2*r-2*items[:2*n]@items[2*n:].T)
    model["good"][:,1]+=(r-J)/den
    return {**model,"penalty":penalty,"incidence":items,"eta":eta,"budget":int(r)}
