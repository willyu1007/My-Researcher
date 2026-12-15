from fractions import Fraction as F
from itertools import combinations
import unittest
from planning import Design, precision, capacity


class Screening(unittest.TestCase):
    def test_integer_inversion_covers_every_allocation(self):
        d = Design((4, 5), (2, 3))
        for a in range(5):
            for b in range(6):
                counts = [sum(i < a for i in x) + sum(i < b for i in y)
                          for x in combinations(range(4), 2)
                          for y in combinations(range(5), 3)]
                self.assertEqual([counts.count(t) for t in range(6)], d.mass(a, b))
                risk = sum(not (d.interval(x, x)[0] <= a+b <= d.interval(x, x)[1])
                           for x in counts)
                self.assertLessEqual(F(risk, len(counts)), F(1, 20))
                self.assertLessEqual(F(sum(d.upper(x) < a+b for x in counts), len(counts)), F(1, 20))

    def test_census_and_unresolved_rows(self):
        all_seen = Design((5, 7), (5, 7))
        self.assertEqual(all_seen.interval(3, 3), (3, 3))
        self.assertEqual(all_seen.interval(3, 7), (3, 7))
        self.assertEqual(all_seen.interval(0, 12), (0, 12))
        d = Design((9, 10), (2, 3))
        self.assertEqual(d.interval(0, 5), (0, 19))
        self.assertLessEqual(d.interval(1, 1)[1], d.interval(1, 3)[1])
        self.assertEqual(d.estimate((1, 1)), F(9, 2)+F(10, 3))
        for invalid in ((2, 1), (-1, 0), (0, 6)):
            with self.assertRaises(ValueError):
                d.interval(*invalid)

    def test_estimator_and_plan_do_not_promote_a_gate(self):
        self.assertEqual(precision(1), 2991)
        self.assertEqual(precision(.5), 1496)
        self.assertEqual(capacity(20, 12, reserve=96, cap=240, previous=24), 59)
        self.assertEqual(capacity(20, 12, reserve=220, cap=240, previous=24), 0)
        for draw in ((0, 5), (1, 6), (1, 2, 3)):
            with self.assertRaises(ValueError):
                Design((5, 5), draw)
