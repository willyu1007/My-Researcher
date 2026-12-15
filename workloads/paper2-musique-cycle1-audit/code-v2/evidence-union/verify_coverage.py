"""Exhaust all collections of distinct intervals of a five-character field."""
import json
from collections import Counter
from itertools import combinations
from grading import extent_score, binding_score, measurement, bindings


def exhaustive():
    text = 'Rx2:V'
    case = dict(id='artificial', pool={'p':dict(body=text,title='')}, steps=['value?'])
    def r(a,b):
        return ['p','body',a,b,text[a:b]]
    spans = [r(a,b) for a,b in combinations(range(len(text)+1),2)]
    pins = dict(subject=[r(0,1)],relation=[r(1,3)],scope=[],value=r(4,5))
    base = dict(id='artificial',complete=True,groups=[
                dict(step=1,accepted=[dict(value='V',refs=[r(0,5)])],incompatible=[])])
    typed = dict(id='artificial',groups=[dict(step=1,accepted=[pins],incompatible=[])])
    limits = dict(inspections=1,passages=1,slots=1)
    count = Counter()
    subsets = set()
    for mask in range(1<<len(spans)):
        pieces = [s for j,s in enumerate(spans) if mask & (1<<j)]
        data = {(p,f,n) for p,f,i,j,q in pieces for n in range(i,j)}
        coords = {n for p,f,n in data}
        subsets.add(frozenset(coords))
        expected = [any(a==0 and b==5 for _,_,a,b,_ in pieces),
                    coords == {0,1,2,3,4},
                    {0,4} <= coords and any(a<=1 and b>=3 for _,_,a,b,_ in pieces),
                    {0,1,2,4} <= coords]
        old = dict(id='artificial',inspected=['p'],selected=['p'],
                   claims=[dict(step=1,refs=pieces,value='V')])
        new = dict(old,claims=[dict(step=1,refs=pieces,pins=pins)])
        scores = [measurement.score(case,base,old), extent_score(case,base,old),
                  bindings.score(case,typed,new,**limits), binding_score(case,typed,new,**limits)]
        if [a['fidelity']==1 for a in scores] != expected:
            raise ArithmeticError(f'wrong value on artificial mask {mask}')
        if any(s['invalid_query'] or s['denominator']!=1 for s in scores):
            raise ArithmeticError('changed denominator')
        for i,x in enumerate(('legacy','union','pins','pins_union')):
            count[x]+=expected[i]
        count['quotient_classes_tested_with_repetition']+=1
    return dict(scope='Exhaustive constructed input, no natural observations',length=len(text),
                unique_intervals=len(spans),unique_character_sets=len(subsets),
                collections=count.pop('quotient_classes_tested_with_repetition'),
                accepted=count,disagreements_with_independent_oracle=0)

if __name__=='__main__':
    print(json.dumps(exhaustive(),indent=2,sort_keys=True))
