"""A fictional named issuer, a rate and a compulsory bridge."""
from copy import deepcopy
import unittest

from grading import extent_score, binding_score, bindings, measurement

C = dict(id='A', steps=['Issuer?', 'Its 2002 rate?'], pool={
    'a': dict(title='Index', body='🦊 issued by X.'),
    'b': dict(title='X', body='Rate in 2002 was 4%. In 2003, 7%. In 2004, 4%.'),
    'c': dict(title='X', body='Rate in 2002 was 4%.'),
    'd': dict(title='Z', body='Rate in 2002 was 4%.')})

def span(p, a=0, b=None, f='body'):
    t = C['pool'][p][f]
    b = len(t) if b is None else b
    return [p, f, a, b, t[a:b]]

def pin(p, text, f='body', last=False):
    doc = C['pool'][p][f]
    start = (doc.rindex if last else doc.index)(text)
    return span(p, start, start+len(text), f)

FIRST = dict(step=1, value='X', refs=[span('a')])
TITLE = span('b', f='title')
RATE = dict(step=2, value='4%', refs=[TITLE,span('b',0,20)])
DRAFT = dict(id='A', inspected=['a','b','c','d'],selected=['a','b'],claims=[FIRST,RATE])
BASE = dict(id='A',complete=True, tier='qualified',groups=[
    dict(step=1,accepted=[dict(value='X',refs=FIRST['refs'])],incompatible=[]),
    dict(step=2,accepted=[dict(value='4%',refs=RATE['refs'])],incompatible=[
        dict(value='7%',refs=[TITLE,pin('b','In 2003, 7%.')])])])

class Extent(unittest.TestCase):
    def test_union_overlaps_adjacencies_value_and_whitespace(self):
        self.assertEqual(measurement.score(C,BASE,DRAFT)['fidelity'],1)
        for bounds in [[(0,14),(7,20)],[(0,18),(18,20)],[(0,4),(4,5),(5,20)]]:
            draft = deepcopy(DRAFT)
            draft['claims'][1]['refs']=[TITLE]+[span('b',x,y) for x,y in bounds]
            self.assertEqual(measurement.score(C,BASE,draft)['fidelity'],.5)
            before=deepcopy(draft)
            self.assertEqual(extent_score(C,BASE,draft),measurement.score(C,BASE,DRAFT))
            self.assertEqual(before,draft)

BRIDGE = dict(subject=[pin('a','🦊')],relation=[pin('a','issued by')],scope=[],value=pin('a','X'))

def rate(source='b', year='2002', value='4%', last=False):
    return dict(subject=[span(source,f='title')],relation=[pin(source,'Rate')],
                scope=[pin(source,year)],value=pin(source,value,last=last))

REF = dict(id='A',groups=[dict(step=1,accepted=[BRIDGE],incompatible=[]),
                         dict(step=2,accepted=[rate(),rate('c')],incompatible=[rate('b','2003','7%')])])
PINS = dict(DRAFT,claims=[dict(step=1,pins=BRIDGE,refs=FIRST['refs']),
                          dict(step=2,pins=rate(),refs=RATE['refs'])])
LIMITS = dict(inspections=4,passages=3,slots=4)

def score(draft, ref=REF, **limits):
    return binding_score(C,ref,draft,**(LIMITS|limits))

