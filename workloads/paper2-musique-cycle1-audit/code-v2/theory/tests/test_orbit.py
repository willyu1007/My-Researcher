import unittest
from itertools import permutations
import numpy as np


class Orbit(unittest.TestCase):
    def test_windows_alternate_for_fixed_disjoint_groups(self):
        from orbit import roles, complete
        for r in range(1, 7):
            for n in range(1, 8):
                g = roles(n, r)
                self.assertEqual(len(g), 2*n+r)
                for i in range(2*n+1):
                    self.assertEqual(complete(g, range(i, i+r), r), i % 2 == 0)


    def test_shared_documents_recover_every_permuted_two_head_score(self):
        from orbit import build, realize
        for n, r, rho in [(1, 2, .7), (1, 1, .9), (1, 3, .5)]:
            trial = build(n, r, rho, margin=.5, eta=.25)
            self.assertGreaterEqual(trial["upper"]+1e-10, trial["lower"])
            N = 2*n+r
            docs = trial["documents"]
            self.assertLessEqual(docs.shape[1], N+1)
            np.testing.assert_allclose(np.linalg.norm(docs, axis=1), trial["upper"])
            for pi in permutations(range(N)):
                heads = realize(trial, pi)
                np.testing.assert_allclose(heads.T @ heads, [[1., rho],[rho,1.]], atol=1e-9)
                points = docs[list(pi)] @ heads
                np.testing.assert_allclose(points, trial["scores"], atol=1e-9)
                for i, t in enumerate(trial["sites"]):
                    values = points @ [t, 1]
                    gap = min(values[i:i+r])-max(np.delete(values, range(i, i+r)))
                    self.assertAlmostEqual(gap, 1.)
            if r == 1:
                self.assertAlmostEqual(trial["lower"], trial["upper"])


    def test_small_sdp_without_symmetry_reduction(self):
        from orbit import frontier
        from verify_orbit import solve
        for n, r in [(1,2), (1,1)]:
            x = frontier(n, r, .25)
            raw, res = solve(x, full=True, solver="SCS")
            reduced, other = solve(x, full=False)
            self.assertLess(max(res, other, abs(raw-reduced)), 1e-5)
            self.assertLessEqual(x["lower"]-raw, 1e-5)
            self.assertLessEqual(raw-x["upper"], 1e-5)


    def test_integer_flow_certifies_every_proper_ideal(self):
        from verify_orbit import exact_dual
        for r in range(1, 7):
            for n in (r, r+1, r*3):
                self.assertTrue(exact_dual(n, r)["certified"])
        self.assertFalse(exact_dual(1, 2)["certified"])

    def test_static_control_all_competitors_fresh_heads(self):
        from verify_static import solve_static
        from orbit import frontier
        for n, r, rho, A, C in [(1, 1, 0., 1., 3.), (2, 2, .5, .2, .9)]:
            p = frontier(n, r, rho, margin=.8, eta=.1, A=A, C=C)
            actual, violation = solve_static(p)
            N = 2*n+r
            expected = (r*(N-r)*(N-1)/(1+A*A+2*rho*A))**.5/N
            self.assertLess(violation, 1e-6)
            self.assertAlmostEqual(actual, expected, places=6)
            self.assertLess(actual, p["upper"])
