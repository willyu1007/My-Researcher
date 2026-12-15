from fractions import Fraction as F
from unittest import TestCase
import intent as i


class Intent(TestCase):
    def test_singular(self):
        for a,b in [(F(1,2),F(1)),(F(1),F(1,2)),(F(1,2),F(1,2))]:
            self.assertFalse(i.target(a,b))
        for a,b in [(F(4,5),F(1)),(F(1),F(2,3)),(F(5,6),F(5,6))]:
            self.assertTrue(i.target(a,b))
        self.assertFalse(i.target(F(4,5),F(17,20)))

    def test_margins(self):
        goal=tuple(F(x,8) for x in (4,2,1,1))
        for pair in [(F(4,5),F(1)),(F(1),F(2,3)),(F(3,5),F(3,4)),(F(1,2),F(1))]:
            read=i.certify(*pair,goal)
            self.assertEqual(read["feasible"],i.target(*pair))

    def test_information(self):
        self.assertAlmostEqual(i.late(F(1),F(1),F(1))["report"],1.)
        self.assertAlmostEqual(i.late(F(3,4),F(3,4),F(7,8))["report"],1.)
        self.assertEqual(i.late(F(1,2),F(1,2),F(3,4))["report"],0.)
        self.assertIsNone(i.late(F(3,4),F(3,4),F(9,10)))
