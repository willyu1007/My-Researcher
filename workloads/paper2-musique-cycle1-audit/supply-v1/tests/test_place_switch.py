from fractions import Fraction as F
from unittest import TestCase

import place_audit as a
import place_switch as s


class Claim(TestCase):
    def test_reduction(self):
        for x in (F(3,2),F(7,3),4,16):
            for t in a.n.ACTIONS:
                self.assertEqual(s.z(t,x,2),a.exact(t,x))

    def test_sequence(self):
        self.assertEqual([s.leader(t) for t in (F(3,2),F(7,3),4,16)],["BC","AC","AR","AC"])
