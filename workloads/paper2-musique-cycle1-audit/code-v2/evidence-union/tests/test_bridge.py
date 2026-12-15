import unittest
from copy import deepcopy
import grading
from test_grading import C, REF, PINS, span, pin, LIMITS, TITLE

def annotated():
    g1, g2 = REF['groups']
    return dict(id=C['id'],groups=[
        dict(step=1, accepted=[dict(pins=g1['accepted'][0],refs=[span('a')])], incompatible=[]),
        dict(step=2, accepted=[dict(pins=ps,refs=[span(p,f='title'),span(p)])
                               for p,ps in zip(('b','c'),g2['accepted'])],
             incompatible=[dict(pins=g2['incompatible'][0],refs=[TITLE,span('b')])])])

class Projection(unittest.TestCase):
    def test_unprojectable_split_is_separate_from_valid_pin_match(self):
        draft = deepcopy(PINS)
        draft['claims'][1]['refs'] = [TITLE,span('b',0,18),span('b',18,20)]
        result = grading.compare(C,annotated(),draft,**LIMITS)
        self.assertIsNone(result['excerpt_original'])
        self.assertEqual(result['reason'],'value_not_in_one_raw_excerpt')
        self.assertEqual(result['extent']['groups'][1],['unmatched'])
        self.assertEqual(result['binding_original']['groups'][1],['invalid'])
        self.assertEqual(result['binding_new']['groups'][1],['accepted'])

    def test_newly_accepted_pins_are_not_automatically_truth(self):
        out=grading.compare(C,annotated(),PINS,**LIMITS)
        self.assertIsNone(out['reason'])
        self.assertEqual(out['excerpt_original']['fidelity'],.5)
        self.assertEqual(out['extent']['fidelity'],.5)
        self.assertEqual(out['binding_new']['fidelity'],1)
        broken=deepcopy(PINS)
        broken['claims'][0]['refs']=[]
        loss=grading.compare(C,annotated(),broken,**LIMITS)
        self.assertIsNone(loss['extent'])
        self.assertEqual(loss['binding_new']['fidelity'],.5)
        alias=annotated()
        alias['groups'][1]['incompatible'][0]['pins']=dict(REF['groups'][1]['incompatible'][0],
                                                           value=pin('b','4%',last=True),
                                                           scope=[pin('b','2004')])
        loss=grading.compare(C,alias,PINS,**LIMITS)
        self.assertIsNone(loss['extent'])
        self.assertEqual(loss['reason'],'valid_and_conflict_values_collide')

    def test_paired_query_denominators_and_strata(self):
        frozen=[(C,REF)]
        self.assertEqual(grading.batch(frozen,[],**LIMITS)['macro'],0)
        self.assertEqual(grading.batch(frozen,[PINS,PINS],**LIMITS)['macro'],0)
        self.assertEqual(grading.batch(frozen,[PINS],**LIMITS)['macro'],1)
        self.assertIsNone(grading.batch([],[],**LIMITS)['macro'])
        alt=deepcopy(REF)
        alt['groups'][1]['incompatible']=[]
        with self.assertRaises(ValueError):
            grading.batch(frozen+[(dict(C,id='B'),dict(alt,id='B'))],[],**LIMITS)
        with self.assertRaises(ValueError):
            grading.batch(frozen,[dict(PINS,id='x')],**LIMITS)

    def test_draft_signature_never_uses_arm_or_reference_to_merge_readouts(self):
        def signature(d):
            return grading.readout_key(C,d,**LIMITS)
        variant=deepcopy(PINS)
        variant['claims'][1]['refs']=[TITLE,span('b',0,17),span('b',17,20)]
        variant['claims'].reverse()
        variant['selected'].append('c')
        self.assertEqual(signature(variant),signature(PINS))
        variant['claims'][0]['refs']=[TITLE,span('b')]
        self.assertEqual(signature(variant),signature(PINS))
        variant['claims'][0]['pins']['value']=pin('b','4%',last=True)
        self.assertNotEqual(signature(variant),signature(PINS))
        variant['selected']=['a']
        with self.assertRaises(ValueError):
            signature(variant)
