"""Zero access to held ledger targets. Word-only training in one disconnected CPU task."""
from pathlib import Path
import os,re,sys,math,gzip

from public_sample import require,sha,as_bytes,write_once
from collect import read,audited
from frames import pack
from probe import versions
import place_packets as w


def fields(q,names,dates):
    require(len(names)==len(dates)==2 and len(set(names)|set(dates))==4,"four roles")
    words={s:k for k,group in enumerate((names,dates)) for s in group}
    regex=r"(?<!\w)(?:"+"|".join(re.escape(s) for s in sorted(words,key=len,reverse=True))+r")(?!\w)"
    seen=[]
    def sub(m):
        seen.append(m[0])
        return " @p " if words[m[0]]==0 else " @t "
    clean=re.sub(regex,sub,q)
    require(sorted(seen)==sorted(words),"missing or ambiguous anchors")
    return re.findall(r"@[pt]|[^\W_]+|[^\w\s]",clean.casefold())


def inputs(tokens):
    result=[]
    for role in ("@p","@t"):
        coords=[j for j,t in enumerate(tokens) if t==role]
        require(len(coords)==2,"tokenization")
        for i in coords:
            words=["$B"]+["$self" if k==i else "$foil" if t==role else "$ctx"
                      if t in ("@p","@t") else t for k,t in enumerate(tokens)]+["$E"]
            focus=i+1
            features=set()
            for n in range(1,5):
                for j in range(max(0,focus-n+1),min(focus+1,len(words)+1-n)):
                    features.add("n "+pack(words[j:j+n]))
            for j in range(max(0,focus-5),min(len(words),focus+6)):
                if j!=focus:
                    features.add(f"d {j-focus} {words[j]}")
            result.append({tag+" "+a for tag in ("shared",role) for a in features})
    return result


def choose(scores):
    return int(scores[1]>scores[0]),int(scores[3]>scores[2])


def raw(item):
    task=item["t"]
    return fields(item["text"],task["places"],task["years"])


def encode(vocab,values):
    return sorted(vocab[k] for k in values if k in vocab)


def training_features(records):
    import place_model
    train=[v for v in records if v["split"]=="train" and type(v["text"])==str]
    require(all(1<=int(v["a"][1:])<=32 for v in train),"training partition")
    rows=[]
    keys=set()
    for item in train:
        targets=w.indices(item["t"])
        for j,f in enumerate(inputs(raw(item))):
            rows.append((f,j%2==targets[j//2]))
            keys.update(f)
    vocab={f:k for k,f in enumerate(sorted(keys))}
    data=dict(columns=len(vocab),rows=[dict(x=encode(vocab,f),y=t) for f,t in rows])
    place_model.validate(data)
    return data,vocab


def predict(model,vocab,tokens):
    return [model["constant"]+math.fsum(model["weights"][i] for i in encode(vocab,s))
            for s in inputs(tokens)]


def prepare(root,capture):
    import place_model
    base=root/"private/place-fit"
    if capture:
        base.mkdir(mode=0o700)
        for d in ("code","data"):
            (base/"workspace"/d).mkdir(mode=0o700,parents=True)
    offers,_,_=w.process(root,"author","check")
    table,index=training_features(w.items(offers))
    audited(base/"index.json",index,capture)
    material={"code/probe_model.py":Path(place_model.__file__).read_bytes(),"code/versions.json":as_bytes(versions()),
              "data/training.json.gz":gzip.compress(pack(table).encode(),mtime=0)}
    for k,data in material.items():
        path=base/"workspace"/k
        if capture:
            write_once(path,data)
        require(path.read_bytes()==data,"staging differs")
    scripts=[Path(__file__),Path(w.__file__),Path(place_model.__file__),Path(__file__).with_name("place_fixture.mjs"),
             Path(__file__).with_name("foundation.mjs"),root/"protocol/places-policies.md",root/"protocol/places-language.md"]
    pins=dict(task="place-slots-v1",inputs={k:sha(v) for k,v in material.items()},
              definitions={f.name:sha(f.read_bytes()) for f in scripts},
              dictionary=sha((base/"index.json").read_bytes()),columns=table["columns"],cases=len(table["rows"]))
    audited(root/"checks/training-place.json",pins,capture)
    return pins


def weights(root):
    base=root/"private/place-fit"
    f=base/"fitted.json"
    r=read(root/"checks/ef-places.json")
    require(r["model_digest"]=="sha256:"+sha(f.read_bytes()) and r["disconnected"] and not r["provider_submissions"]
            and r["registered_runs"]==0 and r["task"]=="place-slots-v1","unknown payload")
    model=read(f)
    index=base/"index.json"
    pins=read(root/"checks/training-place.json")
    require(model["task"]==r["task"] and sha(index.read_bytes())==pins["dictionary"],"wrong artifact")
    return model["model"],read(index)


if __name__=="__main__":
    require(sys.argv[1:] in (["stage"],["check"]),"stage")
    root=Path(os.environ["P516_SUPPLY"])
    pins=prepare(root,sys.argv[1:]==["stage"])
    print(pins["cases"],pins["columns"])
