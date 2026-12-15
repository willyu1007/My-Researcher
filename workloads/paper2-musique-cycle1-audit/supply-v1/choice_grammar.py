"""Schema-only candidate decoder for future single-view development runs.

It has no input for references, correct record types, acceptable links, reader
history or metadata. A failure raises an exception and never produces null.
The optional CLI reads just a pinned tokenizer and its manifest, no model.
"""
from collections import Counter
from collections.abc import Mapping
from fractions import Fraction
from hashlib import sha256
from itertools import product
from pathlib import Path
from types import MappingProxyType
import json,math,os,sys


class Failure(ValueError):
    """Malformed grammar or technical failure, distinct from an explicit null."""


def check(b,reason):
    if not b:raise Failure(reason)


def tokens(seq):
    v=tuple(seq)
    check(all(type(t)==int and t>=0 for t in v),"bad token")
    return v


class Grammar:
    def __init__(self,encode,decode):
        names=tuple(f"r{k}" for k in range(1,7))
        answers=[None,*product(names,repeat=2)]
        outputs={}
        steps={}
        for item in answers:
            text=json.dumps(item,separators=(",",":"))
            seq=tokens(encode(text))
            check(seq and seq not in outputs and decode(list(seq))==text,"non-reversible encoding")
            outputs[seq]=text
            for j,token in enumerate(seq):
                steps.setdefault(seq[:j],set()).add(token)
        check(len(outputs)==37 and outputs.keys().isdisjoint(steps),"non-prefix-free encoding")
        self.outputs=MappingProxyType(outputs)
        self.steps=MappingProxyType({k:tuple(sorted(v)) for k,v in steps.items()})

    def allowed(self,prefix):
        """Return the complete legal next alphabet, or an empty tuple at a leaf."""
        path=tokens(prefix)
        if path in self.outputs:return ()
        check(path in self.steps,"invalid continuation")
        return self.steps[path]

    def result(self,seq):
        path=tokens(seq)
        check(path in self.outputs,"incomplete or extraneous tokens")
        return json.loads(self.outputs[path])

    def choose(self,logits):
        """logits(prefix, legal_ids) returns a mapping of token IDs to raw scores.

        The callback receives the full prefix at each branching position,
        including any intervening forced tokens. Greedy constrained selection,
        not maximum likelihood over whole continuations. No default tie break.
        """
        seq=()
        decisions=0
        while seq not in self.outputs:
            options=self.steps[seq]
            if len(options)==1:
                selected=options[0]
            else:
                decisions+=1
                values=logits(seq,options)
                check(isinstance(values,Mapping) and all(type(k)==int for k in values),"score mapping")
                check(all(k in values and type(values[k]) in (float,int) and
                          math.isfinite(values[k]) for k in options),"missing or nonfinite legal score")
                top=max(values[k] for k in options)
                winners=[k for k in options if values[k]==top]
                check(len(winners)==1,"ambiguous greedy result")
                selected=winners[0]
            seq+=selected,
        return dict(choice=self.result(seq),tokens=list(seq),branch_count=decisions)

    def audit(self):
        """Synthetic reachability and exact uniform-child reference distribution."""
        leaves=list(self.outputs)
        for prefix in self.steps:
            allowed={q[len(prefix)] for q in leaves if q[:len(prefix)]==prefix}
            check(set(self.allowed(prefix))==allowed,"prefix lost")
        prob={}
        invalid=1+max(t for q in leaves for t in q)
        for q,text in self.outputs.items():
            def fixture(prefix,ids):
                return {**{t:int(t==q[len(prefix)]) for t in ids},invalid:100}
            got=self.choose(fixture)
            check(got["tokens"]==list(q) and got["choice"]==json.loads(text),"unreachable response")
            prob[text]=Fraction(1,math.prod(len(self.allowed(q[:i])) for i in range(len(q))))
        check(sum(prob.values())==1,"lost probability")
        return dict(leaves=len(leaves),prefixes=len(self.steps),branches=sum(len(z)>1 for z in self.steps.values()),
                    lengths=dict(Counter(map(str,map(len,leaves)))),uniform_child_null=str(prob.pop("null")),
                    uniform_child_pair_distribution=dict(Counter(map(str,prob.values()))))


def pinned_tokenizer():
    from tokenizers import Tokenizer
    source=Path(__file__).resolve().parent.parent/"data/protocol/model_manifest.json"
    meta=json.loads(source.read_bytes())
    repo="mlx-community/Qwen2.5-7B-Instruct-4bit"
    rev="c26a38f6a37d0a51b4e9a1eb3026530fa35d9fed"
    check(meta["repo_id"]==repo and meta["pinned_revision"]==rev,"pinned revision")
    folder=Path.home()/".cache/huggingface/hub"/("models--"+repo.replace("/","--"))/"snapshots"/rev
    raw=(folder/"tokenizer.json").read_bytes()
    pin=meta["snapshot_files"]["tokenizer.json"]
    digest=sha256(raw).hexdigest()
    check(len(raw)==pin["byte_size"] and pin["sha256"]=="sha256:"+digest,"tokenizer changed")
    return Tokenizer.from_str(raw.decode("utf-8")),digest


def offline():
    from importlib.metadata import version
    t,pin=pinned_tokenizer()
    def encode(s):return t.encode(s,add_special_tokens=False).ids
    grammar=Grammar(encode,lambda seq:t.decode(seq,skip_special_tokens=False))
    summary=grammar.audit()
    suffix="<|im_start|>assistant\n"
    initial=encode(suffix)
    failures=sum(encode(suffix+text)!=initial+list(path) for path,text in grammar.outputs.items())
    return dict(summary,suffix_failures=failures,tokenizer_sha=pin,tokenizers=version("tokenizers"),
                code=sha256(Path(__file__).read_bytes()).hexdigest(),weights_loaded=False,cases_read=0)


if __name__=="__main__":
    check(sys.argv[1:] in (["record"],["check"]),"expected record or check")
    out=Path(os.environ["P516_SUPPLY"])/"checks/choice-grammar.json"
    data=(json.dumps(offline(),sort_keys=True,indent=2)+"\n").encode()
    if sys.argv[1]=="record":
        with out.open("xb") as f:f.write(data)
        out.chmod(0o400)
    check(out.is_file() and not out.is_symlink() and out.read_bytes()==data,"missing or changed record")
    print(data.decode())
