from unittest import TestCase
import star_audit as a
from fractions import Fraction as F


class Audits(TestCase):
    def test_set(self):
        for r in range(2,5):
            self.assertTrue(a.exhaust(r)["orders"]>0)
            self.assertGreater(a.exhaust(r)["profiles"],2)

    def test_reference(self):
        z=a.solve(2,(F(3,5),F(4,5)))
        lo,hi=a.interval(2,(F(3,5),F(4,5)),z)
        self.assertLess(hi-lo,1e-6)
        self.assertLessEqual(lo,F(1,5))
        self.assertGreaterEqual(hi,F(1,5))
        z["scale"][0]*=50
        with self.assertRaises(ValueError):
            a.interval(2,(F(3,5),F(4,5)),z)

    def test_boundary_search(self):
        from star_cert import axis
        for r,u in [(2,(F(3,5),F(19,20))),(3,(F(1,2),F(19,20)))]:
            z=axis(r,u)
            l,h=a.interval(r,u,z)
            self.assertLess(h-l,F(1,10**25))
        self.assertIsNone(axis(2,(F(9,10),F(19,20))))
