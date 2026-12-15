"""Verifiable controls from distinct historical records. All phrasing here is constructed."""
from hashlib import sha256
from random import Random
from string import Formatter
from public_sample import require

STYLES=(
    ("Player {player} recorded {ab} {bat} in the {year} season.",
     "Player {player} recorded {po} {field} at position {position} in the {year} season."),
    ("For the {year} season, the number of {bat} credited to player {player} was {ab}.",
     "In {year}, position {position}, the tally of {field} for player {player} was {po}."))
TERMS=(("at-bats","putouts"),("official at-bats","putouts"))


def draw(player,purpose):
    return int(sha256((purpose+":v1/"+player).encode()).hexdigest(),16)


def verbalize(source,template,row,batting):
    s=""
    slots={}
    for prefix,k,_,_ in Formatter().parse(template):
        s+=prefix
        if k:
            literal=str(row[k])
            slots[k]=[source,"body",len(s),len(s)+len(literal),literal]
            s+=literal
    record=dict(title="Batting record" if batting else "Fielding record",body=s)
    pins=dict(subject=[slots["player"]],relation=[slots["bat" if batting else "field"]],
              value=slots["year" if batting else "po"],
              scope=[slots["ab"]] if batting else [slots["year"],slots["position"]])
    return record,dict(pins=pins,refs=[[source,"body",0,len(s),s]])


def build(rows,language,i):
    r=rows[i]
    name,pos,ab=r["player"],r["position"],r["ab"]
    q=(f"In these records, how many putouts at position {pos} did player {name} record in the "
       f"season with exactly {ab} at-bats?")
    steps=[f"In these records, which season shows exactly {ab} at-bats for player {name}?",
           f"How many putouts at position {pos} did player {name} record in season #1?"]
    require(2<=len(rows)<=10 and language in (0,1),"wrong protocol")
    alias=list(range(1,1+2*len(rows)))
    Random(draw(name,"order")).shuffle(alias)
    pool,slots,raw={},[],{}
    for row in rows:
        pair=[]
        for j in range(2):
            source=f"s{alias.pop():02d}"
            enriched=dict(row,bat=TERMS[language][0],field=TERMS[language][1])
            rec,pins=verbalize(source,STYLES[language][j],enriched,j==0)
            pool[source]=rec
            raw[source]=(("B",row["b"]) if j==0 else ("F",row["f"]))
            pair.append(pins)
        slots.append(pair)
    case=dict(id=name,question=q,steps=steps,pool={p:pool[p] for p in sorted(pool)})
    return case,slots,raw


def cases(selected):
    for k in sorted(selected):
        rows=selected[k]
        i=draw(k,"focus")%len(rows)
        for style in range(2):
            yield k,i,style,build(rows,style,i)


def examine(c,slots,i):
    ok,target=slots[i]
    wrong,rival=slots[(i+1)%len(slots)]
    return [("bridge",ok,None,True),("answer",ok,target,True),
            ("other_bridge",wrong,None,False),("wrong_season",ok,rival,False),
            ("broken_aligned",wrong,rival,False),("broken_actual",wrong,target,False)]


def perturbations(decoded,ab):
    from scorekeys import solve
    year,answer=solve(decoded,ab)
    require(year is not None and answer is not None,"missing answer")
    def remove(t):
        shortened={p:r for p,r in decoded.items() if not (r["year"]==year and r["t"]==t)}
        require(len(shortened)==len(decoded)-1,"omission count")
        return solve(shortened,ab)
    return remove("B"),remove("F")
