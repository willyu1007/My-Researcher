import unittest


class ShortPaths(unittest.TestCase):
    def test_endpoints_determine_radius_and_spares_can_copy_items(self):
        from finite import single
        import numpy as np
        # At t=1..5 the signed endpoint difference is (8,24).
        d, heads = single(2, 1, 5, 0, .5, .25)
        self.assertEqual(d.shape, (5, 2))
        np.testing.assert_allclose(heads.T @ heads, np.eye(2), atol=1e-13)
        np.testing.assert_allclose(np.sum(d*d, axis=1).max(), 160.)
        d = np.vstack((d, d[[0, 1]]))
        colors = [0, 1, 0, 1, 0, 0, 1]
        for i in range(5):
            y = d @ heads @ [i+1, 1]
            self.assertGreaterEqual(y[i]-max(y[j] for j in range(7)
                                          if colors[j] != colors[i]), 1-1e-9)

    def test_three_items_all_colorings_across_boundary(self):
        from finite import three
        import numpy as np
        for h, rho, expect in [(2, 0, True), (16, 5/27, True), (24, 0, False)]:
            z = three(1, 1+2*h, rho, .5, .25)
            docs = z["documents"]
            self.assertEqual(docs.shape, (3, 3))
            self.assertEqual(z["simplex"], expect)
            if expect:
                self.assertAlmostEqual(z["radius_sq"], z["prescribed_sq"])
            else:
                self.assertLess(z["radius_sq"], z["prescribed_sq"]-1e-6)
            self.assertEqual({order[1] for order in z["queries"]}, set(range(3)))
            for order, q in z["queries"].items():
                np.testing.assert_allclose(q.T@q, [[1, rho], [rho, 1]], atol=1e-9)
                for i, j in enumerate(order):
                    vals = docs@q@[1+h*i, 1]
                    self.assertGreaterEqual(vals[j]-max(np.delete(vals, j)), 1-1e-8)

    def test_unrestricted_joint_gram_all_orientations(self):
        from verify_finite import branch_values
        # Two equal angles give the same numerical separation on short paths.
        vals = branch_values(1, 5, 0, 1)
        self.assertEqual(len(vals), 8)
        # Centered columns for sites 1,3,5 are (-1,0,1), (-8,-2,10)/3.
        from math import sqrt
        expected = (2+168/9+sqrt((2-168/9)**2+4*36))/3
        self.assertLess(max(abs(val-expected) for val in vals), 2e-5)
