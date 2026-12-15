"""Stage a distinct artificial-data fit for the offline experiment-foundation diagnostic."""
from pathlib import Path
import gzip,os,sys
import order_model,year_words as w
from probe import versions
from public_sample import require,write_once,sha,as_bytes
from collect import audited,read
from frames import pack


def training_features():
    training=w.training()
    words=w.roster(training)
    names=sorted(f"{d} {u}" for u in words for d in w.DELTAS)
    index={n:i for i,n in enumerate(names)}
    rows=[]
    for family,text,expected in training:
        for d in w.DELTAS:
            x=sorted(index[q] for q in w.active(text,d,words))
            rows.append(dict(family=family,x=x,y=d==expected))
    data=dict(names=names,rows=rows)
    order_model.validate(data)
    return data


def prepare(root,capture):
    base=root/"private/order"
    if capture:
        base.mkdir(mode=0o700)
        for path in ("code","data"):
            (base/"workspace"/path).mkdir(mode=0o700,parents=True)
    table=training_features()
    material={"code/probe_model.py":Path(order_model.__file__).read_bytes(),"code/versions.json":as_bytes(versions()),
              "data/training.json.gz":gzip.compress(pack(table).encode(),mtime=0)}
    for k,v in material.items():
        path=base/"workspace"/k
        if capture:
            write_once(path,v)
        require(path.read_bytes()==v,"wrong staging")
    sources=[Path(__file__),Path(w.__file__),Path(order_model.__file__),Path(__file__).with_name("order_fixture.mjs"),
             Path(__file__).with_name("foundation.mjs"),root/"protocol/conditional-order.md",
             root/"protocol/conditional-language.md"]
    pins=dict(task="year-order-v1",inputs={k:sha(v) for k,v in material.items()},
              definitions={f.name:sha(f.read_bytes()) for f in sources},
              columns=len(table["names"]),cases=len(table["rows"]))
    audited(root/"checks/training-year.json",pins,capture)
    return pins


def weights(root):
    f=root/"private/order/fitted.json"
    r=read(root/"checks/ef-calendar.json")
    require(r["model_digest"]=="sha256:"+sha(f.read_bytes()) and r["disconnected"] and not r["provider_submissions"]
            and r["registered_runs"]==0 and r["task"]=="year-order-v1","unknown artifact")
    model=read(f)
    require(model["task"]==r["task"],"wrong cell")
    return model["model"]


if __name__=="__main__":
    root=Path(os.environ["P516_SUPPLY"])
    print(prepare(root,sys.argv[1:]==["stage"]))
