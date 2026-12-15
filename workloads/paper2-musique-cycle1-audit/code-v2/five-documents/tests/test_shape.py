import unittest
from fractions import Fraction as F
from fixed import root_box
from achieve import correlation_response


class Shape(unittest.TestCase):
    def test_active_orders_have_different_responses(self):
        x,h,_ = root_box()
        result = correlation_response(x,h)
        a,b = result["refit"]
        c,d = result["rescale"]
        self.assertTrue(F(580,1000) < a <= b < F(581,1000))
        self.assertTrue(F(602,1000) < c <= d < F(603,1000))
        self.assertLess(b,c)
        self.assertEqual(len(result["per_order"]),6)
