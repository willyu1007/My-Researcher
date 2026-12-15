"""Small hand-computable source-coupling examples."""
from fractions import Fraction as F
from unittest import TestCase


class OrderedCuts(TestCase):
    def test_two_labels_and_all_distinct(self):
        from shared_errors import factor
        # Four source IDs, all 12 directed pairs. Six forward pairs with
        # distinct labels, five with three labels, four with binary labels.
        self.assertEqual(factor(4, 1, 1, 2)[0], F(4, 12))
        self.assertEqual(factor(4, 1, 1, 3)[0], F(5, 12))
        self.assertEqual(factor(4, 1, 1, 9)[0], F(1, 2))
        # All (2,1)-orientations on four IDs. Best binary split 3+1.
        self.assertEqual(factor(4, 2, 1, 2)[0], F(3, 12))
        self.assertEqual(factor(4, 2, 1, 4)[0], F(1, 3))
        with self.assertRaises(ValueError):
            factor(3, 2, 2, 2)


    def test_all_labelings_and_lattice_correction(self):
        from verify_shared import brute, quadratic, lower_limit
        from shared_errors import factor
        for n, r, s, k in [(4, 2, 1, 2), (5, 1, 3, 3), (5, 2, 2, 4), (5, 1, 1, 2)]:
            self.assertEqual(factor(n, r, s, k)[0], brute(n, r, s, k))
            self.assertEqual(factor(n, r, s, k)[0], quadratic(n, r, s, k))
        # For equal linear densities the optimal continuous split is uniform.
        self.assertAlmostEqual(lower_limit(1, 1, 10), .45)
        self.assertAlmostEqual(lower_limit(1, 1, 2), .25)


    def test_unique_optimal_ordered_levels(self):
        from shared_errors import limiting
        for k in [2, 3, 5, 12, 80]:
            score, x = limiting(1, 1, k)
            self.assertAlmostEqual(score, (1-1/k)/2)
            for i, cut in enumerate(x):
                self.assertAlmostEqual(cut, i/k)
        self.assertAlmostEqual(limiting(2, 1, 2)[0], 4/27)
        u, cuts = limiting(3, 2, 11)
        v, rev = limiting(2, 3, 11)
        self.assertAlmostEqual(u, v)
        for a, b in zip(cuts, reversed(rev)):
            self.assertAlmostEqual(a, 1-b)


    def test_saturation_and_dense_limit(self):
        from shared_errors import factor, dense_bounds
        from math import comb
        for n, r, s in [(4, 2, 1), (6, 1, 1), (8, 2, 2), (10, 3, 4)]:
            k = n-r-s+2
            ideal = F(1, comb(r+s, r))
            self.assertEqual(factor(n, r, s, k)[0], ideal)
            self.assertLess(factor(n, r, s, k-1)[0], ideal)
        for ratio, expected in [(1, 0), (.5, .5), (.4, .8), (.25, 1.5)]:
            for v in dense_bounds(1, 1, ratio, 16):
                self.assertAlmostEqual(v, expected)
