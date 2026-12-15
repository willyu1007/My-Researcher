"""Regrade sealed model sheets on the 24 old pairs. No pins inferred. No answer keys."""
from collections import Counter, defaultdict
from copy import deepcopy
from hashlib import sha256
import json
import sys
from zipfile import ZipFile

from grading import SOURCE, extent_score, measurement

sys.path.insert(0, str(SOURCE/'review'))
from locked import ARCHIVES, HERE, LOCKS, TOOLS, READERS, require
from presentation import variants, footprint, combine, NAMES
from analysis_q2 import assertions, as_submission

SIM = HERE.parent/'simulated-acceptance'
SIM_DIGESTS = {
    'birch': '891e63bcee7c94a2b03f1f7700b2f7f8a8cd1f25f88c0e6346b42034a5a6b1a3',
    'cedar': 'efd6b6ea5ef5f5c0ca043415d349d8604419340470c4fd51802303f99d31feb8',
    'elm': '1f8fb330eacc0b295ac1ffbda71f61b5451309e938ed2c13fd15952565f5c630',
    'maple': 'bedc5284fb756fadaf4573d12b9efde5a2a02de784fa55cdd726680a1db02a45'}
STRATA = ('neither_Q', 'one_Q', 'both_Q')


def read(path, expected):
    buf = path.read_bytes()
    require(sha256(buf).hexdigest() == expected, 'changed source '+path.name)
    return buf


def load():
    for f,h in LOCKS.items():
        read(HERE/f,h)
    read(SOURCE/'measurement.py',TOOLS['measurement.py'])
    read(SOURCE/'review/presentation.py',
         'e105ea7157bb58adf041c5cfc50897c7e9bf005c51952b33c388485300371aa1')
    pilot = json.loads(read(HERE.parent/'independent-review/display.json',
        '3156651f76cb30bc8727d2045cc4072084033e3093112f56ffd28741ecb4eb99'))
    later = json.loads(read(SIM/'logs/display.json',
        '75bae95b4d2d70312cbd67815fa8f5a5f38d9d76b4b97c9b69c028f9e69ddcbd'))
    index = {p:h for h,p in (v.split('  ',1) for v in
                          (HERE/'private/receipts.sha256').read_text().splitlines())}
    key_sha = dict((p,h) for h,p in (v.split('  ',1) for v in
                    (HERE/'protocol/lock.sha256').read_text().splitlines()))['private/key.json']
    key = json.loads(read(HERE/'private/key.json',key_sha))
    cases, labels = {}, {k:defaultdict(list) for k in ('pilot','simulation')}
    for role,side in READERS.items():
        archive = HERE/'packets'/(role+'.zip')
        read(archive,ARCHIVES[role])
        expected = {k for k,v in key.items() if v['side']==side}
        with ZipFile(archive) as z:
            data = [json.loads(z.read(f'{role}/cases/{i:02}.json')) for i in range(1,25)]
        require(len(data)==len(expected)==24 and {c['id'] for c in data}==expected,'wrong cases')
        for c in data:
            require(cases.setdefault(c['id'],c)==c,'different text')
        p = f'private/pilot/{role}/responses.jsonl'
        raws = {'pilot':read(HERE/p,index[p]),
                'simulation':read(SIM/'private/receipts'/(role+'.jsonl'),SIM_DIGESTS[role])}
        for name,raw in raws.items():
            lines = list(map(json.loads,raw.splitlines()))
            require(len(lines)==24 and {r['id'] for r in lines}==expected,'wrong readers')
            for r in lines:
                k = r['id']
                labels[name][k].append(measurement.adjudicable(cases[k],r))
    require(len(cases)==48 and len({r['pair'] for r in key.values()})==24,'changed unit count')
    return cases, key, labels, pilot, later


def independent(draft, target):
    """Positive drafts only. Literal code-point sets test complete alternatives."""
    votes = []
    for claim, g in zip(draft['claims'],target['groups'],strict=True):
        require(claim['step']==g['step'],'misaligned draft')
        coords = {(p,f,j) for p,f,a,b,_ in claim['refs'] for j in range(a,b)}
        votes.append(any(measurement.norm(claim['value'])==measurement.norm(w['value'])
                    and all((p,f,j) in coords for p,f,a,b,_ in w['refs'] for j in range(a,b))
                    for w in g['accepted']))
    return votes


