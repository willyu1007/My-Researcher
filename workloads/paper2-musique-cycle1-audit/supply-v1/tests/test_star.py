from fractions import Fraction as f
from math import log2
from unittest import TestCase

import star


class TestStar(TestCase):
    def test_selection(self):
        for r in range(2,5):
            a=list(star.actions(r))
            for x in [1,f(3,2),f(2),f(5),f(13,3)]:
                for y in [1,2,4]:
                    self.assertEqual(star.price(r,x,y),max(sum(x**i*y**j for i,j in z) for z in a))
            self.assertEqual(star.cumulative(r,a),star.envelope(r))

    def test_rates(self):
        cases=[(f(1,2),f(3,4),"free"),(f(1,2),f(1),"last"),
               (f(11,20),f(3,4),"line"),(f(11,20),f(81,100),"joint_mix"),
               (f(3,4),f(15,16),"joint"),(f(3,4),f(4,5),"early"),
               (f(9,10),f(1),"joint"),(1,1,"perfect")]
        for u,v,kind in cases:
            result=star.frontier(2,u,v)
            self.assertEqual(result["kind"],kind)
            self.assertLess(result["hi"]-result["lo"],f(1,10**14))
        self.assertAlmostEqual(star.frontier(2,f(3,5),f(3,4))["bits"],.2)
        self.assertAlmostEqual(star.frontier(4,f(1,2),1)["bits"],1)
        self.assertAlmostEqual(star.frontier(17,1,1)["bits"],log2(34))
        with self.assertRaises(ValueError):
            star.frontier(2,0.555,1)

    def test_gap(self):
        k=star.gap(2)
        self.assertGreater(k["x"],2)
        self.assertGreater(k["bits"],log2(1+(2**.5-1)/4))
        for r in [3,4,40,100]:
            z=star.gap(r)
            self.assertEqual(z["x"],r)
            self.assertAlmostEqual(z["bits"],log2(1+(r**(1-1/r)-1)/(2*r)))

    def test_type_ambiguity(self):
        self.assertTrue(star.frontier(2,f(1,2),1))
        with self.assertRaises(ValueError):
            star.frontier(2,.5,1)
