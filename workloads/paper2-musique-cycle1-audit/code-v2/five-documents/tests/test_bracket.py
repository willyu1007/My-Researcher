import unittest
from fractions import Fraction as F
from bracket import bounds, walk_all, cuts


class DirectBracket(unittest.TestCase):
    def test_no_solver_or_root_needed(self):
        L, U = bounds()
        self.assertGreater(L,F("237.358342355741"))
        self.assertLess(L,U)
        self.assertLess(U,F("237.358342355742"))
        self.assertLess(U-L,F(1,10**12))

    def test_all_unnormalized_families(self):
        out = walk_all(cuts())
        self.assertEqual(sum(out[1:]),12**10)
        self.assertGreater(out[1],0)
        self.assertGreater(out[2],0)
