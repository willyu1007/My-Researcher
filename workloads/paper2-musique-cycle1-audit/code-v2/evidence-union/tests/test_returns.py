import unittest
from fractions import Fraction as F
from itertools import product

import shared


class Return(unittest.TestCase):
    def test_one_run_does_not_permit_switching_inside_a_class(self):
        # Pointwise possibility reads + - + by changing x half way.
        result = shared.bounds([{'x'},{'x'},{'t'}], {'t':True})
        self.assertTrue(result['pointwise_possible'])
        self.assertFalse(result['possible'])
        self.assertFalse(result['unavoidable'])
        self.assertIsNone(result['triplet'])
        self.assertIn('x',result['avoid'])
        self.assertTrue(shared.bounds([{'t'},{'x'},{'f'},{'t'}],
                                     {'t':True,'f':False})['unavoidable'])

    def test_reusing_one_label_forces_a_return_with_no_common_triplet(self):
        a=[{'x'},{'f'},{'t'},{'x'},{'t'}]
        fixed={'t':True,'f':False}
        q=shared.bounds(a,fixed)
        self.assertFalse(q['pointwise_certain'])
        self.assertTrue(q['unavoidable'])
        self.assertIsNone(q['avoid'])
        self.assertEqual(q['width'],1)
        self.assertIsNone(shared.bounds(a,fixed,max_states=1)['unavoidable'])

    def test_gaps_and_coherent_certificates(self):
        fixed={'t':True,'f':False}
        for a in [[{'x'},{'w'},{'x','v'},{'t'},{'y'},{'x'}],
                  [{'x','y'},{'t'},{'x'},{'f'},{'v','y'},{'x'},{'f'}],
                  [{'q'},{'q','f'},{'q'},{'t'},{'f'}]]:
            keys=sorted(set.union(*a)-fixed.keys())
            complete=[fixed|dict(zip(keys,bits)) for bits in product((True,False),repeat=len(keys))]
            trials=[shared.event(a,v) for v in complete]
            b=shared.bounds(a,fixed)
            self.assertEqual((b['possible'],b['unavoidable']),(any(trials),all(trials)))
            if b['avoid'] is not None:
                self.assertIn(b['avoid'],complete)
            if b['attain'] is not None:
                self.assertIn(b['attain'],complete)

    def test_project_the_response_after_intersection(self):
        lines={(1,2):(0,4),(3,4):(0,4),(1,5):(0,0),(3,5):(0,0)}
        colors=dict(zip(lines,['h1','h2','b','b']))
        out=shared.requests(lines,colors,(1,2),1,1)
        self.assertEqual(out['response'],{'h1','h2'})
        self.assertEqual(out['fixed'],{'h1','h2','b'})
        self.assertEqual(out['segments'][0]['minimal'],(frozenset(['h1','h2','b']),))
        seq=shared.word(lines,colors,(1,2),1,1)
        self.assertTrue(all(r=={'h1','h2'} for r in seq['rows']))
        with self.assertRaises(ValueError):
            shared.word(lines,{},(1,2),1,1)
