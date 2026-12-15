from unittest import TestCase
from fractions import Fraction as F
from prior_graph import law
from regret import price_full,matched,proof,loss,matchings,verify_witness,penalty


class TestRegret(TestCase):
    def test_full(self):
        p=law(9,2,2,1)
        self.assertEqual(price_full(p,F(5),F(1,2)),[F(5,2),F(6,5),F(6,5),F(1,10)])
        self.assertEqual(price_full(p,F(0),F(1)),[0]*4)
        self.assertEqual(price_full(law(1,1,1,1),F(10),F(1,2)),[F(5,2)]*4)
        self.assertEqual(price_full(law(91,3,3,3),F(1),F(1)),[F(1),0,0,0])
    def test_match(self):
        self.assertEqual(len(list(matchings(range(6)))),15)
        self.assertEqual(loss(law(3,3,1,1),[(0,1),(2,3)])[0],0)
        self.assertGreater(loss(law(9,2,2,1),[(0,2),(1,3)])[0],0)
    def test_witness(self):
        p=law(55,22,10,7,5,1)
        for m in matchings(range(6)):
            for total in [F(0),F(1),F(4),F(10000)]:
                for r in (F(1,2),F(2,3),F(1)):
                    c=price_full(p,total,r)
                    z,case=matched(p,m,c,r)
                    verify_witness(p,m,c,r,z)
                    self.assertIsNotNone(proof(p,m,c,r))
        with self.assertRaises(ValueError):
            verify_witness(p,[(0,1),(2,3),(4,5)],[F(0)]*6,F(1),[F(1)]*6)
    def test_penalty(self):
        a,b=F(2,5),F(1,5)
        self.assertAlmostEqual(penalty(a,b,1),penalty(a,b,2))
        self.assertGreater(penalty(a,b,2),penalty(a,b,5))
        self.assertAlmostEqual(penalty(a,a,1),0)
