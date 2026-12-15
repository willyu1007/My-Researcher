import unittest
from fractions import Fraction as F


class Structural(unittest.TestCase):
    def test_isolated_negative_point_counts_as_a_return_but_has_zero_width(self):
        from structure import summarize
        from trace_bounds import trace
        # At t=2 the negative constant ties both positive lines.
        y = {(0,): (-1, 2), (1,): (1, -2), (2,): (0, 0)}
        all_three = {(0,): True, (1,): True, (2,): False}
        obs = summarize(trace(y, all_three, (1, 3), 0, 0))
        self.assertEqual(obs["all_good"]["fraction"], (1, 1))
        self.assertEqual(obs["some_bad"]["fraction"], (0, 0))
        self.assertEqual(obs["some_bad"]["return_bounds"], (True, True))
        self.assertEqual(obs["all_bad"]["return_bounds"], (False, False))
        missing = summarize(trace(y, {(0,): True, (1,): True}, (1, 3), 0, 0))
        self.assertEqual(missing["some_bad"]["return_bounds"], (False, True))

    def test_measurement_can_change_the_path_with_frozen_scores(self):
        from verify_structure import replay
        for r in (2, 4):
            row = replay(r)
            self.assertEqual(len(row["requested"]), 3)
            short = row["results"]["short"]
            long = row["results"]["long"]
            self.assertEqual(short["pins"], long["pins"])
            self.assertEqual(short["pins"]["all_good"]["fraction"], (F(1,8),)*2)
            self.assertEqual(short["pins"]["all_bad"]["return_bounds"], (True, True))
            self.assertEqual(short["excerpt"]["all_bad"]["return_bounds"], (False, False))
            self.assertEqual(long["excerpt"], long["pins"])
            self.assertEqual(short["pins"]["some_bad"]["fraction"], (F(3,8),)*2)
            self.assertEqual(short["excerpt"]["all_good"]["fraction"], (F(1,16),)*2)
