"""Run bounded numerical falsification checks. The algebra is proved in the note."""
from itertools import combinations,product
from pathlib import Path
from fractions import Fraction
import json,sys,csv
import numpy as np
from robust_path import construct,profile,hvalue,effective_constant
from finite_design import design,to_pairs,block_embed
from independent_lp import min_width
from exact_example import verify_example
from fixed_budget import realize,dual

OUT=Path(__file__).resolve().parents[2]/".run_cache"/"qualification-v2-theory"


def robust_threshold(nominal,incidence,fidelity,eta):
    """Least fidelity achievable by some maximizing action, including adversarial ties."""
    v=np.asarray(nominal)
    x=np.asarray(incidence)
    distance=np.abs(x[:,None]-x[None,:]).sum(axis=2)
    possible=(v[:,None]+eta*distance>=v[None,:]).all(axis=1)
    return float(np.min(np.asarray(fidelity)[possible]))


def exhaustive(alphabet=(-1,0,1),ts=(.5,1,2,3),radii=(0,.5,1)):
    x=np.array([[int(j in a) for j in range(4)] for a in combinations(range(4),2)])
    weights=np.array(list(product(alphabet,repeat=4)))
    vertices=np.array(list(product((-1,1),repeat=4)))
    endpoints=vertices@x.T
    labels=np.array(list(product((False,True),repeat=6)))[1:-1]
    dist=np.abs(x[:,None,:]-x[None,:,:]).sum(axis=2)
    count=miss=tie=positive=0
    for t in ts:
        # Collapse repeated nominal vectors only after exact integer/dyadic evaluation.
        nominal=(weights[:,None,:]*t+weights[None,:,:]).reshape(-1,4)@x.T
        unique,copies=np.unique(nominal,axis=0,return_counts=True)
        for eta in radii:
            literal=unique[:,None,:]+endpoints[None,:,:]*eta
            table=unique[:,:,None]-unique[:,None,:]-dist[None,:,:]*eta
            for mask in labels:
                direct=(literal[:,:,mask].max(axis=2)-literal[:,:,~mask].max(axis=2)).min(axis=1)
                cert=table[:,mask,:][:,:,~mask].max(axis=1).min(axis=1)
                miss+=int(copies[direct!=cert].sum())
                tie+=int(copies[cert==0].sum())
                positive+=int(copies[cert>0].sum())
                count+=len(nominal)
    if miss:
        raise ValueError(f"finite gap mismatch {miss}")
    return {"configurations":count,"mismatches":miss,"strict_guarantees":positive,
            "worst_ties":tie,"strict_failures":count-tie-positive,"vertices":len(vertices),
            "labelings":len(labels),"weight_vectors_per_channel":len(weights),
            "t":list(ts),"radius":list(radii)}


def check_sites(z,y,colors,E,gamma,delta):
    n=len(y)
    L=z[-1]-z[0]
    M=len(set(colors))
    tau=gamma+delta
    K=effective_constant(tau,M,E)
    w0=min_width(z,y,colors,E,gamma,delta)
    f=design(z,y,colors,E,gamma,delta,fixed=True)
    g=design(z,y,colors,E,gamma,delta)
    lower=max(K*n*n,4*tau*n)/L
    if abs(w0-f["width"])>1e-6 or w0+1e-6<g["width"] or g["width"]+1e-6<lower:
        raise ValueError((z,y,w0,f,g,lower))
    for model in [f,g]:
        m=to_pairs(model)
        if (min(hvalue(m,z))<gamma-1e-6 or max(hvalue(m,y))>-delta+1e-6
            or np.ptp(m["good"][:,0])>model["width"]+1e-6
            or profile(m["penalty"])[1]>E+1e-6):
            raise ValueError("finite witness mismatch")
    # Keep the same across-class cap by choosing an integer r and the matching per-item radius.
    r=2+n%5
    eta=E/(2*(r-1))
    bound=dual(z,y,colors,r,eta,gamma,delta)
    model=realize(z,y,colors,r,eta,gamma,delta)
    if (abs(bound["width"]-w0)>1e-6 or bound["residual"]>1e-6
        or not np.all(model["incidence"].sum(axis=1)==r)
        or min(hvalue(model,z))<gamma-1e-6 or max(hvalue(model,y))>-delta+1e-6):
        raise ValueError("circulation or prescribed-r realization mismatch")
    return {"r":r,"eta":eta,"dual_width":bound["width"],"dual_residual":bound["residual"],"n":n,"M":M,"E":E,"gamma":gamma,"delta":delta,
            "lower_bound":lower,"geometry":g["width"],"fixed_width":f["width"],"pair_width":w0}


