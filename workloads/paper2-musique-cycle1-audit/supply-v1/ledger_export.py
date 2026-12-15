"""Build a reusable paired development corpus at the original physical placement."""
import json,os,sys
from pathlib import Path
from random import Random
from collections import Counter
from itertools import product
from public_sample import require,sha
from collect import read,audited
import bound_pair as score
import place_packets as pp
import places,frames

HINT=("Use this local ledger only. Keys may be hypothetical. Each year gives a July 1 population "
      "estimate. Supply two record IDs in order, the chosen place and its linked annual estimate. "
      "Answer null if unresolved.")
OUT="paired-ledgers"


def ids(j):
    return f"r{j+1}"


def build(deck,wordings):
    rng=Random(51617771)
    for i,pair in enumerate(deck):
        row=wordings[i%len(wordings)]
        for z,flip in product(range(4),(False,True)):
            token=f"{rng.getrandbits(128):032x}"
            request=pp.case(dict(row,i=i,z=z),deck,flip)
            documents=list(request["records"].values())
            place,year=z//2,z%2
            a,b=places.readout(documents,pair[place]["name"],places.Y[year])
            _,other=places.readout(documents,pair[place]["name"],places.Y[1-year])
            key=dict(id=token,display=i,z=z,flip=flip,writer=row["a"],template=row["j"],
                     ref=[ids(a),ids(b)],alternative=ids(other),value=documents[b]["population"],
                     source_row=pair[place^int(flip)]["p"],subject_row=pair[place]["g"])
            yield dict(id=token,input=dict(instruction=HINT,**request)),key


def interaction(root):
    pairs=pp.source(root)
    writers,_,_=pp.process(root,"author","check")
    sites=[v for v in pp.items(writers) if v["split"]=="test"]
    require(len(sites)==192 and all(isinstance(v["text"],str) for v in sites),"incomplete templates")
    Random(51616431).shuffle(sites)
    return pairs,sites


def packed(doc):
    return (json.dumps(doc,sort_keys=True,ensure_ascii=False,separators=(",",":"))+"\n").encode()


def emit(root,capture):
    deck,words=interaction(root)
    output=root/"private"/OUT
    reqs,keys=map(list,zip(*build(deck,words),strict=True))
    require(len(reqs)==len({z["id"] for z in keys})==73200,"count/collision")
    require(len({z["writer"] for z in keys})==48,"writing cohorts")
    Random(51617772).shuffle(reqs)
    Random(51617773).shuffle(keys)
    if capture:
        output.mkdir(mode=0o700)
    fingerprints={}
    for name,rows in (("requests.jsonl",reqs),("private-references.jsonl",keys)):
        raw=b"".join(packed(r) for r in rows)
        path=output/name
        if capture:
            with path.open("xb") as f: f.write(raw)
            path.chmod(0o400)
        require(path.read_bytes()==raw,"corpus changed")
        fingerprints[name]=sha(raw)
    note=dict(cases=len(keys),displays=len(deck),language=len(words),files=fingerprints,
              pins=list(places.PINS),prompts="assigned development templates with matched fictional links",
              version="paired-ledger-v1",fictional_worlds=True,usage="local diagnostics only",
              source="US Census Gazetteer 2023 and Vintage 2023 subcounty estimates",
              code={file:sha(Path(file).read_bytes()) for file in
                    ("bound_pair.py","ledger_export.py","place_packets.py","places.py")})
    note_path=output/"manifest.json"
    audited(note_path,note,capture)
    if capture: note_path.chmod(0o400)
    print(len(keys),len(deck),len(words),fingerprints)


if __name__=="__main__":
    mode,=sys.argv[1:]
    require(mode in ("record","check"),"command")
    emit(Path(os.environ["P516_SUPPLY"]),mode=="record")
