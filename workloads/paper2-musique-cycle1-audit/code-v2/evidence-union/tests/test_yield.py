from fractions import Fraction as F
from itertools import combinations
import unittest
import allocation as a

class Finite(unittest.TestCase):
    def test_exhaust_every_allocation_in_a_small_frame(self):
        for k in range(8):
            for want in (1,2,3):
                vals=[]
                for m in range(max(0,k-4),min(3,k)+1):
                    positives=set(range(m))|set(range(3,3+k-m))
                    hits=[len(positives.intersection(x+y)) for x in combinations(range(3),1)
                          for y in combinations(range(3,7),2)]
                    p=F(sum(n>=want for n in hits),len(hits))
                    self.assertEqual(a.chance((3,4),(1,2),(m,k-m),want),p)
                    vals.append(p)
                simple=a.chance((7,),(3,),(k,),want)
                self.assertLessEqual(min(vals),simple)
                self.assertGreaterEqual(max(vals),simple)
                self.assertEqual(a.envelope((3,4),(1,2),k,want)['worst'],min(vals))

    def test_no_posthoc_switch_or_missing_tier(self):
        self.assertEqual(a.min_draw(7,2,2,F(1)),7)
        self.assertIsNone(a.min_draw(7,1,2,F(1,2)))
        with self.assertRaises(ValueError):
            a.envelope((4,3),(0,2),2,1)
