"""Falsification examples for the cost and normalization claims."""
import math
import unittest

import numpy as np
from robust_path import hvalue
from independent_lp import min_width


class FreeSites(unittest.TestCase):
    def test_unequal_end_lengths_improve_the_regular_construction(self):
        from frontier import sharp_small_error
        # n=3, B=7/8, K=9/4. Exact product 25, uniform cost 25.5.
        x = sharp_small_error(3, 7/8, 2, .75, .25, 5)
        np.testing.assert_allclose(x["bad_points"], [2, 3.5, 5])
        np.testing.assert_allclose(x["good_points"], [1, 2.75, 4.25, 6])
        np.testing.assert_allclose(hvalue(x, x["good_points"]), .75)
        np.testing.assert_allclose(hvalue(x, x["bad_points"]), -.25)
        self.assertAlmostEqual(np.ptp(x["good"][:, 0]), 5)
        self.assertAlmostEqual(min_width(x["good_points"], x["bad_points"], [0, 1, 0],
                                         7/8, .75, .25), 5)
        with self.assertRaises(ValueError):
            sharp_small_error(4, 1.4, 7)


    def test_all_two_gap_regimes(self):
        from frontier import sharp_two
        for e, want in [(0, 16), (1.5, 9), (1.75, 49/6), (2, 8), (4, 8)]:
            x = sharp_two(e, length=3)
            self.assertAlmostEqual(np.ptp(x["good"][:, 0])*3, want)
            np.testing.assert_allclose(hvalue(x, x["good_points"]), 1)
            np.testing.assert_allclose(hvalue(x, x["bad_points"]), 0, atol=1e-10)
            self.assertAlmostEqual(min_width(x["good_points"], x["bad_points"], [0, 1], e)*3, want)



class EncoderGeometry(unittest.TestCase):
    def test_optimal_direction_and_degeneracy(self):
        from frontier import optimal_axis
        # Integrate over a separate quadrature grid as a check on the closed form.
        x = np.linspace(.25, 4.5, 100001)
        for corr in [0, .5, .99, .999999]:
            p = optimal_axis(x[0], x[-1], corr)
            m = np.trapezoid(x/(1+p*x)**2, x) / np.trapezoid(1/(1+p*x)**2, x)
            self.assertAlmostEqual(p, (m+corr)/(1+corr*m), places=8)
        with self.assertRaises(ValueError):
            optimal_axis(1, 2, 1)

    def test_correlated_query_heads_actual_realization(self):
        from frontier import encoded, coefficient
        for rho in (0, .5, .98):
            x = encoded(8, 2, 5, rho, .75, .25, 2, 1, 3)
            self.assertLessEqual(x["lower"], x["radius"] + 1e-8)
            self.assertGreater(x["radius"], 0)
            v, u = x["embeddings"], x["heads"]
            np.testing.assert_allclose(v @ u.T, np.vstack([x["good"], x["bad"]]), atol=1e-10)
            np.testing.assert_allclose(u @ u.T, [[1, rho], [rho, 1]], atol=1e-10)
            self.assertAlmostEqual(np.linalg.norm(v, axis=1).max(), x["radius"])
            self.assertAlmostEqual(x["limit"], coefficient(2, 5, rho, 1, 3))
            self.assertGreaterEqual(np.min(hvalue(x, x["good_points"])), .75-1e-9)
            np.testing.assert_allclose(hvalue(x, x["bad_points"]), -.25, atol=1e-9)



class IndependentRadius(unittest.TestCase):
    def test_direct_conic_relaxation(self):
        from frontier import encoded
        from check_frontier import norm_relaxation
        x = encoded(4, .4, 3, .5)
        v, residual = norm_relaxation(x, .5, 1, 0)
        self.assertLess(residual, 1e-6)
        self.assertGreaterEqual(v, x["lower"] - 1e-5)
        self.assertLessEqual(v, x["radius"] + 1e-5)