def main():
    rng=np.random.default_rng(516)
    exact=verify_example()
    direct=exhaustive()
    regular=irregular=0
    verified=0
    table=[]
    exact_grid=0
    max_error=0
    for n in (1,2,3,4,5,7,8,10,12,16):
        for M in sorted({1,2,min(4,n),n}):
            for E in (0,.25,.5,1,1.5,2,2.5,3,4,5,7.5,16):
                for gamma,delta in ((1,0),(.5,.25)):
                    mod=construct(n,M,E,gamma,delta,A=.5,L=2)
                    z,y=mod["good_points"],mod["bad_points"]
                    t=gamma+delta
                    K=mod["K"]
                    width=np.ptp(mod["good"][:,0])
                    # Independent recomputation from literal source membership.
                    x=mod["incidence"]
                    p=np.abs(x[:2*n,None,:]-x[None,2*n:,:]).sum(axis=2)*mod["eta"]
                    if not np.array_equal(p,mod["penalty"]):
                        raise ValueError("membership penalty mismatch")
                    gotM,gotE=profile(p)
                    if gotM>M or gotE>E:
                        raise ValueError("profile allowance exceeded")
                    err=max(np.abs(hvalue(mod,z)-gamma).max(),np.abs(hvalue(mod,y)+delta).max(),
                            abs(2*width-4*t*n-K*n*(n-1)))
                    max_error=max(err,max_error)
                    if err>1e-7:
                        raise ValueError("upper construction failed")
                    verified+=1
                    if n>10 or delta or (n==1 and M==2):
                        continue
                    row=check_sites(z,y,[i%M for i in range(n)],E,gamma,delta)
                    if row["fixed_width"]>width+1e-6:
                        raise ValueError("explicit solution contradicts LP")
                    is_exact=any((n-1)%d==0 and abs(K-(4*t/d-2*E/(d*d)))<1e-10 for d in range(1,n+1))
                    is_exact |= (n-1)%M==0 and abs(K-4*t/M)<1e-10
                    if is_exact:
                        if abs(row["geometry"]-width)>1e-6:
                            raise ValueError("grid equality failed")
                        exact_grid+=1
                    table.append(dict(kind="regular",**row,construction=width,predicted_equality=is_exact))
                    regular+=1
    for j in range(300):
        n=int(rng.integers(1,11))
        M=int(rng.integers(1,n+1))
        pts=np.cumsum(rng.integers(1,21,2*n+1))/10
        z,y=pts[::2],pts[1::2]
        colors=rng.integers(0,M,n)
        row=check_sites(z,y,colors,float(rng.choice([0,.25,1,2,3,5,10])),float(rng.choice([.25,.5,1,2])),.25*(j%3))
        table.append(dict(kind="irregular",**row,construction=None,predicted_equality=False))
        irregular+=1
    stats={"source_box":direct,"rational_example":exact,"constructive_instances":verified,
           "max_endpoint_or_width_error":float(max_error),"uniform_grids":regular,
           "irregular_grids":irregular,"grid_equalities_checked":exact_grid,
           "two_LP_max_discrepancy_fixed_costs":max(float(abs(row["pair_width"]-row["fixed_width"])) for row in table),
           "circulation_max_discrepancy":max(float(abs(row["pair_width"]-row["dual_width"])) for row in table),
           "max_circulation_residual":max(row["dual_residual"] for row in table),
           "directed_improvements":sum(bool(row["geometry"]+1e-6<row["pair_width"]) for row in table),
           "checks":"All comparisons passed at stated tolerances. The random grids are falsification probes, not sampling estimates.",
           "seed":516}
    OUT.mkdir(parents=True,exist_ok=True)
    with (OUT/"grids.csv").open("w") as f:
        w=csv.DictWriter(f,fieldnames=list(table[0]))
        w.writeheader()
        w.writerows(table)
    (OUT/"verification.json").write_text(json.dumps(stats,indent=2)+"\n")
    print(json.dumps(stats,indent=2))


if __name__=="__main__":
    main()

