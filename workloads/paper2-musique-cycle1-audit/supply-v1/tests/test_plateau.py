from unittest import TestCase
from fractions import Fraction as F
from plateau import parameters,split,verify_bank,verify_constants,decision
from margin import even
import numpy as np


class TestPlateau(TestCase):
    def test_extremal(self):
        for m in (3,4,9,500,10000000):
            for b in (F(1,10**10),F(3),F(1),F(10**14)):
                self.assertTrue(verify_constants(m,F(1),b))
    def test_example(self):
        x,q,s,w=split()
        self.assertEqual(w.shape,(5,))
        self.assertEqual(x.shape,(4,2,5))
        self.assertLess(verify_bank(x,q,s,2**-26,1),1e-10)
        ranks=decision(x,w,2**-26,1)
        self.assertEqual(tuple(ranks[0]),(0,1))
        self.assertEqual(sorted(ranks[1]),[0,0,1,1])
    def test_wrong_gap(self):
        z,x,q,s=even(4,1,1)
        docs=np.repeat(x[:,None,:],3,axis=1)
        self.assertLess(verify_bank(docs,q,s,1,1),1e-10)
        with self.assertRaises(ValueError):
            verify_bank(docs,q,s,2,1)
