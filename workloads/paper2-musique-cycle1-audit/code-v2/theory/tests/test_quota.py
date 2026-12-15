from itertools import combinations, product
import unittest
import numpy as np


def direct(scores, r, accept):
    gaps = [(sum(scores[i] for i in group), bool(accept(group)))
            for group in combinations(range(len(scores)), r)]
    return max(x for x, ok in gaps if ok) - max(x for x, ok in gaps if not ok)


class AllSubsets(unittest.TestCase):
    def test_quota_worst_gap_for_graded_and_tied_inputs(self):
        from quota import robust_gap
        for m, r, d in [(3,3,2), (2,2,1), (3,3,3), (2,4,2)]:
            def good(chosen):
                return sum(i < m for i in chosen) >= d
            u = np.array([1., -.2, .7, 1., .7, -.2])
            target = min(direct(u+e, r, good) for e in product([-.4, .4], repeat=6))
            self.assertAlmostEqual(robust_gap(u, m, r, d, .4), target)
            self.assertAlmostEqual(robust_gap(u*0, m, r, d, 0), 0)


    def test_full_list_geometry_extreme_and_interior_quotas(self):
        from quota import quota_path, robust_gap
        for r, d, rho in [(1,1,0.), (5,2,.8), (4,4,.9999), (3,1,.5)]:
            x = quota_path(7, r, d, rho, eta=1.5)
            self.assertEqual(len(x["items"]), 14+r)
            self.assertLessEqual(x["lower"], x["radius"] + 1e-8)
            np.testing.assert_allclose(x["vectors"] @ x["heads"].T, x["items"], atol=1e-8)
            for sites, sign, required in [(x["z"], 1, .75), (x["y"], -1, .25)]:
                for t in sites:
                    u = x["items"] @ [t, 1.]
                    self.assertGreaterEqual(sign*robust_gap(u, x["m"], r, d, 1.5), required-1e-8)


    def test_minimum_corpus_thirteen_returns_in_twenty_items(self):
        from quota import few_items, robust_gap
        x = few_items(13, 4, eta=4.)
        self.assertEqual((x["m"], len(x["items"])), (4, 20))
        for sites, sign, required in [(x["z"], 1, .75), (x["y"], -1, .25)]:
            for t in sites:
                u = x["items"] @ [t, 1.]
                self.assertGreaterEqual(sign*robust_gap(u, 4, 4, 1, 4.), required-1e-8)


    def test_all_group_loss_detects_deletion_cost_missed_by_single_groups(self):
        from quota import cover_loss
        # Group A=0, B=0. Both inserted separately cost one.
        scores = np.array([0., 0., 100., 1.])
        result = cover_loss(scores, [[0], [1]], 2)
        self.assertEqual(result["loss"], 101)
        self.assertEqual(result["quotas"][(0,)], 1)
        self.assertEqual(result["quotas"][(1,)], 1)
        self.assertEqual(result["quotas"][(0, 1)], 101)
        self.assertEqual(sum(result["bins"].values()), 101)
        # Quota contraction can itself be loose.
        second = cover_loss(np.array([0., 1., 1., 2.]), [[0], [1, 2]], 2)
        self.assertEqual(second["loss"], 2)
        self.assertEqual(max(second["quotas"].values()), 1)
        with self.assertRaises(ValueError):
            cover_loss(scores, [[0], [0, 1]], 2)


    def test_source_cone_checks_every_opposing_subset(self):
        from quota import quota_path
        from verify_quota import cone
        path = quota_path(3, 3, 2, .5, .8)
        opt, resid = cone(path, 3, 2, .5, .8)
        self.assertLess(resid, 1e-6)
        self.assertLessEqual(path["lower"]-opt, 1e-6)
        self.assertLessEqual(opt-path["radius"], 1e-6)


    def test_item_minimum_and_norm_constant_at_the_same_time(self):
        from quota import nested, robust_gap
        for n, r, rho in [(1, 6, .2), (2, 1, 0), (4, 5, .999), (13, 4, .9), (14, 4, .1)]:
            x = nested(n, r, rho, eta=.9)
            self.assertEqual((x["m"], len(x["items"])-x["m"]), ((n+r)//r, n+r-1))
            np.testing.assert_allclose(x["vectors"] @ x["heads"].T, x["items"], atol=1e-8)
            self.assertLessEqual(x["lower"], x["radius"]+1e-7)
            for sites, sign, required in [(x["z"], 1, .75), (x["y"], -1, .25)]:
                for t in sites:
                    u = x["items"] @ [t, 1.]
                    self.assertGreaterEqual(sign*robust_gap(u, x["m"], r, 1, .9), required-1e-8)
        x = nested(4096, 5, .75, eta=.7)
        self.assertLess(abs(x["radius"] / (4096**2*x["limit"]) - 1), .01)
