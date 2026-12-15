from unittest import TestCase
from fractions import Fraction as F
from sorted_blocks import build, certify, branch


class TestSorted(TestCase):
    def test_mass_transfer(self):
        p=[F(7,10)]+[F(1,10)]*3
        a=[F(8)]*2
        x=[F(8),F(0),F(8),F(0)]
        info=build(p,a,x)
        self.assertEqual(info["receivers"],[0])
        self.assertGreater(info["r"][0],F(1,2))
        self.assertTrue(certify(p,a,x,info)>=0)
        info["r"][0]+=F(1,20)
        with self.assertRaises(ValueError):
            certify(p,a,x,info)
    def test_diffuse_and_tied(self):
        p=[F(1,6)]*6
        a=[4,0,0]
        d=build(p,a,[0,1,1,1,0,1])
        self.assertEqual(d["receivers"],[])
        self.assertEqual(d["high"],[])
        x=[4,0,0,8,4,0]
        a=[8,4,4]
        p=[F(7,20),F(1,10),F(1,20)]*2
        d=build(p,a,x)
        self.assertEqual(d["high"],[0,3])
        self.assertEqual(d["receivers"],[0])
        self.assertTrue(certify(p,a,x,d)>=0)
    def test_counterexample_survives(self):
        self.assertTrue(branch(39)["rescued"])
        self.assertTrue(branch(100)["rescued"])
        with self.assertRaises(ValueError):
            branch(38)
    def test_invalid(self):
        with self.assertRaises(ValueError):
            build([F(1,4)]*4,[1,1],[2,0,0,0])
