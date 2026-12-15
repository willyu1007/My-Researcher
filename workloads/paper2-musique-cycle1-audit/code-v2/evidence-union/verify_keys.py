"""Realize the abstract repeated classes with actual structural keys.

Reference alternatives here vary freely to exercise a worst case. This is
not a semantic protocol and is never an instruction to drop valid evidence.
"""
from collections import Counter
from fractions import Fraction as F
from itertools import combinations, product
import json
from affine import encode, slopes
from grading import binding_score, readout_key
from shared import word, bounds, event
from verify_lift import satisfiable


def anchor(tokens, count):
    raw = 'Lio uses Neri. '
    def p(text, start=0):
        i=raw.index(text,start)
        return ['0','body',i,i+len(text),text]
    first=dict(subject=[p('Lio')],relation=[p('uses')],scope=[],value=p('Neri'))
    sentences={}
    for x in ['reserve',*tokens]:
        offset=len(raw)
        year,value=('2003','7%') if x=='stop' else ('2002','4%')
        raw+=f'Neri rate in {year} was {value}. '
        sentences[x]=dict(subject=[p('Neri',offset)],relation=[p('rate',offset)],
            scope=[p(year,offset)],value=p(value,offset))
    pool={str(i):dict(title=f'Document {i}',body=f'Tag {i}.') for i in range(count)}
    pool['0']['body']=raw
    case=dict(id='constructed',steps=['Registry?', 'Rate of #1 in 2002?'],pool=pool)
    return case,first,sentences


def test(cnf):
    rows,fixed=encode(cnf)
    items,labels=slopes(rows)
    k=len(rows)
    tokens=list(dict.fromkeys(labels.values()))
    case,first,sentences=anchor(tokens,len(items))
    caps=dict(inspections=len(items),passages=2,slots=2)
    keys={}
    drafts={}
    doc=case['pool']['0']['body']
    for s,x in labels.items():
        displayed=[['0','body',0,len(doc),doc]]
        if s[1]%2:
            displayed=[['0','body',0,2,doc[:2]],['0','body',2,len(doc),doc[2:]]]
        claims=[dict(step=1,pins=first,refs=displayed),
                dict(step=2,pins=sentences[x],refs=displayed)]
        drafts[s]=dict(id=case['id'],inspected=list(case['pool']),selected=list(map(str,s)),claims=claims)
        keys[s]=readout_key(case,drafts[s],**caps)
    if len(set(keys.values()))!=len(tokens) or max(Counter(keys.values()).values())>2:
        raise ArithmeticError('token alias')
    common=dict(zip(labels.values(),keys.values()))
    if any(keys[s]!=common[x] for s,x in labels.items()):
        raise ArithmeticError('selection leaked into key')
    # Normalize to [1,2] with z=(k-1)t+2-k, using orthogonal heads.
    norm=[(a*(k-1),b+a*(2-k)) for a,b in items]
    entries={(0,i):(a,b+items[0][1]) for i,(a,b) in enumerate(norm) if i}
    trace=word(entries,keys,(1,2),1,1)
    answer=bounds(trace['rows'],{common[t]:b for t,b in fixed.items()})
    unknown=[x for x in tokens if x not in fixed]
    flips=0
    seen=set()
    for bits in product((False,True),repeat=len(unknown)):
        assignment=fixed|dict(zip(unknown,bits))
        ref=dict(id=case['id'],groups=[
            dict(step=1,accepted=[first],incompatible=[]),
            dict(step=2,accepted=[sentences['reserve']]+[sentences[x] for x in tokens if assignment[x]],
                 incompatible=[sentences['stop']])])
        actual={}
        for s,draft in drafts.items():
            g=binding_score(case,ref,draft,**caps)
            actual[keys[s]]=g['fidelity']==1
            if actual[keys[s]]!=assignment[labels[s]]:
                raise ArithmeticError('shared class inconsistent with typed score')
            flips+=1
        seen.add(event(trace['rows'],actual))
    if answer['unavoidable']!=all(seen) or satisfiable(cnf)==answer['unavoidable']:
        raise ArithmeticError('incorrect typed reduction')
    return dict(clauses=cnf,positive_margin=1,source_error_radius=1,active_candidates=len(keys),
                signatures=len(tokens),unknown=len(unknown),completions=2**len(unknown),
                machine_grades=flips,unavoidable=answer['unavoidable'])


if __name__=='__main__':
    print(json.dumps(dict(scope='Constructed machine references. No semantic independence assumed.',
        examples=[test(c) for c in ([[1],[-1]],[[1,2],[-2]],[[1,2],[-1,-2]])]),indent=2,sort_keys=True))
