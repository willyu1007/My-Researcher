"""Fixed-list algebra only. Hand-worked scores, exact endpoint and tie checks."""
from fractions import Fraction as F
from unittest import TestCase


class CommonWeight(TestCase):
    def test_site_includes_bad_tie_and_enforces_shared_reference(self):
        from common_weight import Query, common_curve
        # On [1,3], candidate 1 scores 2-t against 0. The ablation picks
        # candidate 0. The two reference states shift both readings together.
        q = Query(lines=((0, 0), (-1, 2)), sets=({1}, {2}),
                  references=((0, F(1, 2)), (F(1, 2), 1)), eta=F(1, 4))
        # The earlier ablation candidate can first tie at 2 - 2*eta.
        self.assertEqual(common_curve([q], 1, 3), [
            (1, 1, F(1, 2)), (1, F(3, 2), F(1, 2)),
            (F(3, 2), F(3, 2), 0), (F(3, 2), F(5, 2), 0),
            (F(5, 2), F(5, 2), 0), (F(5, 2), 3, 0), (3, 3, 0)])
        # Reverse the list. With first-winner tie resolution only, the
        # better candidate now wins the left boundary of the tie region.
        reverse = Query(lines=q.lines[::-1], sets=q.sets[::-1],
                        references=tuple(row[::-1] for row in q.references), eta=q.eta)
        self.assertEqual(common_curve([reverse], 1, 3, ties="first")[2][-1], F(1, 2))
        self.assertEqual(common_curve([reverse], 1, 3)[2][-1], 0)


    def test_no_gain_with_one_shared_weight_even_with_unique_ablation(self):
        from common_weight import Query, common_curve
        # Three separated peaks. The last action wins the ablation and
        # gives half credit. The target action is strictly better at its peak.
        qs = [Query(((0, 0), (-1, c-1), (1, -c-1), (2, -30)),
                    ({1}, {2}, {3}, {4}), ((1, 0, 0, F(1, 2)),), F(1, 4))
              for c in [2, 5, 8]]
        for i, q in enumerate(qs):
            self.assertEqual(common_curve([q], 2+3*i, 2+3*i)[0][-1], F(1, 2))
        self.assertEqual(max(g for _, _, g in common_curve(qs, 1, 40)), 0)


class Packing(TestCase):
    def test_two_distinct_endpoints_and_exact_touches(self):
        from common_weight import worst_centres
        # Big radii cannot both be discounted on the same item.
        widths = [(5, 5), (1, 1), (1, 1)]
        self.assertEqual(worst_centres(widths, 7)[0], 2)
        self.assertEqual(worst_centres(widths, 8)[0], 1)
        self.assertEqual(worst_centres([(5, 1), (1, 1), (1, 5)], 4)[0], 1)
        self.assertEqual(worst_centres([(1, 1)]*7, 4)[0], 3)
        self.assertEqual(worst_centres([(33, 2)], 1)[0], 1)


    def test_independent_small_enumeration(self):
        from verify_common import check_curve, check_packings
        self.assertEqual(check_curve(3)["instances"], 3)
        self.assertEqual(check_packings(2, 3)["instances"], 56)