class Binding(unittest.TestCase):
    def test_display_can_cross_a_binding_including_the_value(self):
        self.assertEqual(score(PINS)['fidelity'],1)
        d=deepcopy(PINS)
        d['claims'][0]['refs']=[span('a',0,6), span('a',4)]
        d['claims'][1]['refs']=[span('b',18,20), TITLE, span('b',0,2), span('b',2,10),
                                span('b',9,18), span('b',21,22)]
        self.assertEqual(bindings.score(C,REF,d,**LIMITS)['fidelity'],0)
        self.assertEqual(score(d),score(PINS))

    def test_holes_title_and_unused_white_space(self):
        for refs in [[TITLE,span('b',0,9),span('b',10,20)],
                     [span('b')], [TITLE,span('b',0,18),span('b',19)]]:
            d=deepcopy(PINS)
            d['claims'][1]['refs']=refs
            self.assertEqual(score(d)['groups'], [['accepted'],['invalid']])
        d=deepcopy(PINS)
        d['claims'][1]['refs']+=[span('b',20,21)]  # white after the full stop
        self.assertEqual(score(d),score(PINS))

    def test_same_value_wrong_position_and_wrong_condition(self):
        for bad,status in [(dict(rate(),value=pin('b','4%',last=True)),'unmatched'),
                           (dict(rate(),scope=[pin('b','2003')]),'unmatched'),
                           (rate('b','2003','7%'),'incompatible')]:
            d=deepcopy(PINS)
            d['claims'][1].update(pins=bad,refs=[TITLE,span('b')])
            self.assertEqual(score(d)['groups'][1],[status])
            d['claims'].append(PINS['claims'][1])
            self.assertEqual(score(d)['groups'][1],['accepted',status])
            self.assertEqual(score(d)['fidelity'],.5)

    def test_alternative_and_splice_across_sources_or_claims(self):
        d=deepcopy(PINS)
        d['selected'].append('c')
        d['claims'][1].update(pins=rate('c'),refs=[span('c'),span('c',f='title')])
        self.assertEqual(score(d)['fidelity'],1)
        d['claims'][1]['pins']['value']=pin('b','4%')
        d['claims'][1]['refs']+=RATE['refs']
        self.assertEqual(score(d)['groups'][1],['unmatched'])
        d['claims'][1].update(pins=rate(),refs=[TITLE,span('b',0,9),span('c',9,20)])
        self.assertEqual(score(d)['groups'][1],['invalid'])
        d['claims'].append(dict(step=2,pins=rate(),refs=[span('b',9,20)]))
        self.assertEqual(score(d)['groups'][1],['invalid'])

    def test_duplicate_bad_piece_and_irreversible_detail(self):
        for ref in [span('b')[:-1]+['not original'], ['b','body',True,2,'a'],
                    ['b','body',3,3,''],['b','body',-1,2,'Ra'],['b',[],0,2,'Ra'],
                    None, [], [['b'],'title',0,1,'X']]:
            d=deepcopy(PINS)
            d['claims'][1]['refs'].append(ref)
            self.assertEqual(score(d)['groups'][1],['invalid'])
            self.assertEqual(extent_score(C,BASE,dict(DRAFT,claims=[FIRST,dict(RATE,
                refs=RATE['refs']+[ref])]))['groups'][1],['invalid'])
        for attr in ['refs','pins']:
            d=deepcopy(PINS)
            if attr=='refs':
                d['claims'][1]['refs'].append(span('d'))
            else:
                d['claims'][1]['pins']['scope'].append(pin('d','2002'))
            self.assertTrue(score(d)['invalid_query'])

    def test_raw_budgets_routing_and_fixed_denominator(self):
        duplicate=dict(PINS, claims=PINS['claims']*2)
        self.assertTrue(score(duplicate,slots=3)['invalid_query'])
        self.assertEqual(score(duplicate),score(PINS))
        self.assertTrue(score(dict(PINS,selected=['a','b']*2))['invalid_query'])
        self.assertTrue(score(dict(PINS,inspected=['a','b']*3))['invalid_query'])
        self.assertTrue(score(dict(PINS,claims=[dict(step=True,abstain=True)]))['invalid_query'])
        self.assertTrue(score(None)['invalid_query'])
        self.assertEqual(score(dict(PINS,claims=[PINS['claims'][1]]))['fidelity'],.5)
        self.assertEqual(score(dict(PINS,claims=[dict(step=1,abstain=True)]))['fidelity'],0)
        with self.assertRaises(ValueError):
            score(PINS,slots=False)
        with self.assertRaises(ValueError):
            score(PINS,ref=dict(REF,groups=REF['groups'][:1]))
        with self.assertRaises(ValueError):
            alt=deepcopy(REF)
            alt['groups'][1]['incompatible'].append(rate())
            score(PINS,ref=alt)
