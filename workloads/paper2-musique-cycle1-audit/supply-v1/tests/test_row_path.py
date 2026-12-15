from fractions import Fraction as F
from unittest import TestCase

from row_path import (cover,window,admissible,exhaust,proof,early,tilt,tight_price,certify_price,
                      gain,check_dual,verify_uniform,tilted_rate)


class TestPath(TestCase):
    def test_window_mixtures(self):
        self.assertEqual(window(7,3),[F(1,3),F(1,6),0,F(1,6),F(1,3)])
        for m in range(2,13):
            for t in range(1,m+1):
                audit=proof(m,t)
                self.assertEqual(audit["ok"],admissible(m,t))
                self.assertEqual(audit["max"],exhaust(m,t))
                self.assertEqual(len(cover(m,t)),m)
        self.assertTrue(admissible(6,5))
        self.assertFalse(admissible(7,5))
        self.assertEqual(exhaust(7,5),F(8,7))

    def test_early_credits(self):
        self.assertEqual([early(m) for m in range(3,9)],[F(1,2),F(9,16),F(3,5),F(1,2),F(15,28),F(9,16)])
        for m in range(3,22):
            self.assertEqual(verify_uniform(m),early(m))

    def test_exact_price(self):
        for m in range(3,10):
            for x in [F(1),F(4,3),F(13,8),F(2),F(5,2)]:
                self.assertTrue(check_dual(m,x,tilt(m,x)))
        for m in range(5,20):
            for x in [F(7,4),F(2),F(13)] + ([F(13,8)] if m>5 else []):
                plan=tight_price(m,x)
                self.assertEqual(certify_price(m,x,plan),gain(m,x))
                self.assertAlmostEqual(tilted_rate(m,x),plan["cost"],places=10)
                a=plan["items"][0]
                a["mass"]+=F(1,200)
                with self.assertRaises(ValueError):
                    certify_price(m,x,plan)

    def test_small_paths_and_rates(self):
        for m in (3,4):
            for x in (F(13,8), F(5,3), F(2), F(19,3), F(31)):
                case=tight_price(m,x)
                self.assertEqual(certify_price(m,x,case),gain(m,x))
                self.assertAlmostEqual(case["cost"],tilted_rate(m,x),places=10)
                self.assertTrue(check_dual(m,x,case["tilt"]))
        with self.assertRaises(ValueError):
            tight_price(5,F(13,8))
        with self.assertRaises(ValueError):
            tight_price(4,F(3,2))
