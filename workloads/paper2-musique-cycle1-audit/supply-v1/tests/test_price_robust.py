from fractions import Fraction as F
from itertools import product
from math import exp,atanh
import unittest
import price_robust as u
import place_noise as n


class Dependence(unittest.TestCase):
    def test_placements(self):
        self.assertEqual(u.phi(F(1,3),F(1,3),F(1)),[F(2,3),0,0,F(1,3)])
        self.assertEqual(u.phi(F(2,3),F(1,3),0),[F(1,2),F(1,3),F(1,6),0])
        self.assertFalse(u.exception(F(1,3),F(1,3)))
        self.assertFalse(u.exception(F(1,2),F(3,10)))
        self.assertTrue(u.exception(F(3,5),F(6,25)))
        self.assertFalse(u.exception(F(3,5),F(0)))
        self.assertTrue(u.exception(F(2,3),F(1,6)))

    def test_saddle(self):
        for d,e in product([0,.1,1/3,.45,.6,.9,1],repeat=2):
            for x,y in [(1,1),(1,10),(2,2),(8,1),(1.1,3),(64,16),(1024,1)]:
                w=u.saddle(d,e,x,y)
                p=n.best(u.phi(d,e,w["f"]),x,y)
                self.assertNotEqual(w["action"][1],"D")
                self.assertAlmostEqual(p["price"],w["price"])
                for f in [d+e-1,d*e,1-abs(d-e)]:
                    r=u.phi(d,e,f)
                    self.assertGreaterEqual(n.performance(w,r)["net"]+1e-11,w["price"])
                    self.assertGreaterEqual(n.best(r,x,y)["price"]+1e-11,w["price"])
    def test_two_unique_laws(self):
        d,e=.6,.24
        w=u.saddle(d,e,1.01,exp(2*atanh(.6)/d))
        self.assertEqual(w["action"],"AR")
        self.assertGreater(w["f"],d+e-1+.01)
        q=u.saddle(d,e,128,1)
        self.assertAlmostEqual(q["f"],d+e-1)
        self.assertEqual(q["action"],"AR")

    def test_region(self):
        for a,b in product([F(1,2),F(2,3),F(7,10),F(3,4),F(9,10),1],repeat=2):
            d,e=2*a-1,2*b-1
            r=u.ceiling(d,e)
            z=[u.ceiling_gains(r,u.phi(d,e,f)) for f in [d+e-1,1-abs(d-e),d*e]]
            self.assertEqual(tuple(map(min,zip(*z))),(max(1,F(3,2)*a,2*a+b-1)/2,(1+max(a,b))/2))
