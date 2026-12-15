import unittest
from itertools import permutations, product


class FixedIncidence(unittest.TestCase):
    def test_height_below_number_of_levels_and_cycle_obstruction(self):
        from incidence import place
        path = [((i,), (i+1,)) for i in range(4)]
        self.assertIsNone(place(path, 4))
        heights = place(path, 5)
        self.assertEqual([heights[i] for i in range(5)], [4, 3, 2, 1, 0])
        self.assertIsNone(place(path + [((4,), (0,))], 7))
        pair = [((0, 1), (2, 3)), ((0, 2), (3, 4))]
        self.assertIsNone(place(pair, 2))
        self.assertIsNotNone(place(pair, 3))


    def test_cover_value_for_disjoint_forest_and_repeated_blocks(self):
        from incidence import loss_fraction
        chain = [((i,), (i+1,)) for i in range(4)]
        self.assertEqual(loss_fraction([chain[0], chain[3]], 2), 1)
        self.assertAlmostEqual(loss_fraction(chain, 4), .75)
        self.assertAlmostEqual(loss_fraction(chain, 5), 1.)
        self.assertAlmostEqual(loss_fraction(chain[:3], 3), 2/3)
        self.assertAlmostEqual(loss_fraction([((a,), (b,)) for a, b in permutations(range(3), 2)], 2), 1/3)
        self.assertAlmostEqual(loss_fraction([((a,), (b,)) for a, b in permutations(range(3), 2)], 3), .5)


    def test_acyclic_incidence_allows_a_single_modular_shift(self):
        from incidence import forest_potential
        core = [((0, 1), (2, 3)), ((2, 4), (5,)), ((5,), (6, 7))]
        height = forest_potential(core)
        for U, V in core:
            self.assertTrue(all(height[u] - height[v] == 1 for u, v in product(U, V)))
        with self.assertRaises(ValueError):
            forest_potential(core + [((0,), (7,))])
