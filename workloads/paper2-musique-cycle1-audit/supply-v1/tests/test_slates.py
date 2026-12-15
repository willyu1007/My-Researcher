from unittest import TestCase
from fractions import Fraction as F
import slates as S


class TestSlates(TestCase):
    def test_small(self):
        self.assertEqual(len(list(S.regular(4,1))),3)
        self.assertEqual(len(list(S.regular(6,2))),70)
        self.assertEqual(len(list(S.regular(5,3))),0)
        H=S.cycle(5)
        self.assertFalse(S.check(H,F(3,5),1)["feasible"])
        self.assertTrue(S.check(H,F(2,3),1)["feasible"])
        self.assertFalse(S.clusters(H))
    def test_threshold(self):
        for n in range(3,11):
            H=S.layers(n)
            self.assertTrue(S.check(H,1,1)["feasible"])
            self.assertFalse(S.check(H,F(999,1000),1)["feasible"])
            self.assertFalse(S.clusters(H))
            self.assertTrue(S.check(S.cliques(2,n),1,20)["feasible"])
    def test_gram(self):
        H=S.cycle(6)
        Z=S.profile(H,2,1)
        self.assertTrue(S.semidefinite(Z))
        self.assertFalse(S.semidefinite([[F(0),F(1)],[F(1),F(0)]]))
        self.assertEqual(sum(S.semidefinite([[F(x),F(0)],[F(0),F(1)]]) for x in (-1,0,1)),2)
        with self.assertRaises(ValueError):
            S.check(((1,),(),(0,)),1,2)
    def test_asymmetric(self):
        r=S.check(S.cliques(3,5),F(3,4),F(1))
        self.assertTrue(r["feasible"])
        self.assertTrue(r["slack"]>0)
        self.assertEqual(r["s"],5)
        self.assertEqual(r["L"],F(7,4)-F(23,60))
    def test_rank(self):
        for t in range(4,8):
            for g,d in [(S.triangular(t),t-1),(S.rook(t),2*t-2)]:
                info=S.check(g,1,1)
                self.assertEqual(info["rank"],d)
                self.assertEqual(info["bound"],d)
                self.assertTrue(info["feasible"])
                self.assertNotEqual(info["m"]%info["s"],0)
