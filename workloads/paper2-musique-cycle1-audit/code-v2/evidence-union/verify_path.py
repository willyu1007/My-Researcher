"""Hold selection and references fixed. Replay the existing two synthetic budgets."""
from copy import deepcopy
from collections import Counter
from fractions import Fraction as F
import json
import sys

from grading import SOURCE, compare, readout_key
from shared import word, bounds
sys.path.insert(0,str(SOURCE/'free-witness'))
import verify_structure as example
from verify_trace import validate
from trace_bounds import trace
from structure import summarize

def fragments(case,draft):
    other=deepcopy(draft)
    for claim in other['claims']:
        edited=[]
        for p,f,a,b,text in claim['refs']:
            # Through the subject, leaving the value intact for a faithful Q2.0 projection.
            i=a+1
            edited.extend(([p,f,a,i,text[:1]],[p,f,i,b,text[1:]]))
        claim['refs']=edited
    return other


def replay(r):
    lines=example.table(r)
    spec=(example.DOMAIN,example.ERROR,example.MARGIN)
    args=dict(inspections=6,passages=r,slots=4)
    neutral=word(lines,{s:s for s in lines},*spec)
    styles=('short','long','short_split','long_split')
    planned={}
    for style in styles:
        drafts={}
        for s in lines:
            d=example.make_draft(s,style.split('_')[0])
            drafts[s]=fragments(example.CASE,d) if style.endswith('split') else d
        planned[style]=drafts
    # Keying is done before the reference is read. Only needed readouts enter path grouping.
    keys={style:{s:readout_key(example.CASE,d,**args) for s,d in drafts.items()}
          for style,drafts in planned.items()}
    if any(k!=keys['short'] for k in keys.values()):
        raise ArithmeticError('a typed readout changed')
    ref=example.reference()
    all_out={}
    oracle_calls=0
    for style,drafts in planned.items():
        grades={s:compare(example.CASE,ref,d,**args) for s,d in drafts.items()}
        if any(g['reason'] for g in grades.values()):
            raise ArithmeticError('cannot compare a constructed projection')
        scores={}
        for rule in ('excerpt_original','extent','binding_original','binding_new'):
            label={s:q[rule]['fidelity']==1 for s,q in grades.items()}
            oracle_calls+=validate(lines,label,*spec)['joint_checks']
            rows=trace(lines,label,*spec)
            m=summarize(rows)
            scores[rule]=dict(success=m['all_good']['fraction'][0],
                forced_failure=m['all_bad']['fraction'][0],
                possible_failure=m['some_bad']['fraction'][0],
                returns=m['all_bad']['return_bounds'][0],
                adversarial_return=m['some_bad']['return_bounds'][0])
            if rule=='binding_new':
                shared={}
                for s in neutral['bands']:
                    key=keys[style][s]
                    if shared.setdefault(key,label[s])!=label[s]:
                        raise ArithmeticError('incoherent shared grade')
                exact=bounds(word(lines,keys[style],*spec)['rows'],shared)
                if exact['unavoidable']!=scores[rule]['returns']:
                    raise ArithmeticError('label compression changed the event')
        all_out[style]=scores
    if not all(x['binding_new']==all_out['short']['binding_new'] for x in all_out.values()):
        raise ArithmeticError('new binding path moved')
    for size in ['long','short']:
        if all_out[size]['extent']!=all_out[size+'_split']['extent']:
            raise ArithmeticError('extent path moved on segmentation')
    previous=example.replay(r)
    for size in ['long','short']:
        for rule,tag in [('excerpt_original','excerpt'),('binding_original','pins')]:
            prev=previous['results'][size][tag]
            if (prev['all_good']['fraction'][0],prev['all_bad']['return_bounds'][0])!=(
                all_out[size][rule]['success'],all_out[size][rule]['returns']):
                raise ArithmeticError('frozen example changed')
    return dict(budget=r,candidates=len(lines),relevant=len(neutral['bands']),
                grades_if_requested_per_style=len(neutral['bands'])*len(styles),
                distinct_relevant_readouts=len(shared),results=all_out,corner_checks=oracle_calls)


if __name__=='__main__':
    print(json.dumps(dict(scope='One constructed context, two budgets. Exact inverse-weight lengths.',
          cases=[replay(r) for r in (2,4)]),indent=2,sort_keys=True,default=str))
