import unittest
from itertools import combinations
from supply_cover import index, packing, greedy_cover, rounded_cover, check, fractional_cover


class CoverTest(unittest.TestCase):
    def test_triangle_one_is_sharp(self):
        sets = index([[("a", 1), ("b", 2)], [("b", 2), ("c", 3)], [("c", 3), ("a", 1)]])
        selected = packing(sets)
        self.assertEqual(len(selected), 1)
        weights = fractional_cover(sets, seconds=10)
        self.assertEqual(check(sets, selected, *weights)["ceiling"], 1)

    def test_verification(self):
        sets = index([list("ab"),list("bc"),list("d")])
        self.assertEqual(check(sets, packing(sets), *greedy_cover(sets))["floor"], 2)
        with self.assertRaises(ValueError):
            check(sets, [0, 1], *greedy_cover(sets))
        with self.assertRaises(ValueError):
            check(sets, [0, 0], *greedy_cover(sets))
        with self.assertRaises(ValueError):
            check(sets, [0], {0:1, 2:1}, 1)
        with self.assertRaises(ValueError):
            check(sets, [0], {0:1, 2:1, 3:1, 1:-1}, 1)

    def test_repair_uses_integers(self):
        sets = index([list("ab"),list("bc"),list("d")])
        ratio = rounded_cover(sets, {1:0.9998, 3:.94}, 100)
        self.assertEqual(check(sets, [1, 2], *ratio)["ceiling"], 2)

    def test_greedy_bounds_hold_on_small_sets_including_isolated_items(self):
        import random
        rng = random.Random(12)
        for _ in range(40):
            rows = [set([i+6] + rng.sample(range(6), rng.randrange(4))) for i in range(9)]
            opt = max(k for k in range(10) if any(len(set().union(*c))==sum(map(len,c))
                                                    for c in combinations(rows, k)))
            sets = index(rows)
            ans = check(sets, packing(sets), *greedy_cover(sets))
            self.assertLessEqual(ans["floor"], opt)
            self.assertGreaterEqual(ans["ceiling"], opt)