def edit(case, draft):
    prepared, plans = variants(case,draft)
    prepared['restored'] = combine(case,prepared['split'],plans)
    prepared['reverse'] = deepcopy(prepared['split'])
    for claim in prepared['reverse']['claims']:
        claim['refs'].reverse()
    for name in ('halves', 'codepoints'):
        d = prepared[name] = deepcopy(draft)
        for claim in d['claims']:
            pieces = []
            for p,f,a,b,q in claim['refs']:
                stride = 1 if name=='codepoints' else (len(q)+1)//2
                for i in range(a,b,stride):
                    end = min(i+stride,b)
                    pieces.append([p,f,i,end,case['pool'][p][f][i:end]])
            claim['refs'] = pieces
    return prepared


def inspect(case,d,reference):
    res = {}
    for rule,grader in [('legacy',measurement.score), ('union',extent_score)]:
        row = grader(case,reference,d)
        require(not row['invalid_query'],'outside envelope')
        scores = [g == ['accepted'] for g in row['groups']]
        if rule=='union':
            require(scores==independent(d,reference),'coordinate-set oracle disagrees')
        res[rule] = scores
        res[rule+'_invalid'] = sum('invalid' in g for g in row['groups'])
    return res

def summarize(rows):
    report = dict(pairs=len({r['pair'] for r in rows}), contexts=len({r['context'] for r in rows}),
                  directions=len(rows), groups=sum(len(r['grades']['original']['union']) for r in rows))
    for rule in ('legacy','union'):
        report[rule] = {}
        for name in rows[0]['grades'] if rows else ():
            calls = [r['grades'][name] for r in rows]
            hits = [c[rule] for c in calls]
            report[rule][name] = [sum(sum(x) for x in hits),sum(all(x) for x in hits),
                                  sum(c[rule+'_invalid'] for c in calls)]
    report['unchanged_originals'] = all(r['grades']['original']['union']==
                                        r['grades']['original']['legacy'] for r in rows)
    return report


def main():
    cases, key, datasets, pilot, later = load()
    output = dict(scope='Two batches on the same 24 old pairs, diagnostic extents only. No human data.',
                  columns=['accepted_groups','full_directions','invalid_groups'],
                  unobserved_pins=True, human_provenance_verified=False)
    for name, group in datasets.items():
        counts = Counter()
        rows = []
        for k in sorted(cases):
            readings = group[k]
            require(len(readings)==2,'missing record')
            case = cases[k]
            count = sum(a['complete'] for a in readings)
            counts[count] += 1
            if count != 2:
                continue
            for i,reader in enumerate(readings):
                draft = as_submission(case,assertions(reader))
                modes = edit(case,draft)
                for mode,j in [('self',i),('cross',1-i)]:
                    grades = {}
                    for variant,d in modes.items():
                        grades[variant] = item = inspect(case,d,readings[j])
                        if variant in ('duplicate','split','reverse','restored','halves','codepoints'):
                            require(footprint(draft)==footprint(d),'bad transformation')
                            require(item['union']==grades['original']['union'] and not item['union_invalid'],
                                    'different score or invalid for same covered characters')
                    rows.append(dict(context=k,pair=key[k]['pair'],mode=mode,direction=i,grades=grades,
                                tier=STRATA[sum(a['qualified'] for a in readings)]))
        result = output[name] = dict(complete_by_0_1_2_readers=[counts[i] for i in range(3)])
        for mode in ('self','cross'):
            mode_rows = [r for r in rows if r['mode']==mode]
            result[mode] = report = {}
            for tier in ('all',*STRATA):
                selected = [r for r in mode_rows if tier=='all' or r['tier']==tier]
                report[tier] = stats = summarize(selected)
                if name=='pilot':
                    base = pilot[mode][tier]['success']
                else:
                    base = {s:[g['hits'],g['all_pass']] for s,g in
                            later['by_reference'][mode][tier]['methods'].items()}
                for s,expected in base.items():
                    require(stats['legacy'][s]==list(expected)+[0],'failed locked historical replay')
            report['directions'] = [summarize([r for r in mode_rows if r['direction']==i]) for i in (0,1)]
        result['coordinate_oracle_comparisons'] = sum(len(r['grades'])*len(r['grades']['original']['union'])
                                                     for r in rows)
    return output


if __name__ == '__main__':
    print(json.dumps(main(),indent=2,sort_keys=True))
