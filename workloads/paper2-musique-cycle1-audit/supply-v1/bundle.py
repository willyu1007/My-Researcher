"""Select non-text numerical data for a local, anonymous verification archive."""
from collections import defaultdict,Counter
from hashlib import sha256
from pathlib import Path
from random import Random
import json,os,sys
from public_sample import require
from collect import read
import granularity as g


def compress(docs,a,b):
    endpoints=defaultdict(set)
    for step in a+b:
        for w in step["accepted"]+step["incompatible"]:
            for p,t,x,y,_ in w["refs"]:
                endpoints[p,t].update((x,y))
    index={pair:{k:i for i,k in enumerate(sorted(pts))} for pair,pts in endpoints.items()}
    numbers={key:i for i,key in enumerate(index)}
    slots={}
    rows={p:i for i,p in enumerate(docs)}
    def term(w):
        pin=tuple(w["pins"]["value"])
        tag=slots.setdefault(pin,len(slots))
        refs=[[rows[p],numbers[p,t],index[p,t][x],index[p,t][y],0] for p,t,x,y,_ in w["refs"]]
        return dict(pins={"value":[tag]},refs=refs)
    def column(book):
        return [dict(s="S",accepted=[term(w) for w in step["accepted"]],
                     incompatible=[term(w) for w in step["incompatible"]]) for step in book]
    compact=dict(a=column(a),b=column(b),docs=len(docs))
    require(g.compare(docs,a,b)==g.compare(range(len(docs)),compact["a"],compact["b"]),"lossy encoding")
    return compact


def store(directory,name,data):
    raw=json.dumps(data,separators=(",",":"),sort_keys=True,ensure_ascii=True,allow_nan=False).encode()+b"\n"
    with (directory/(name+".json")).open("xb") as f: f.write(raw)


def passages(root,target):
    import passage_seal as seal
    p,cases,sheets,out=seal.receive(root)
    pop=[{t for t,_ in seal.plan(p,k)["ordered_draw"]} for k in ("unused","strict")]
    A,B=sheets.values()
    by_pair=defaultdict(list)
    for i,case in cases.items():
        if A[i]["tier"]==B[i]["tier"]=="qualified":
            raw=compress(list(case["pool"]),A[i]["steps"],B[i]["steps"])
            by_pair[int(i.split(".")[0])].append(raw)
    order=sorted(by_pair)
    Random(51617813).shuffle(order)
    rows=[]
    for k in order:
        rows.append(dict(unused=k in pop[0],strict=k in pop[1],sides=by_pair[k]))
    store(target,"incidence",rows)
    for k in ("passage-coverage","passage-results","passage-inventory"):
        store(target,k,read(root/"checks"/(k+".json")))


