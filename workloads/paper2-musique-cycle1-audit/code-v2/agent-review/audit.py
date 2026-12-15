"""Agreement, finite-frame yield and typed measurement. No arm or official labels."""
from collections import Counter,defaultdict
import json,math
import numpy as np
from layout import SIZES,ALLOC,STRATA,STAGES,complete,require
import reader,directions as dr
from panel import COMPLETE,RULES
from planning import Design
import screening
from analysis_q2 import wilson

TARGETS=("Q","C","S","X")
B=10000
SEED=5162026

def classify(r,uncertain=False):
    t=r["tier"]
    if t=="qualified":return "Q"
    return "U" if t=="unresolved" or (uncertain and t=="ambiguous") else "N"

def marks(r):
    return dict(Q=[r["tier"]=="qualified"],C=[r["tier"] in COMPLETE],
                S=[s["s"]=="S" for s in r["steps"]],
                X=[bool(s["incompatible"]) for s in r["steps"]])

def cross(a,b):
    x,y=marks(a),marks(b)
    return {t:np.bincount([2*i+j for i,j in zip(x[t],y[t],strict=True)],minlength=4).tolist() for t in TARGETS}

def measures(a):
    nn,ny,yn,yy=a.T
    n=a.sum(axis=-1)
    d=ny+yn
    positive=2*yy+d
    chance=(nn+yn)*(yn+yy)+(nn+ny)*(ny+yy)
    with np.errstate(invalid="ignore",divide="ignore"):
        return dict(raw=1-d/n,kappa=1-n*d/chance,
                    alpha=1-(2*n-1)*d/(positive*(2*n-positive)),
                    pos=2*yy/positive,neg=2*nn/(2*n-positive))

def summary(table,weighted=False):
    a=np.array([table],dtype=float)
    m={k:float(v[0]) if np.isfinite(v[0]) else None for k,v in measures(a).items()}
    if weighted:
        del m["alpha"] # fractional weights do not furnish the alpha finite-sample correction
    n=sum(table)
    return dict(cells=list(table),n=n,wilson_naive=wilson(table[0]+table[3],n)
                if n and not weighted else None,**m)

def est(by):
    strata=[by[s] for s in STRATA]
    require(set(by)==set(STRATA) and tuple(map(len,strata))==ALLOC,"wrong denominators")
    out=screening.summarize(SIZES,strata)
    out["pair_one_sided_upper"]=Design(SIZES,ALLOC).upper(out["pair_sample_range"][1])
    out["strata"]={s:{k:sum(any(t in v for t in pair) for pair in by[s])
                        for k,v in [("least","Q"),("most","QU")]} for s in STRATA}
    return out

def replicates(cluster):
    rng=np.random.default_rng(SEED)
    fixed=np.column_stack([rng.multinomial(n,np.full(n,1/n),size=B) for n in ALLOC])
    idx={v:i for i,v in enumerate(sorted(set(cluster)))}
    h=len(idx)
    groups=rng.multinomial(h,np.full(h,1/h),size=B)[:,[idx[c] for c in cluster]]
    return dict(pairs=fixed,linked=groups)

def distribution(tables):
    ans={}
    for k,v in measures(tables.astype(float)).items():
        good=v[np.isfinite(v)]
        ans[k]=dict(undefined=len(v)-len(good),
                    p025_p975=np.quantile(good,[.025,.975]).tolist() if len(good) else None)
    return ans

