from fractions import Fraction as F
from unittest import TestCase
from prior_graph import conic


class TestConic(TestCase):
    def test_basic(self):
        cols=[(1,2,0),(0,2,1),(1,2,0),(0,0,0)]
        self.assertTrue(conic(cols,(2,6,1)))
        self.assertFalse(conic(cols,(2,5,1)))
        self.assertTrue(conic(cols,(0,0,0)))
        self.assertFalse(conic([], (1,)))
    def test_tiny(self):
        s=F(1,10**70)
        self.assertFalse(conic([(1,1),(1,1+s)],(1,1-s)))
        self.assertTrue(conic([(1,1),(1,1+s)],(1,1+s/2)))
