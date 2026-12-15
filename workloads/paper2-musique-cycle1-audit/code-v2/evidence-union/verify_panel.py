"""Positive, adverse, unavailable and unresolved paths through the synthetic panel."""
from copy import deepcopy
from collections import Counter
from fixtures import SCENARIOS,build
from panel import audit,draft
from grading import compare, binding_score, references
import json


def check(condition):
    if not condition:
        raise ArithmeticError('unexpected synthetic classification')


def mutations(c,ref,caps):
    h=len(c['steps'])
    correct=draft(c,ref)
    pins=references(c,ref)[0]
    other=ref['groups'][-1]['incompatible'][0]
    def change(name):
        d=deepcopy(correct)
        a=d['claims'][-1]
        if name=='title_missing':
            a['refs']=a['refs'][1:]
        elif name=='bridge_missing':
            d['claims']=d['claims'][1:]
        elif name=='other_year':
            a['pins']=deepcopy(other['pins'])
        elif name=='both_values':
            d['claims'].append(dict(step=h,**other))
        elif name=='alternative_splice':
            a['pins']['scope']=deepcopy(other['pins']['scope'])
        elif name=='unlisted_name':
            a['pins']['subject']=[d['claims'][0]['pins']['subject'][0]]
            a['refs']+=d['claims'][0]['refs']
        elif name=='extra_sources':
            d['selected']=[str(i) for i in range(1,caps['passages']+2)]
        elif name=='empty':
            d['claims']=[]
        elif name=='bad_fragment':
            a['refs'].append(a['refs'][1][:-1]+['altered'])
        elif name=='duplicate':
            d['claims']*=2
        elif name=='outside_access':
            a['refs'].append(['20','body',0,4,'Item'])
        else:
            raise ValueError('unregistered mutation')
        return binding_score(c,pins,d,**caps)
    expected=dict(title_missing='invalid',bridge_missing='',other_year='incompatible',
                  both_values='accepted incompatible',alternative_splice='unmatched',
                  unlisted_name='unmatched',extra_sources='invalid_query',empty='',
                  bad_fragment='invalid',duplicate='accepted',outside_access='invalid_query')
    for mode,flag in expected.items():
        got=change(mode)
        k=0 if mode=='bridge_missing' else h-1
        check(' '.join(got['groups'][k])==flag)
        check(got['denominator']==h)
        val=(1 if mode=='duplicate' else 0 if mode=='empty' or flag=='invalid_query' else (h-1)/h)
        check(got['fidelity']==val)
    return Counter(expected.keys())


def run():
    total={}
    for slack in [0,2]:
        examples=[build(h,mode) for h in [2,3,4] for mode in SCENARIOS]
        cases,a,b,post=zip(*examples)
        observed=audit(cases,a,b,review=post,extra_passages=slack)
        check(observed['coverage']==dict(both=15,left_only=3,right_only=3,neither=3))
        records=Counter()
        probes=Counter()
        for c,x,y,z in examples:
            if not (x['ref'] and y['ref']):
                continue
            h=len(c['steps'])
            mode=c['id'].split('-',2)[-1]
            caps=dict(inspections=20,passages=h+slack,slots=2*h)
            for i,(u,v) in enumerate([(x,y),(y,x)]):
                d=draft(c,u['ref'])
                pre=compare(c,v['ref'],d,**caps)
                final=compare(c,z['ref'],d,**caps)
                for result in [pre,final]:
                    expected=mode=='year' and (result is pre or i==1) or (mode=='alternatives' and result is pre)
                    check(result['binding_new']['fidelity']==((h-1)/h if expected else 1))
                if mode=='cut':
                    check(pre['excerpt_original'] is None)
                elif mode=='extent':
                    check((pre['extent']['fidelity']<1)==(i==0))
                else:
                    check(pre['excerpt_original']['fidelity']==1)
                for label,r in [('pre',pre),('common',final)]:
                    records[label+'_'+mode+'_directions']+=1
                    records[label+'_'+mode+'_full']+=r['binding_new']['fidelity']==1
            if mode=='year':
                probes.update(mutations(c,z['ref'],caps))
        total[str(slack)]=dict(offline_panel=observed, constructed_directions=records, mutations=probes)
    return dict(scope='Same fictional cases twice. Left, right and common are authored fixtures.',
                human_records=0,natural_sampled=0,additional_passages=total)


if __name__=='__main__':
    print(json.dumps(run(),indent=2,sort_keys=True))
