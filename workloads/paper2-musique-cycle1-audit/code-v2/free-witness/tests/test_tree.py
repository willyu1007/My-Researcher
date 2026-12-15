import unittest
from fractions import Fraction as F


class Rearrangement(unittest.TestCase):
    def test_signed_edge_avoids_negative_branch(self):
        from verify_tree import split_weight
        # Total 5. Both root branches are outside [5/3,10/3].
        self.assertIn(split_weight([-1]+[0]*7+[1, 1, 1, 0]*2),
                      {(8, 12), (12, 16), (8, 10), (12, 14)})
        with self.assertRaises(ValueError):
            split_weight([-1, 1, 1, 1])

    def test_old_boundaries_reunite_without_losing_a_packet(self):
        from verify_tree import shifted
        result = shifted((17, 19), 2)
        self.assertEqual(result["new_shares"], [4, 8])
        self.assertEqual(result["reunions"], [0, 4])
        self.assertEqual(result["intact_packets"], 36)
        self.assertLessEqual(F(result["max_displacement"]), F(1, 4))
        with self.assertRaises(ValueError):
            shifted((3, 4), 2)

    def test_conditional_group_mean_and_quadratic_form(self):
        from verify_tree import slice_law
        cases = slice_law(5, 2)
        # All first two signs positive forces one of the remaining three positive.
        joint = cases[2]
        self.assertEqual(joint["count"], 3)
        self.assertEqual(joint["tilt"], F(8, 3))
        self.assertEqual(joint["operator_norm"], F(4, 3))
        self.assertEqual(sum(c["count"] for c in cases.values()), 10)
