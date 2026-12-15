import unittest
from fractions import Fraction as F

from cuts import bound, point_ray, order_ray, parse


class Cuts(unittest.TestCase):
    def test_one_order_endpoint_diameter(self):
        self.assertEqual(bound([order_ray("01234",[1,1,1,1])]),160)
        self.assertEqual(bound([order_ray("01234",[0,0,0,1])]),F(85,4))
        self.assertEqual(bound([order_ray("40132",[1,0,0,0])]),F(13,4))
        self.assertEqual(parse("40132"),(4,0,1,3,2))

    def test_positive_tail_required(self):
        for bad in ["00123","01235","1234","rubbish"]:
            with self.assertRaises(ValueError):
                order_ray(bad,[1,1,1,1])
        for bad in ([1,-1,1,2], [1,1,1,1.01], [1,1,True,1], [1,1,1]):
            with self.assertRaises(ValueError):
                order_ray("01234",bad)
        with self.assertRaises(ValueError):
            bound([point_ray([0,0,0,0,0])])

    def test_three_document_endpoint_triangle(self):
        # Squared separation 640 on a triangle of endpoints gives 640/3.
        self.assertEqual(bound([order_ray(o,[1]*4) for o in ("02341","10342","21340")]
                               +[point_ray([1,1,1,0,0])]), F(640,3))
