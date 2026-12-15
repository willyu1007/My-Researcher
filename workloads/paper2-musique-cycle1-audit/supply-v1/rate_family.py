"""Read frozen source-only registrations and check sharp costs at fixed targets.

The anonymized output contains integer gain arrays, frequencies and numeric
certificates only. Run verification without optimizing or accessing any article.
"""
from collections import Counter,defaultdict
from fractions import Fraction as F
from itertools import permutations
from pathlib import Path
from functools import lru_cache
import os
import sys

from collect import audited,read
from public_sample import require
from finite_rate import compress,slates,certify,confirm,upper_floors
from information import TARGETS,jsonable


def from_orders(offers,docs):
    require(len(docs)>=4 and offers,"need two floors and conditions")
    def prefix(selected):
        return tuple(sum(1 for i in range(1,3) if all(any(not w-selected for w in step)
                         for step in row[:i])) for row in offers)
    gain={frozenset(p[:j]) for p in permutations(docs,4) for j in (2,4)}
    cache={s:prefix(s) for s in gain}
    columns=set()
    for v in permutations(docs,4):
        columns.add(tuple(zip(cache[frozenset(v[:2])],cache[frozenset(v)])))
    return compress(columns)


def records(root):
    from swap_registry import process,common
    cases,sel,groups,(a,b),values,stats=process(root)
    result=[]
    for name,group in groups.items():
        if "skip" in group:
            continue
        rows=group["requests"]
        ids=[name+"."+str(j) for j in range(len(rows))]
        docs=sorted(cases[ids[0]]["pool"])
        record=dict(qualified=all(values["requests"][k]["matched"] for k in ids))
        for key,off in [
            ("authored",[[[{row[tag]["quote"][0]}] for tag in ("a","b")] for row in rows]),
            ("dual",[common(a[k],b[k]) for k in ids])
        ]:
            gains=slates(off,docs)
            require(from_orders(off,docs)==gains,"order enumeration discrepancy")
            earlier=values["geometry"][name][key]
            for j,k in enumerate(("at2","at4")):
                cap=[max(sum(sorted((x[j] for x in y),reverse=True)[:r]) for y in gains)
                     for r in range(1,len(rows)+1)]
                require(cap==earlier[k],"budget capacity changed")
            record[key]=(gains,earlier["cuts"])
        result.append(record)
    require(len(result)==79 and sum(x["qualified"] for x in result)==63,"incorrect group counts")
    return result


def schedules(a):
    m=len(a[0])
    uniform=(F(1,m),)*m
    jobs={"u"+str(j+1):(uniform,u) for j,u in enumerate(TARGETS)}
    rank=tuple(F(2*i,m*(m+1)) for i in range(m,0,-1))
    for j,p in enumerate(permutations(rank)):
        jobs["p"+str(j+1)]=(p,upper_floors(a,p))
    return jobs


def collection(entries):
    unique={}
    counts=Counter()
    for record in entries:
        row=[]
        for tag in ("authored","dual"):
            key=record[tag]
            row.append(key)
            unique[key]=0
        counts[record["qualified"],*row]+=1
    jobs=[]
    for j,(a,flag) in enumerate(sorted(unique)):
        unique[a,flag]=j
        solutions={k:certify(a,*args) for k,args in schedules(a).items()}
        jobs.append(dict(columns=a,lawful=flag,solutions=solutions))
    rows=[dict(matched=ok,authored=unique[i],dual=unique[j],count=n)
          for (ok,i,j),n in sorted(counts.items())]
    return jsonable(dict(problems=jobs,frequencies=rows))


def verify(archive):
    found={}
    flags=Counter()
    width=F(0)
    for j,y in enumerate(archive["problems"]):
        require(type(y["lawful"]) is bool,"missing universality indicator")
        a=compress(y["columns"])
        require(1<len(a[0])<=3 and jsonable(a)==y["columns"],"altered gain table")
        jobs=schedules(a)
        sol=y["solutions"]
        require(set(jobs)==set(sol),"missing result")
        sizes=[]
        for k,(p,u) in jobs.items():
            bound=confirm(a,p,u,sol[k])
            status=sol[k]["status"]
            if "flags" in sol[k]:
                flags[str(sol[k]["flags"]["price_exit"])+"/"+str(sol[k]["flags"]["weight_exit"])]+=1
            if k.startswith("p"):
                sizes.append(status=="zero")
            if bound is not None and status!="unresolved":
                width=max(width,bound[1]-bound[0])
            found[j,k]=(status,bound)
        require(all(sizes)==y["lawful"],"capacity and no-cost priority differ")
    active=set()
    for r in archive["frequencies"]:
        keys=r["authored"],r["dual"]
        require(all(type(i) is int and 0<=i<len(archive["problems"]) for i in keys)
                and len({len(archive["problems"][i]["columns"][0]) for i in keys})==1 and
                type(r["matched"]) is bool and type(r["count"]) is int and r["count"]>0,"invalid table counts")
        active.update(keys)
    require(active==set(range(len(archive["problems"]))),"unused table")
    return found,width,flags


def report(archive):
    values,width,flags=verify(archive)
    output={}
    for key in ("authored","dual"):
        for cohort in ("all","matched"):
            stats=defaultdict(Counter)
            table=Counter()
            for freq in archive["frequencies"]:
                if cohort=="matched" and not freq["matched"]:
                    continue
                j,n=freq[key],freq["count"]
                v=archive["problems"][j]
                table.update(dict(total=n,universal=n*v["lawful"]))
                possible=set()
                for job in v["solutions"]:
                    z,b=values[j,job]
                    prior=job[0]=="p"
                    s=stats["priorities" if prior else job]
                    s.update({z:n,"total":n})
                    if b is not None and z!="unresolved":
                        s.update(dict(finite=n,lower=n*b[0],upper=n*b[1]))
                        s["max"]=max(s["max"],b[1])
                    if prior:
                        possible.add(z)
                for z in possible:
                    table["any_"+z]+=n
                table["failure_profile_"+"-".join(sorted(possible))]+=n
            for stat in stats.values():
                if stat["finite"]:
                    stat["mean_lo"]=float(stat.pop("lower")/stat["finite"])
                    stat["mean_hi"]=float(stat.pop("upper")/stat["finite"])
                    stat["max"]=float(stat["max"])
            output[key+"/"+cohort]=dict(stats,families=table)
    output["counts"]=dict(tables=len(archive["problems"]),jobs=len(values),
                          cases=Counter(z for z,b in values.values()),optimizers=flags,
                          max_resolved_width=float(width))
    return output


def run(root,mode):
    path=root/"checks/rate-certificates.json"
    if mode=="capture":
        job=collection(records(root))
        audited(path,job,True)
    elif mode=="check":
        entries=records(root)
        job=read(path)
        old=Counter()
        for r in job["frequencies"]:
            keys=[(compress(job["problems"][r[k]]["columns"]),job["problems"][r[k]]["lawful"])
                  for k in ("authored","dual")]
            old[r["matched"],*keys]+=r["count"]
        require(old==Counter((r["qualified"],r["authored"],r["dual"]) for r in entries),"changed supports")
    else:
        require(mode=="portable","bad mode")
        job=read(path)
    r=report(job)
    print(r["counts"])
    for key in ("authored/all","dual/all","dual/matched"):
        print(key,r[key]["families"],r[key]["priorities"])
    audited(root/"checks/rate-family.json",r,mode=="capture")


if __name__=="__main__":
    run(Path(os.environ["P516_SUPPLY"]),sys.argv[1])