def agreement(plan,records,shard):
    a,b=records["a"],records["b"]
    rows=plan["rows"]
    keys=sorted(rows,key=lambda k:(rows[k]["pair"],rows[k]["side"]))
    crosses=[cross(a[k],b[k]) for k in keys]
    quality={k:(a[k]["tier"],b[k]["tier"]) for k in keys}
    tiers=Counter(x+" | "+y for x,y in quality.values())
    by_pair=[rows[k]["sub"] for k in keys[::2]]
    wt=replicates(by_pair)
    w=np.array([N/n for n,N in zip(ALLOC,SIZES) for i in range(n)])
    out={}
    keep={name:[i for i,k in enumerate(keys) if f(k)]
          for name,f in [("no_unresolved",lambda k:"unresolved" not in quality[k]),
                         ("drop_largest_source_component",lambda k:not rows[k]["largest_source"]),
                         ("no_prior_source",lambda k:not rows[k]["prior_text"]),
                         ("shares_prior_source",lambda k:rows[k]["prior_text"])]}
    for t in TARGETS:
        cells=np.array([v[t] for v in crosses],dtype=np.int64)
        paired=cells.reshape(-1,2,4).sum(axis=1)
        raw=summary(paired.sum(0).tolist())
        report=dict(raw=raw,weighted=summary((w@paired).tolist(),True),
                    strata={s:summary(g.sum(0).tolist()) for s,g in zip(STRATA,np.split(paired,[ALLOC[0]]))},
                    sensitive={k:summary(cells[i].sum(0).tolist()) for k,i in keep.items()},
                    resamples={k:distribution(v@paired) for k,v in wt.items()})
        if t=="Q":
            report["omit_packet_pairs"]={}
            for uid in sorted(set(shard[z][k] for z in ("a","b") for k in keys)):
                omitted={rows[k]["pair"] for k in keys if any(shard[z][k]==uid for z in ("a","b"))}
                subset=paired[[i+1 not in omitted for i in range(len(paired))]]
                report["omit_packet_pairs"][uid]=summary(subset.sum(0).tolist())
        out[t]=report
    return dict(cells_order="NN, NY, YN, YY",resamples=B,seed=SEED,sub_clusters=len(set(by_pair)),
                pre_tier_pairs=tiers,statistics=out)

def ledger(plan,cases,records,required):
    complete(plan)
    want=set(cases)
    require(set(records)==set(required) and set(plan["rows"])==want,"incorrect keys")
    for name,recs in records.items():
        require(set(recs)==want and all(r["id"]==k for k,r in recs.items()),"incomplete or foreign record")
    return {z:{k:uid for uid,packet in plan["packets"].items() if packet["role"]==z
               for k in packet["keys"]} for z in STAGES}

def counts(cases,sheet,shards):
    totals=Counter()
    decisions=Counter()
    tier=Counter()
    by=defaultdict(Counter)
    for k,r in sheet.items():
        item=dr.offsets(cases[k],r)
        hits=marks(r)
        n=dict(rows=1,**item,**{v:sum(x) for v,x in hits.items()})
        decisions.update(s["s"] for s in r["steps"])
        tier[r["tier"]]+=1
        totals.update(n)
        by[shards[k]].update(n)
    return dict(totals=totals,sheet_counts=by,tiers=tier,states=decisions)

def initial(plan,cases,records):
    shard=ledger(plan,cases,records,("a","b"))
    stats=agreement(plan,records,shard)
    counts_by={z:counts(cases,r,shard[z]) for z,r in records.items()}
    tally=sum((Counter(d["totals"]) for d in counts_by.values()),Counter())
    q=stats["statistics"]["Q"]["raw"]
    stats["lines"]={}
    for name,x,b in [("Q_kappa",q["kappa"],.65),("Q_agreement",q["raw"],.8)]+[
            (x,tally[x+"_ok"]/tally[x] if tally[x] else None,.98) for x in ("steps","quotes","pins")]:
        stats["lines"][name]=dict(value=x,minimum=b,meets=x>=b if x is not None else None)
    return dict(agreement=stats,counts=counts_by,submitted_offsets=tally,
                provenance="Codex model submissions only",human_provenance_verified=False,approval_issued=False)

def by_stratum(plan):
    sections={s:[[] for _ in range(n)] for s,n in zip(STRATA,ALLOC)}
    for k,v in sorted(plan["rows"].items(),key=lambda z:z[1]["side"]):
        layer=v["stratum"]
        sections[STRATA[layer]][v["pair"]-1-layer*ALLOC[0]].append(k)
    return sections

def yields(parts,rec,sensitivity=False):
    return est({s:[[classify(rec[k],sensitivity) for k in p] for p in g] for s,g in parts.items()})

def votes(plan,k,records):
    order=("b","a") if plan["rows"][k]["swap"] else ("a","b")
    pair=dict(zip(("A","B"),(records[z][k] for z in order)))
    votes=list(reader.items(pair))
    letters=records["f"][k]["verdict"]
    require(len(letters)==len(votes) and not set(letters)-set("VLXFU"),"missing bundle decisions")
    v={z:{} for z in order}
    for ch,(who,i,cat,j,b) in zip(letters,votes,strict=True):
        v[order[who=="B"]][(i,cat,j)]=ch
    return v

