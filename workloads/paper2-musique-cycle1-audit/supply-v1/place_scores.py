"""Exact, budgeted and paired readouts of the frozen place ledger."""
from collections import Counter,defaultdict
from random import Random
from pathlib import Path
from math import fsum
import sys,re,os

import places,place_fit as fit,place_packets as packets,place_noise as noise,place_reader
import frames
from public_sample import require,sha
from collect import audited,read
from measures import agreement


def ids(ledger,pair,z):
    return places.readout(ledger,pair[z//2]["name"],places.Y[z%2])


def truth(deck,row,flip):
    i,z=row["i"],row["z"]
    d=places.ledger(deck[i],i,flip)
    j,k=ids(d,deck[i],z)
    _,h=ids(d,deck[i],z^1)
    return [f"r{j+1}",f"r{k+1}",d[k]["population"],f"r{h+1}",d[h]["population"]]


def compare(target,resp,audit):
    x=resp if type(resp)==list else [None]*5
    res=dict(given=type(resp)==list,first=target[0]==x[0],second=target[1]==x[1],
             answer=target[2]==x[2],match=x[:3]==target[:3])
    if audit:
        res.update(rival=x[3:]==target[3:],complete=x==target)
    return res


def route(ledger,pair,j,kind):
    a,b=ids(ledger,pair,j)
    c,_=ids(ledger,pair,j^2)
    _,d=ids(ledger,pair,j^{"R":1,"C":2,"D":3}[kind])
    return list(dict.fromkeys([a,b,c,d]+list(range(6))))


def assess(ledger,pair,z,order):
    a,b=ids(ledger,pair,z)
    early,late=order[:2],order[:4]
    return dict(first=a in early,whole=a in early and b in early,answer_visible=b in early,
                last_first=a in late,last=a in late and b in late,answer_last=b in late)


def interpreter(records,m,w):
    rows=[]
    for v in records:
        if type(v["text"])!=str:
            continue
        tok=fit.raw(v)
        raw=fit.predict(m,w,tok)
        a,b=fit.choose(raw)
        x,y=packets.indices(v["t"])
        wanted=2*x+y
        rows.append(dict(id=(v["a"],v["j"]),pattern=frames.key(tok),literal=frames.key(v["text"]),
                         label=wanted,first=wanted,last=wanted^3,
                         order=(2*a+b)^wanted,place_tie=raw[0]==raw[1],time_tie=raw[2]==raw[3],
                         arm=v["split"],style=packets.VOICE[(int(v["a"][1:])-1)%8]))
    return rows


def clues(group):
    n=len(group)
    if not n:
        return dict(n=0)
    out=dict(n=n,shapes=len({v["pattern"] for v in group}),surface=len({v["literal"] for v in group}))
    for s in ("first","last","order"):
        errors=Counter(v[s] for v in group)
        counts=[errors[i] for i in range(4)]
        p=[z/n for z in counts]
        out[s]=dict(table=counts,p=p,subject_correct=counts[0]+counts[1],year_correct=counts[0]+counts[2],
                    both=counts[0],info=noise.info(p),maxima=noise.maximum(p),
                    correlation=p[0]-sum(p[:2])*(p[0]+p[2]))
    out.update(place_tie=sum(v["place_tie"] for v in group),time_tie=sum(v["time_tie"] for v in group))
    return out


def metrics(scores):
    bins={part:[q for q in scores if q["arm"]==part] for part in ("train","cal","test")}
    out={k:clues(rows) for k,rows in bins.items()}
    hold=bins["test"]
    for s in ("pattern","literal"):
        for k in ("train","cal"):
            seen={r[s] for r in bins[k]}
            out["outside_"+k+"_"+s]=clues([q for q in hold if q[s] not in seen])
    out["writers"]={k:clues([q for q in hold if q["id"][0]==k]) for k in sorted({v["id"][0] for v in hold})}
    out["contexts"]={k:clues([q for q in hold if q["style"]==k]) for k in packets.VOICE}
    return out


def priced(metrics):
    held=metrics["test"]["order"]["p"]
    cal=metrics["cal"]["order"]["p"]
    out={}
    for name,p in dict(joint=cal,product=noise.product(cal),assumed_clean=[1,0,0,0]).items():
        points=[]
        regrets=[]
        for x in (1,2,4,8,16,64):
            for y in (1,2,4,16):
                policy=noise.best(p,x,y)
                result=noise.performance(policy,held)
                opt=noise.best(held,x,y)
                gap=opt["price"]-result["net"]
                require(gap>=-1e-11,"negative excess")
                regrets.append(max(0.,gap))
                points.append(dict(**policy,selected=noise.performance(policy,p),held=result,
                                   hindsight=opt["price"],leader=opt["action"],regret=regrets[-1]))
        out[name]=dict(law=p,mean=fsum(regrets)/len(regrets),largest=max(regrets),
                       nonzero=sum(x>1e-10 for x in regrets),grid=points)
    return out


def summary(totals):
    out=dict(totals)
    out.update(prefix=(out["first"]+out["whole"])/2,late_prefix=(out["last_first"]+out["last"])/2)
    return out


def tokens(s):
    return re.findall(r"[^\W_]+",s.casefold())


def raw_display(ledger,pair,z,q):
    content=set(tokens(q))
    order=list(range(6))
    overlap=[len(content & set(tokens(" ".join(r.values())))) for r in ledger]
    lex=sorted(order,key=lambda k:-overlap[k])
    breadth=sorted(order,key=lambda k:"year" in ledger[k])
    return dict(blind=order,overlap=lex,breadth=breadth,oracle=route(ledger,pair,z,"R"))


def usage(tokens,word):
    return sum(tokens[j:j+len(word)]==word for j in range(len(tokens)-len(word)+1))


def locations(q,terms):
    def locate(s):
        hits=list(re.finditer(r"(?<!\w)"+re.escape(s)+r"(?!\w)",q))
        require(len(hits)==1,"slot occurrence")
        return hits[0].start()
    return sorted(range(2),key=lambda k:locate(terms[k]))


def run_decks(deck,offers,decoded,model,vocab):
    current=[v for v in packets.items(offers) if v["split"]=="test"]
    Random(51616431).shuffle(current)
    lookup={v["id"]:v for v in decoded}
    counts=Counter()
    views=defaultdict(Counter)
    scores={}
    for i,pair in enumerate(deck):
        row=current[i%len(current)]
        counts["assigned"]+=1
        ledgers=[places.ledger(pair,i,flip) for flip in (False,True)]
        keys=[v["name"] for v in pair]
        if not isinstance(row["text"],str):
            counts["skips"]+=1
            continue
        recorded=lookup[row["a"],row["j"]]
        shape=fit.raw(row)
        ss=fit.predict(model,vocab,shape)
        bags=[]
        for z in range(4):
            q=packets.render(row["text"],row["t"],pair,z)
            bags.append(Counter(tokens(q)))
            fields=fit.fields(q,keys,places.Y)
            slots=fit.predict(model,vocab,fields)
            counts["score_drifts"]+=int(ss!=slots)
            a,b=fit.choose(slots)
            names=locations(q,keys)
            dates=locations(q,places.Y)
            choices=dict(first=2*names[0]+dates[0],last=2*names[1]+dates[1],order=2*names[a]+dates[b])
            for s,j in choices.items():
                counts["index_drifts"]+=int(j^z!=recorded[s])
            sp=packets.direct(pair,z)
            starts=[k for k,name in enumerate(keys) if usage(tokens(sp),tokens(name))]
            conditions=[k for k,y in enumerate(places.Y) if y in tokens(sp)]
            counts["simple_match"]+=int(starts==[z//2] and conditions==[z%2])
            for f,d in enumerate(ledgers):
                label=("real","switch")[f]
                for channel,text in (("both",q),("simple",sp)):
                    policies=raw_display(d,pair,z,text)
                    if channel=="both":
                        for s,j in choices.items():
                            for k in "RCD":
                                policies[s+"_"+k]=route(d,pair,j,k)
                    elif len(starts)==len(conditions)==1:
                        policies["direct"]=route(d,pair,2*starts[0]+conditions[0],"R")
                    for method,order in policies.items():
                        v=assess(d,pair,z,order)
                        views["/".join([label,channel,method])].update(dict(n=1,**v))
                    if channel=="both":
                        fair=Counter()
                        for j in range(4):
                            for k,val in assess(d,pair,z,route(d,pair,j,"R")).items():
                                fair[k]+=val/4
                        views[label+"/both/fair"].update(dict(n=1,**fair))
                # Single guess from a uniformly random leaf. Expected hits, no full trace.
                counts[label+"_uniform_leaf"]+=.25
                dates_only=[r for r in d if r.get("year")==places.Y[choices["order"]%2]]
                key=d[ids(d,pair,z)[1]]["population"]
                counts[label+"_date_guess"]+=int(dates_only[0]["population"]==key)
            counts["queries"]+=1
        counts["word_bag_quartets"]+=int(all(v==bags[0] for v in bags))
    require(counts["queries"]>=(counts["real_date_guess"]+counts["switch_date_guess"]),"shortcut")
    require(counts["word_bag_quartets"]*4==counts["queries"],"different words")
    return dict(flow=counts,panels={s:summary(v) for s,v in views.items()})


def audit_read(deck,offer,refs):
    results=defaultdict(dict)
    for packet,data in offer.items():
        for v,record in zip(refs[packet],data,strict=True):
            target=truth(deck,v,v["flip"])
            report=compare(target,record,True)
            where=results[v["a"],v["j"]]
            require(packet[0] not in where and (packet[0] in "cd")==v["flip"],"orientation")
            where[packet[0]]=dict(record=record,scores=report)
    require(all(set(reports)==set("abcd") for reports in results.values()),"missing")
    valid={key for key,book in results.items() if all(v["scores"]["complete"] for v in book.values())}
    out=dict(n=len(results),all=len(valid))
    for panel,roles in (("real","ab"),("switch","cd")):
        t,u=roles
        out[panel]=dict(identical=sum(v[t]["record"]==v[u]["record"] for v in results.values()))
        for k in ("given","first","second","answer","match","rival","complete"):
            cases=[(v[t]["scores"][k],v[u]["scores"][k],1) for v in results.values()]
            out[panel][k]=dict(a=sum(a for a,b,w in cases),b=sum(b for a,b,w in cases),
                             both=sum(a and b for a,b,w in cases),**agreement(cases))
    return out,valid


def check_reader(value,deck,row,flag,omission=False):
    target=truth(deck,row,flag)
    raw=value.get("response")
    res=compare(target,raw,False)
    res.update({k:int(value["kind"]==k) for k in ("bad","null","interrupted","unserved")})
    for k in ("linked","copy","both","place","year","wrong_place","wrong_year",
              "opposite","outside","bad_reference","support"):
        res[k]=0
    if not raw:
        return res
    records=packets.case(row,deck,flag)["records"]
    if omission:
        records={k:v for k,v in records.items() if "population" in v}
    if omission:
        res["match"]=res["first"]=False
    origin=records.get(raw[0],{})
    end=records.get(raw[1],{})
    res["bad_reference"]=any(k and k not in records for k in raw[:2])
    res["linked"]="place" in origin and "year" in end and origin["key"]==end["key"]
    res["copy"]=end.get("population")==raw[2]
    res["support"]=res["linked"] and res["copy"]
    status={}
    for j in range(4):
        val=truth(deck,dict(row,z=row["z"]^j),flag)[2]
        status[val]=j
    if raw[2] in status:
        delta=status[raw[2]]
        res["place"]=delta//2==0
        res["year"]=delta%2==0
        res[["both","wrong_year","wrong_place","opposite"][delta]]=1
    else:
        res["outside"]=1
    return res


def qwen(deck,selected,ledger):
    flat=defaultdict(Counter)
    shift=defaultdict(Counter)
    transitions=defaultdict(Counter)
    for row in selected:
        observations={}
        for arm in ("simple","both"):
            store={}
            for world in ("real","switch","leaf"):
                k=f'{row["i"]}/{arm}/{world}'
                store[world]=ledger.get(k,{"kind":"unserved"})
            scored=[]
            for flag,w in enumerate(("real","switch")):
                full=check_reader(store[w],deck,row,bool(flag))
                missing=check_reader(store["leaf"],deck,row,bool(flag),True)
                observations[arm,w]=full
                flat[arm+"/"+w].update(full)
                flat[arm+"/leaf-"+w].update(missing)
                flat[arm+"/both"].update(full)
                flat[arm+"/leaf"].update(missing)
                scored.append(full)
                for k in ("answer","second","match"):
                    shift[arm][f"{k}_{int(full[k])}{int(missing[k])}"]+=1
            a,b=scored
            for k in ("given","answer","support","match","unserved"):
                transitions[arm][f"{k}_{int(a[k])}{int(b[k])}"]+=1
            if a["given"] and b["given"]:
                for i,k in enumerate(("first","second","answer")):
                    transitions[arm][k+"_changed"]+=store["real"]["response"][i]!=store["switch"]["response"][i]
            if not any(m["kind"] in ("unserved","interrupted") for m in (store["real"],store["switch"])):
                transitions[arm]["complete_pairs"]+=1
                transitions[arm]["complete_pair_successes"]+=a["match"] and b["match"]
        for w in ("real","switch"):
            a,b=observations["simple",w],observations["both",w]
            for k in ("given","answer","match","unserved"):
                transitions["simple_both"][f"{k}_{int(a[k])}{int(b[k])}"]+=1
    for arm in ("simple","both"):
        require(flat[arm+"/leaf"]["answer"]<=len(selected) and not flat[arm+"/leaf"]["match"],"leaf leak")
    return dict(positions=len(selected),cells=flat,access=shift,paired=transitions)


def run(root,capture):
    deck=packets.source(root)
    authors,_,_=packets.process(root,"author","check")
    offers,refs,_=packets.process(root,"read","check")
    summary_read,confirmed=audit_read(deck,offers,refs)
    held=packets.subset(deck,authors)
    actual=[v for v in held if (v["a"],v["j"]) in confirmed]
    model,vocab=fit.weights(root)
    fit.prepare(root,False)
    observed=interpreter(packets.items(authors),model,vocab)
    report=metrics(observed)
    price=priced(report)
    report["confirmed"]=clues([q for q in observed if q["id"] in confirmed])
    ledger,performance=place_reader.replay(root)
    local=dict(performance=performance,all=qwen(deck,held,ledger),confirmed=qwen(deck,actual,ledger))
    result=dict(frame=run_decks(deck,authors,observed,model,vocab),language=report,policies=price,
                audit=summary_read,reader=local,counts=dict(authors=96,positions=384,
                         missing=384-len(observed),test_loss=192-report["test"]["n"]),
                code={f.name:sha(f.read_bytes()) for f in
                      (Path(__file__),Path(noise.__file__),Path(fit.__file__),Path(place_reader.__file__))},
                digests=dict(offers=frames.key(offers),ledger=frames.key(ledger),held=frames.key(held),
                             choices=frames.key(observed),authors=frames.key(authors),confirmed=frames.key(sorted(confirmed))))
    audited(root/"private/place-fit/choices.json",observed,capture)
    audited(root/"checks/place-results.json",result,capture)
    print("verified",len(held),"positions,",len(actual),"on-key in both worlds")


if __name__=="__main__":
    require(sys.argv[1:] in (["record"],["check"]),"action")
    run(Path(os.environ["P516_SUPPLY"]),sys.argv[1]=="record")
