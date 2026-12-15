"""Offline scoring diagnostic on typed extracts, AFTER separate full semantic review.
Consumes only finalized tier decisions and complete records. No authentication or inference.
"""
from collections import Counter,defaultdict
from grading import compare, references

COMPLETE = {'qualified','supported_only'}
OTHER = {'missing','ambiguous','inapplicable_only','unresolved'}
RULES = ('excerpt_original','extent','binding_original','binding_new')


def index(cases, sheet):
    by = {}
    for item in sheet:
        if not isinstance(item,dict) or set(item)!={'id','tier','ref'}:
            raise ValueError('expected a separate tier and reference field')
        k,t,r = item['id'],item['tier'],item['ref']
        if k in by or k not in cases:
            raise ValueError('duplicate or foreign record')
        if t in COMPLETE:
            typed,_,_,_=references(cases[k],r)
            if any(g['incompatible'] for g in typed['groups']) != (t=='qualified'):
                raise ValueError('tier disagrees with a complete reference')
        elif t not in OTHER or r is not None:
            raise ValueError('incomplete tier or score extract must be checked separately')
        by[k]=item
    if set(by)!=set(cases):
        raise ValueError('missing reader record, do not count it as a negative')
    return by


def draft(c,reference):
    # Commit the first complete alternative of this reader before viewing the other one.
    claims=[dict(step=g['step'],**g['accepted'][0]) for g in reference['groups']]
    used=sorted({r[0] for q in claims for r in q['refs']})
    return dict(id=c['id'],inspected=list(c['pool']),selected=used,claims=claims)


def passed(flags):
    return set(flags)-{'abstain'}=={'accepted'}


def summarize(rows):
    group_count=sum(x['binding_new']['denominator'] for x in rows)
    stats=dict(rows=len(rows),groups=group_count,
               excluded_projection=Counter(x['reason'] for x in rows if x['reason']))
    for mode in RULES:
        seen=[r[mode] for r in rows if r[mode] is not None]
        groups=[g for v in seen for g in v['groups']]
        stats[mode]=dict(scorable_groups=len(groups),passed=sum(map(passed,groups)),
            scorable_rows=len(seen),all_pass=sum(v['fidelity']==1 for v in seen),
            invalid_queries=sum(v['invalid_query'] for v in seen),
            flags=Counter(t for g in groups for t in g))
    cross=Counter()
    for row in rows:
        if row['excerpt_original'] is None:
            cross['unavailable']+=row['binding_new']['denominator']
            continue
        for a,b in zip(row['excerpt_original']['groups'], row['binding_new']['groups'],strict=True):
            key=('both' if passed(b) else 'old_only') if passed(a) else ('new_only' if passed(b) else 'neither')
            cross[key]+=1
    if sum(cross.values())!=group_count:
        raise ArithmeticError('incomplete cross-tab')
    stats['old_by_new']=cross
    return stats


def audit(cases, left, right, *, review=None, extra_passages=0):
    """All input cases already registered. Retain unpaired and projection counts."""
    if type(extra_passages)!=int or extra_passages not in (0,2):
        raise ValueError('these are the two proposed passage limits')
    items=list(cases)
    source={c['id']:c for c in items}
    if len(source)!=len(items) or not source:
        raise ValueError('nonempty unique panel required')
    a,b=index(source,left),index(source,right)
    final=index(source,review) if review is not None else None
    counts,tiers,post=Counter(),Counter(),Counter()
    results=defaultdict(list)
    for k,c in source.items():
        h=len(c['steps'])
        caps=dict(inspections=20,passages=h+extra_passages,slots=2*h)
        ta,tb=a[k]['tier'],b[k]['tier']
        tiers[ta+' / '+tb]+=1
        if final is not None:
            post[final[k]['tier']]+=1
        complete=ta in COMPLETE,tb in COMPLETE
        counts[{(True,True):'both',(True,False):'left_only',(False,True):'right_only',
                (False,False):'neither'}[complete]]+=1
        if not all(complete):
            continue
        drafts=draft(c,a[k]['ref']),draft(c,b[k]['ref'])
        pre=['both_C_only','one_Q','both_Q'][(ta=='qualified')+(tb=='qualified')]
        for i,name in enumerate(('left','right')):
            other=(b,a)[i][k]['ref']
            results['pre/'+pre+'/'+name].append(compare(c,other,drafts[i],**caps))
            if final is not None and final[k]['tier'] in COMPLETE:
                results['common/'+final[k]['tier']+'/'+name].append(
                    compare(c,final[k]['ref'],drafts[i],**caps))
    return dict(human_provenance_verified=False,approval_issued=False,
                contexts=len(source),has_review=final is not None,coverage=counts,
                pre_tiers=tiers,review_tiers=post if final is not None else None,
                scored={k:summarize(v) for k,v in results.items()})