def mark_pair(rows,parts):
    # Only directions with both projections. Form the mean over both directions for one context.
    by={r["id"]:r for r in rows if r["direction"]=="a"}
    pairs={r["id"]:r for r in rows if r["direction"]=="b"}
    require(set(by)==set(pairs),"lost a direction")
    def val(k):
        if k not in by:
            return None
        scores=[r[k]["baseline"] for r in (by,pairs)]
        if any(r["excerpt_original"] is None for r in scores):
            return None
        return tuple(sum(t[rule]["score"] for t in scores)/2 for rule in ("binding_new","excerpt_original"))
    x=[[[val(k) for k in p] for p in parts[s]] for s in STRATA]
    return dict(contexts=sum(v is not None for h in x for p in h for v in p),
                **screening.paired(SIZES,x,replicates=B,seed=SEED))

def strata_table(items,parts):
    tables={}
    for phase,groups in [("pre",["both_Q","one_Q","both_C_only"]),("common",["qualified","supported_only"])]:
        out=tables[phase]={}
        relevant=[x for x in items if x["phase"]==phase]
        for label in groups+["all"]:
            values=[x for x in relevant if label=="all" or x["level"]==label]
            out[label]={"paired_macro_new_minus_original":mark_pair(values,parts)}
            for direction in ("a","b","both"):
                subset=[r for r in values if direction=="both" or r["direction"]==direction]
                out[label][direction]={style:dr.tabulate(subset,style)
                        for style in (("baseline","split","broad") if direction=="both" else ("baseline",))}
    return tables

def final(plan,cases,records):
    shard=ledger(plan,cases,records,(*STAGES,"f"))
    parts=by_stratum(plan)
    rec={**records,"f":{k:v["record"] for k,v in records["f"].items()}}
    estimates={z:yields(parts,r) for z,r in rec.items()}
    tally={z:counts(cases,rec[z],shard["j"]) for z in ("j","f")}
    transitions=Counter()
    coverage=Counter()
    semantics=Counter()
    changes=Counter()
    dirs={str(s):[] for s in (0,2)}
    private={}
    for k,c in cases.items():
        v=votes(plan,k,records)
        s={z:dr.sheet(r[k]) for z,r in rec.items()}
        tiers=[s[z]["tier"] for z in ("a","b","j","f")]
        transitions[" | ".join(tiers)]+=1
        for z in ("a","b"):
            semantics.update(cat+" "+ch for (_,cat,_),ch in v[z].items())
        a,b,j,f=tiers
        ca,cb=a in COMPLETE,b in COMPLETE
        cf=f in COMPLETE
        pattern=("both" if cb else "a_only") if ca else ("b_only" if cb else "neither")
        coverage[pattern]+=1
        coverage["post_complete_"+pattern]+=int(cf)
        changes["whole_record_changed"]+=rec["j"][k]!=rec["f"][k]
        changes["tier_changed"]+=j!=f
        changes["both_complete_exit"]+=ca and cb and not cf
        changes["same_initial_no_Q_to_Q"]+=a!="qualified" and b!="qualified" and f=="qualified"
        changes["same_initial_incomplete_to_complete"]+=not ca and not cb and cf
        private[k]=dict(tiers=tiers,votes={z:{"|".join(map(str,i)):x for i,x in by.items()} for z,by in v.items()})
        if not ca or not cb:
            continue
        level=["both_C_only","one_Q","both_Q"][(a=="qualified")+(b=="qualified")]
        for who,other in (("a","b"),("b","a")):
            letters=[v[who][(i,"accepted",1)] for i in range(1,len(c["steps"])+1)]
            for phase,g,ref in [("pre",level,s[other]["ref"]),("common",f,s["f"]["ref"])]:
                if ref is None:continue
                for slack,data in dirs.items():
                    output=dr.entry(c,s[who]["ref"],ref,letters,int(slack))
                    data.append(dict(output,phase=phase,level=g,direction=who))
    summaries={slack:strata_table(data,parts) for slack,data in dirs.items()}
    report=dict(provenance="Codex model submissions only",human_provenance_verified=False,approval_issued=False,
                yield_by_reader=estimates,final_include_ambiguous_as_unknown=yields(parts,rec["f"],True),
                counts=tally,transitions=transitions,coverage=coverage,changes=changes,assessments=semantics,
                comparisons=summaries)
    return report,dict(rows=private,directions=dirs)
