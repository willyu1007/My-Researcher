from unittest import TestCase
from fractions import Fraction as F
from signal_graph import negative, evaluate, impossible, arc_mask, primal_bases, possible, obstruct


class TestPotential(TestCase):
    def test_sign_interior(self):
        for p in ((1,-3,2),(1,-997,50),(2,-7,6),(-1,2),(1,-5)):
            t=negative(p)
            self.assertTrue(0<t<1 and evaluate(p,t)<0)
        for p in ((4,-12,9),(1,-1),(0,1,-1),(1,-6,9),(1,-3,3,-1),(1,-2,1),(0,0)):
            self.assertIsNone(negative(p))

    def test_directed_star(self):
        m=6
        E=((0,3),(1,3),(2,3),(3,0),(4,1),(5,2))
        E=arc_mask(m,E)
        self.assertTrue(impossible(m,E,F(3,4)))
        self.assertFalse(impossible(m,E,F(2,5)))
        self.assertTrue(obstruct(m,E))

    def test_cyclic(self):
        for m in range(3,6):
            E=arc_mask(m,[(i,(i+1)%m) for i in range(m)])
            self.assertFalse(obstruct(m,E))
            self.assertFalse(impossible(m,E,F(2,3)))
        E=arc_mask(3,[(0,1),(0,2),(1,2),(2,1)])
        self.assertFalse(obstruct(3,E))
        self.assertTrue(possible(E,primal_bases(3,F(1,2))))
