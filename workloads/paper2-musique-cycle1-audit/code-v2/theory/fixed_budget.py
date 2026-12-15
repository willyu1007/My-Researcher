"""Exact fixed-r envelope and an independent dual circulation solver for prescribed sites."""
import numpy as np
from scipy.optimize import linprog
from finite_design import design,to_pairs


def realize(z,y,colors,r,eta,gamma=1,delta=0):
    if r<1 or int(r)!=r or eta<0:
        raise ValueError("invalid fixed size or radius")
    n=len(y)
    cap=2*(r-1)*eta
    obj=design(z,y,colors,cap,gamma,delta,fixed=True)
    lines=to_pairs(obj)
    c=obj["colors"]
    anchors=(r-1)*(1+max(c))
    X=np.zeros((3*n,anchors+3*n),dtype=np.int32)
    for k,color in enumerate(list(c.repeat(2))+list(c)):
        X[k,color*(r-1):(color+1)*(r-1)]=1
        X[k,anchors+k]=1
    lines["good"][:,1]+=2*eta
    cost=eta*(2*r-2*X[:2*n]@X[2*n:].T)
    return {**lines,"incidence":X,"penalty":cost,"eta":eta,"budget":r,"width":obj["width"]}


def dual(z,y,colors,r,eta,gamma=1,delta=0):
    """Maximum-weight balanced transfers. No primal witnesses, q_i, or slopes."""
    z,y=np.asarray(z,dtype=float),np.asarray(y,dtype=float)
    n=len(y)
    if not (n and len(colors)==n and len(z)==n+1 and min(z)>0 and
            np.all(z[:-1]<y) and np.all(y<z[1:]) and gamma>0 and delta>=0 and
            r>=1 and int(r)==r and eta>=0):
        raise ValueError("invalid grid")
    cap=2*(r-1)*eta
    left=(gamma+delta)/(y-z[:-1])
    right=(gamma+delta)/(z[1:]-y)
    links=[(i,j) for i in range(n) for j in range(n) if i!=j]
    m=len(links)
    objective=np.zeros(m+2*n)
    mat=np.zeros((2*n+1,m+2*n))
    for e,(i,j) in enumerate(links):
        cost=cap if colors[i]!=colors[j] else 0.
        objective[e]=(right[i] if j>i else left[i])*abs(y[i]-y[j])-cost
        mat[i,e],mat[j,e]=1,-1
        mat[n+i,e]=y[j]-y[i]
    objective[m:m+n]=left
    objective[m+n:]=right
    mat[n:2*n,m:m+n]=-np.eye(n)
    mat[n:2*n,m+n:]=np.eye(n)
    mat[-1,m+n:]=1
    rhs=np.zeros(2*n+1)
    rhs[-1]=1
    result=linprog(-objective,A_eq=mat,b_eq=rhs,bounds=(0,None),method="highs")
    if not result.success:
        raise RuntimeError(result.message)
    return {"width":-result.fun,"transfer":[[i+1,j+1,float(v)] for (i,j),v in zip(links,result.x) if v>1e-10],
            "positive":result.x[m:m+n].tolist(),"negative":result.x[m+n:].tolist(),
            "residual":float(np.abs(mat@result.x-rhs).max())}
