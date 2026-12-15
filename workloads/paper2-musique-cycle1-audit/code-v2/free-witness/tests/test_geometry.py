from fractions import Fraction
import unittest


class Geometry(unittest.TestCase):
    def test_exact_five_documents(self):
        from geometry import five_certificate
        q = five_certificate()
        self.assertEqual(q["radius_squared"], 280)
        self.assertEqual(q["colorings"], 10)
        self.assertEqual(q["gap"], 1)
        self.assertEqual(q["determinants"], ["5609/75625", "4327/151250"])
        self.assertGreater(Fraction(q["simplex_lower_squared"]), 280)


    def test_tree_heads_reproduce_two_different_orders(self):
        import numpy as np
        from geometry import tree_rows, extend, realize
        tree = tree_rows(5)
        g = np.array([[-4, 10], [-2, 7], [0, 2], [2, -5], [4, -14.]])
        wanted = [g, g[[2, 0, 3, 4, 1]]]
        for x in wanted:
            np.testing.assert_allclose(tree @ extend(x), x, atol=1e-9)
        D, heads, scales = realize(tree, wanted, .75)
        self.assertLessEqual(D.shape[1], 5)
        for expected, U, s in zip(wanted, heads, scales):
            np.testing.assert_allclose(U.T @ U, [[1.,.75],[.75,1.]], atol=1e-9)
            np.testing.assert_allclose(D @ U, s*expected, atol=1e-8)
            self.assertGreaterEqual(s, 1-1e-10)


    def test_one_relation_for_each_eight_slots(self):
        from geometry import circuit_order
        from itertools import combinations
        import numpy as np
        for neg in combinations(range(9), 4):
            colors = [int(i not in neg) for i in range(9)]
            p, z = circuit_order(colors)
            self.assertEqual([colors[k] for k in p], [1, 0]*4+[1])
            np.testing.assert_allclose(np.array([1, -3, 3, -1]) @ z[:4], [0, 0], atol=1e-9)
            for i, k in enumerate(p):
                values = z @ [i+1, 1]
                self.assertGreaterEqual(values[k]-max(np.delete(values, k)), 1.-1e-9)


    def test_all_orders_on_a_small_tree(self):
        from verify_geometry import optimal_energy_orders
        from geometry import extend
        import numpy as np
        results = optimal_energy_orders(5)
        self.assertEqual(len(results), 10)
        for negative, (cost, ranks) in results.items():
            self.assertEqual(set(negative), {i for i, k in enumerate(ranks) if k%2})
            self.assertEqual(sorted(ranks), list(range(5)))
            y = np.array(ranks)[:, None]/5
            self.assertAlmostEqual(cost, (extend(y)[1:]**2).sum())


    def test_matched_original_supply_without_expanding_the_pool(self):
        from verify_geometry import constructions
        from collections import Counter
        from paths import roles
        plans = list(constructions(True))
        self.assertEqual(len(plans), 7)
        for n, r, _, _, req in plans:
            self.assertFalse(Counter(doc.color for doc in req) - Counter(roles(n, r)))

    def test_tighter_rational_pentagon(self):
        from geometry import five_certificate
        from fractions import Fraction as F
        out = five_certificate(tight=True)
        self.assertEqual(F(out['radius_squared']), F(1304, 5))
        self.assertEqual(out['colorings'], 10)
        self.assertEqual(out['gap'], 1)
        self.assertEqual([F(x) for x in out['determinants']],
                         [F(36732610,374383801), F(35174,374383801)])
