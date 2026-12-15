from fractions import Fraction as F
import unittest
from reference_range import paired_range


class CommonReference(unittest.TestCase):
    def test_cluster_constraints_shared_by_arms_and_sides(self):
        # Each state fixes both sides AND both columns, None excludes that context.
        groups = [(F(103,24), [[(1,0), (0,1)], [(1,1), (0,0)]]),
                  (F(79,16), [[(0,1), None], [None,None]])]
        env = paired_range(groups)
        self.assertEqual(env, {"min": -F(237,649), "max": 0,
                               "empty_possible": False})
        self.assertEqual(paired_range([(1, [[None]])]),
                         {"min": None, "max": None, "empty_possible": True})
        self.assertEqual(paired_range([(1, [[None], [(1,1)]])]),
                         {"min": F(0), "max": F(0), "empty_possible": True})
        self.assertEqual(paired_range([(1, [[(1,1)], [(0,0)]])])["max"], 0)


    def test_same_frozen_unit_count_in_every_reference_state(self):
        for cases in ([(0, [[(1,0)]])], [(1, [])], [(1, [[(1,0)], [(1,0),None]])],
                      [(1, [[(2,1)]])], [(1, [[(-1,0)]])], [(1, [[]])]):
            with self.assertRaises(ValueError):
                paired_range(cases)