def sparse(root):
    import place_fit as fit
    import place_packets as pp
    import place_scores as scoring
    from gzip import decompress
    deck=pp.source(root)
    authors,_,_=pp.process(root,"author","check")
    offers,refs,_=pp.process(root,"read","check")
    _,valid=scoring.audit_read(deck,offers,refs)
    model,vocab=fit.weights(root)
    records=pp.items(authors)
    frozen=read(root/"private/place-fit/choices.json")
    a=scoring.interpreter(records,model,vocab)
    require(json.loads(json.dumps(a))==frozen,"predictions")
    rows=[]
    for site,result in zip(records,a,strict=True):
        writer=int(site["a"][1:])
        active=[fit.encode(vocab,f) for f in fit.inputs(fit.raw(site))]
        label=result["label"]
        rows.append(dict(split=site["split"],group=writer-1,target=label,
                         active=active,confirmed=(site["a"],site["j"]) in valid))
    training=[dict(x=q,y=(i%2)==([r["target"]//2,r["target"]%2][i//2]))
              for r in rows if r["split"]=="train" for i,q in enumerate(r["active"])]
    f=root/"private/place-fit/workspace/data/training.json.gz"
    require(json.loads(decompress(f.read_bytes()))==dict(columns=len(vocab),rows=training),"sparse projection")
    return dict(rows=rows,weights=model["weights"],constant=model["constant"])


def fabricated():
    import ledger_export
    pair=[dict(name=p,state="Fictional state",g=k,p=k,n=ns)
          for k,(p,ns) in enumerate([("Kestrel",["1284","2310"]),("Tern",["745","1106"])])]
    word=dict(a="demo",j=0,
              text="After filing Red's 2018 figure, I need the population of Blue in 2016.",
              t=dict(places=["Red","Blue"],years=["2018","2016"],want=["Blue","2016"]))
    x,y=zip(*ledger_export.build([pair],[word]),strict=True)
    return dict(inputs=x,keys=y)


def packing_data(root,folder):
    import certify,frames,packing_proof as pp,passage_frame,remaining,supply_cover as sc
    pairs=frames.all_pairs(root)
    docs={}
    for i,mode in enumerate(("steps","both")):
        name="packing-steps-mip" if i==0 else "packing-both-0"
        evidence=read(root/"checks"/(name+".json"))
        x=certify.rebuild(pairs,mode)
        a,b=certify.inspect(x,evidence)
        docs[mode]=pp.redact(x,evidence["selected"],evidence["weights"],
                             evidence["stats"]["denominator"],51618100+i)
        require(pp.certificate(docs[mode])==(19938,a,b),"packing")
    issued=read(root/"private/passage/pool.json")["selected"]
    spent=set(issued)|{k for k,_ in read(root/"private/public/draw.json")["ordered_draw"]}
    require(len(spent)==479,"issued size")
    after=remaining.frames_after(pairs,spent,passage_frame.exposures(root))
    saved=read(root/"private/passage/remaining.json")
    for i,(mode,rows) in enumerate(after.items(),1):
        p=saved[mode]
        a,b=remaining.verify(rows,p)
        docs[mode]=pp.redact(sc.index(rows.values()),p["selected"],p["weights"],p["denominator"],51618110+i)
        require(pp.certificate(docs[mode])==(len(rows),a,b),"residual packing")
    store(folder,"resources",docs)


def data(root,folder,include_passage):
    folder.mkdir(mode=0o700)
    store(folder,"estimator",sparse(root))
    store(folder,"demo",fabricated())
    z=read(root/"checks/place-results.json")
    store(folder,"language",{k:z["language"][k] for k in ("train","cal","test","confirmed")})
    for k in ("policies","frame","audit","reader"):
        store(folder,k,z[k])
    for k in ("block-squares","rate-certificates","place-switch","place-noise","intent",
              "chord","dependence","orbit","count-code","calendar","table-years","registration-metrics",
              "iirc-register-metrics","hotpot-results","hybrid-results","nq-results","nq-lower-results",
              "export","place-sensitivity","passage-inventory","place-check","places",
              "transfer","column-pairs","measured-grid","scale-boundary","remaining","temporal"):
        if k=="passage-inventory" and include_passage:
            continue
        doc=read(root/"checks"/(k+".json"))
        store(folder,k,doc)
    if include_passage:
        passages(root,folder)
        packing_data(root,folder)


def assemble(root,out):
    import zipfile,subprocess,tempfile
    from shutil import copyfile
    source=Path(__file__).parent
    proof=root/"proof"
    with tempfile.TemporaryDirectory(dir=proof/"tmp") as scratch:
        directory=Path(scratch)/"calibration-study"
        directory.mkdir(mode=0o700)
        data(root,directory/"tables",True)
        for script in ("reproduce","verify_numeric","block_square","price_robust","place_noise",
                       "chord","side_code","bound_pair","granularity","orbit","orbit_check",
                       "scale","scale_audit","channel_grid","packing_proof","review_plan"):
            f=source/(script+".py")
            copyfile(f,directory/f.name)
        (directory/"paper").mkdir()
        for f in [*proof.glob("*.tex"),proof/"render.py",proof/"art.py",proof/"shape-points.json"]:
            copyfile(f,directory/"paper"/f.name)
        copyfile(proof/"capsule.md",directory/"README.md")
        manifest=[]
        for p in sorted(directory.rglob("*")):
            if not p.is_file():continue
            raw=p.read_bytes()
            require(not any(v in raw for v in (b"/Users/",b"/Volumes/",b"/home/",
                   b"localhost:",b"Bearer ",b"PRIVATE KEY",b"offline-p516",b"validation_cycle_")),"nonportable text "+p.name)
            manifest.append(sha256(raw).hexdigest()+"  "+p.relative_to(directory).as_posix())
        (directory/"SHA256SUMS").write_text("\n".join(manifest)+"\n",encoding="utf-8")
        job=subprocess.run([sys.executable,"-I","-B","reproduce.py","--full"],cwd=directory,
                           capture_output=True,text=True,env={"PYTHONNOUSERSITE":"1"})
        print(job.stdout)
        if job.returncode:
            raise RuntimeError(job.stderr)
        local=Path(scratch)/"package.zip"
        with zipfile.ZipFile(local,"x") as z:
            for p in sorted(directory.rglob("*")):
                if p.is_file():
                    name=p.relative_to(directory.parent).as_posix()
                    info=zipfile.ZipInfo(name,date_time=(2026,12,15,0,0,0))
                    info.external_attr=0o600<<16
                    z.writestr(info,p.read_bytes(),compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
        with zipfile.ZipFile(local) as f:
            require(f.testzip() is None and len(f.namelist())==len(manifest)+1,"archive")
        print(len(manifest)+1,"files",local.stat().st_size,"bytes",sha256(local.read_bytes()).hexdigest())
        with out.open("xb") as fp: fp.write(local.read_bytes())


if __name__=="__main__":
    name,=sys.argv[1:]
    require(Path(name).suffix==".zip","output")
    assemble(Path(os.environ["P516_SUPPLY"]),Path(name))
