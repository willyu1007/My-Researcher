from fractions import Fraction as F
from unittest import TestCase

import row_path_audit as a


class RowAudit(TestCase):
    def test_bounds(self):
        for m in (3,4,5,7,15):
            only={m:1}
            base=a.last(only)
            first=a.price(only,F(3,4))
            second=a.price(only,F(9,10))
            self.assertLessEqual(base["bits"],first["bits"])
            self.assertLess(first["bits"],second["bits"])
            self.assertLess(second["bits"],a.limit(only)["bits"])
            self.assertLess(first["hi"]-first["lo"],F(1,10**12))
            self.assertLess(first["relaxed"],first["bits"])
            with self.assertRaises(ValueError):
                a.price(only,F(1,2))
        self.assertEqual(a.last({3:1})["bits"],0)
        self.assertAlmostEqual(a.last({4:1})["bits"],.5)
        self.assertGreater(a.first_break()["delta_bits"],0)

    def test_common_price(self):
        sizes={3:1,4:1,8:2}
        common=a.price(sizes,F(3,4))
        self.assertLess(common["bits"],sum(a.price({m:1},F(3,4))["bits"]*n/4 for m,n in sizes.items()))
        self.assertEqual(a.limit({4:1})["bits"],2.)
        self.assertEqual(a.last({3:5,5:1})["threshold"],F(31,60))

    def test_two_caps_fail_only_by_mixing(self):
        c=a.failures()
        self.assertEqual(len(c["tight"]),5)
        self.assertTrue([j for j in c["tight"] if 3 not in j])
        self.assertEqual(c["dual"][3],F(1,7))
