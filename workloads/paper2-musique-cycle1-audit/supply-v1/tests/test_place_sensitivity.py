import unittest
from fractions import Fraction as F
from itertools import product
from math import comb
import place_sensitivity as s
import price_robust as r
import intent


class Sensitivity(unittest.TestCase):
    def test_cube(self):
        for n in (1,2,6,9):
            v=list(s.cube(n))
            self.assertEqual(len(v),comb(n+3,3))
            for row in v:
                self.assertEqual(sum(row),n)
                x=s.identify(row)
                a,b=F(row[0]+row[1],n),F(row[0]+row[2],n)
                a,b=max(a,1-a),max(b,1-b)
                self.assertEqual(x["independent"],intent.target(a,b))
                self.assertEqual(x["one_law"],not r.exception(2*a-1,2*b-1))

    def test_hull(self):
        self.assertTrue(s.identify([25,5,5,1])["joint"])
        self.assertFalse(s.identify([24,6,6,0])["joint"])
        self.assertTrue(s.identify([24,6,6,0])["independent"])
        self.assertFalse(s.identify([80,0,0,80])["joint"])
        self.assertFalse(s.identify([1,2,0,1])["joint"])
        self.assertTrue(s.identify([0,0,0,24])["joint"])

    def test_distance(self):
        self.assertEqual(s.distance([32,4,2,1],[32,5,1,1]),1)
        self.assertTrue(s.identify([10,1,2,1])["date"])
        self.assertFalse(s.identify([10,1,1,1])["date"])
