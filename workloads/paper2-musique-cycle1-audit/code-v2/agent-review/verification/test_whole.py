import unittest
import whole
from fractions import Fraction as F

class Edges(unittest.TestCase):
    def test_boundary_at_three_uses_different_weak_inequalities(self):
        # t=1 gives a nominal shortfall exactly three on the other anchored pair.
        pairs={(0,1):(0,10),(0,2):(1,6),(1,2):(1,-20)}
        for m in (0,1):
            ranges=whole.bands(pairs,1,m)
            self.assertEqual(set(ranges),{(0,1),(0,2)})
            self.assertEqual(whole.active(ranges,F(1)),{(0,1),(0,2)} if not m else {(0,1)})
            self.assertEqual(whole.active(ranges,F(2)),{(0,1),(0,2)})

    def test_all_pair_realization(self):
        for clauses in ([[1]],[[1],[-1]]):
            out=whole.verify(clauses)
            self.assertEqual(out["unavoidable"],len(clauses)==2)
            self.assertEqual(out["regimes"][0]["exact_ties"],out["regimes"][1]["exact_ties"])
            self.assertGreater(out["regimes"][0]["exact_ties"],0)
            self.assertGreater(out["engine_calls"],0)
