import unittest
from screening import summarize


class Pairs(unittest.TestCase):
    def test_conditions_are_not_silently_dropped_and_twins_share_weight(self):
        # Q, N and U mean confirmed, ruled out, unresolved. These are fictitious.
        x = [[("Q", "Q"), ("N", "U")], [("N", "N"), ("U", "Q"), ("N", "N")]]
        table = summarize((4, 9), x)
        self.assertEqual(table["pair_sample_range"], [2, 3])
        self.assertEqual(table["context_sample_range"], [3, 5])
        self.assertEqual(table["pair_expansion_range"], [5, 7])
        self.assertEqual(table["context_expansion_range"], [7, 12])
        self.assertEqual(table["pair_frame_95"], [2, 11])
        with self.assertRaises(ValueError):
            summarize((4, 9), [x[0], [("Q", "missing-form")]])


    def test_paired_score_bootstrap_is_at_question_scale(self):
        from screening import paired
        cases = [[[(1,0), (.5,.5)], [None, None]], [[None,None], [(0,1),None]]]
        census = paired((2, 2), cases, replicates=130)
        self.assertEqual(census["difference"], 0)
        self.assertEqual(census["linearized_se"], 0)
        self.assertEqual(census["diagnostic_95"], [0., 0.])
        trial = paired((4, 6), cases, replicates=3000)
        self.assertAlmostEqual(trial["difference"], -1/7)
        self.assertAlmostEqual(trial["raw_empty_fraction"], .25, delta=.035)
        self.assertGreater(trial["linearized_se"], 0)
        empty = paired((4, 6), [[[None,None]]*2]*2)
        self.assertIsNone(empty["difference"])
        self.assertIsNone(empty["diagnostic_95"])
