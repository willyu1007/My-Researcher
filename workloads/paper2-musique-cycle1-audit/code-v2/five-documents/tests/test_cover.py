import json
import unittest
from fractions import Fraction as F

from cuts import ACTIVE, CUTOFF, read_proofs, checked_row
from coverage5 import cover, relabelings


class Exhaustion(unittest.TestCase):
    def test_diameter_does_not_exclude_and_label_types_cannot_mix(self):
        with self.assertRaises(ValueError):
            checked_row([["01234",[1,1,1,1]]])
        with self.assertRaises(ValueError):
            checked_row([["01234",[1,1,1,1]],["21034",[1,1,1,1]]])
        with self.assertRaises(ValueError):
            checked_row([[".",[1,0,2,3,None]]])

    def test_catalog_positive_and_all_ten_choices_covered(self):
        proofs = read_proofs()
        self.assertGreater(min(v for _,v in proofs),F(5934,25))
        self.assertEqual(len(relabelings(ACTIVE)),120)
        report = cover([s for s,_ in proofs])
        self.assertEqual(report["normalized"],12**9)
        self.assertGreater(report["forced"],0)
        self.assertEqual(report["forced"]+report["excluded"],report["normalized"])
        with self.assertRaises(ValueError):
            cover([])
