from fractions import Fraction as F
import unittest

from cuts import ACTIVE, INACTIVE, CUTOFF, color
from fixed import root_box
from achieve import determinant, verify_geometry, concrete


class Geometry(unittest.TestCase):
    def test_sign_with_error_and_known_three_vertex_case(self):
        self.assertEqual(determinant([[1,3],[4,2]]),-10)
        self.assertEqual(determinant([[1,1,1],[1,1,1],[0,3,4]]),0)
        self.assertEqual(determinant([[2,-1],[-1,2]]),3)

    def test_exact_all_orders_at_the_solution(self):
        x,h,_ = root_box()
        report = verify_geometry(x,h)
        self.assertEqual(report["excluded_count"],109)
        self.assertEqual(report["active"],list(ACTIVE))
        self.assertEqual(report["slack"],list(INACTIVE))
        self.assertEqual(report["choice_counts"],[2]+[1]*9)
        self.assertGreater(report["exclusion_slack"],0)
        self.assertEqual(set(color(s) for s in ACTIVE+INACTIVE),
                         {("0","1"),("0","2"),("0","3"),("0","4"),("1","2"),("1","3"),
                          ("1","4"),("2","3"),("2","4"),("3","4")})
        self.assertEqual(len({i for i in x[1:11]}),10)
        self.assertGreater(x[0]-h,F(160))
        self.assertLess(x[0]+h,CUTOFF)

    def test_direct_rational_construction(self):
        result = concrete()
        self.assertEqual(result["upper"],F(237358342361,10**9))
        self.assertEqual(result["all_comparisons"],200)
        self.assertEqual(result["min_contrast"],1)
        self.assertTrue(result["min_principal_minor"]>0)
