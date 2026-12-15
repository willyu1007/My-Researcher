"""Predeclared retrieval on displayed strings only. No reviewer or model data needed."""
from decimal import Decimal
from pathlib import Path
from random import Random
import os,re,sys

import frames,kopl_pairs
from collect import read,audited
from public_sample import require,sha,stamp


def tokens(s):
    return re.findall(r"[^\W_]+",s.casefold())


def literal(s,value):
    a=tokens(s)
    b=tokens(value)
    return bool(b) and any(a[i:i+len(b)]==b for i in range(len(a)-len(b)+1))


def number(q,v,units=False):
    parts=v.split(" ",1)
    if not re.fullmatch(r"[+-]?[0-9]+(?:\.[0-9]+)?",parts[0]):
        return False
    x=Decimal(parts[0])
    words=tokens(parts[1]) if units and len(parts)==2 else []
    for y,a,b,text in kopl_pairs.numerals(q):
        if y==x and tokens(q[b:])[:len(words)]==words:
            return True
    return False


def condition(q,value):
    if re.fullmatch(r"\d{4}/\d\d?/\d\d?",value):
        vals=list(map(int,value.split("/")))
        bits=tokens(q)
        return any(all(re.fullmatch(r"[0-9]+",u) for u in bits[j:j+3]) and
                   list(map(int,bits[j:j+3]))==vals for j in range(len(bits)-2))
    if re.fullmatch(r"[+-]?[0-9]+(?:\.[0-9]+)?(?: .+)?",value):
        return number(q,value,True)
    return literal(q,value)


def given(card):
    if "attribute" in card:
        return card["value"]
    return card["subject" if "object_type" in card else "object"]


def retrieve(question,deck):
    # Deck order is the sole tiebreak. No answer key or group identifier is visible.
    doc=set(tokens(question))
    lex={i:len(doc&set(tokens(" ".join(card.values())))) for i,card in enumerate(deck)}
    first=[i for i,v in enumerate(deck) if "qualifier" not in v]
    second=[i for i in range(len(deck)) if i not in first]
    edges={i:[j for j in second if deck[j]["subject"]==kopl_pairs.subject(deck[i])] for i in first}
    require(all(len(js)==2 for js in edges.values()) and len(first)*3==len(deck),"roles")
    pairs=[(i,j) for i in first for j in edges[i]]
    def links(d):
        return list(dict.fromkeys(v for pair in d for v in pair))
    link=links(sorted(pairs,key=lambda s:-lex[s[0]]-lex[s[1]]))
    start={i:literal(question,given(deck[i])) for i in first}
    hit={j:condition(question,deck[j]["value"]) for j in second}
    base=sorted(first,key=lambda i:(-start[i],-lex[i]))
    targets={i:sorted(edges[i],key=lambda j:(-hit[j],-lex[j])) for i in first}
    def flatten(picks):
        return [v for i in base for v in (i,*picks[i])]
    interleave=[v for i in base for v in (i,targets[i][0])]+[targets[i][1] for i in base]
    blind=list(range(len(deck)))
    orders=dict(blind=blind,breadth=first+second,lexical=sorted(blind,key=lambda i:-lex[i]),link=link,
                by_value=flatten(targets),interleave=interleave,start_only=flatten(edges))
    def simple(choices):
        v=list(choices)
        return dict(n=sum(choices.values()),pick=next((j for j in v if choices[j]),v[0]))
    diag=dict(value=simple(hit),number=simple({j:number(question,deck[j]["value"]) for j in second}),
              start=simple(start))
    return orders,diag


def apply(scene):
    cards=scene["cards"]
    deck=list(range(len(cards)))
    Random(51616300+scene["group"]).shuffle(deck)
    shown=[cards[j] for j in deck]
    results={}
    for q in scene["items"]:
        blind,short=retrieve(q["question"],shown)
        orders={name:[deck[i] for i in order] for name,order in blind.items()}
        orders["oracle"]=list(dict.fromkeys([q["first"],q["last"]]+deck))
        require(all(sorted(o)==list(range(len(cards))) for o in orders.values()),"invalid order")
        diagnostics={k:dict(n=v["n"],pick=deck[v["pick"]]) for k,v in short.items()}
        results[q["key"]]=dict(orders=orders,short=diagnostics)
    return results


def freeze(root,record):
    path=root/"checks/card-predictions.json"
    groups=read(root/"private/kopl/scenes.json")
    pin=read(root/"checks/issue-card-review.json")
    require(pin["source"]==frames.key(groups),"not issued")
    now=stamp() if record else read(path)["time"]
    codes=[Path(__file__),Path(kopl_pairs.__file__),root/"protocol/kopl-rank.md"]
    payload={k:r for s in groups for k,r in apply(s).items()}
    require(len(payload)==896,"lost keys")
    audited(root/"private/kopl/orders.json",payload,record)
    audited(path,dict(source=pin["source"],time=now,labels=frames.key(payload),
         code={s.name:sha(s.read_bytes()) for s in codes}),record)
    print(len(payload),"questions, policy predictions fixed")
    return groups,payload


if __name__=="__main__":
    require(sys.argv[1:] in (["record"],["check"]),"unsupported")
    freeze(Path(os.environ["P516_SUPPLY"]),sys.argv[1]=="record")
