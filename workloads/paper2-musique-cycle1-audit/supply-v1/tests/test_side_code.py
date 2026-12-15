from unittest import TestCase
from side_code import histogram,partition,pack,interval
from chord import design
from itertools import product


class CountMessage(TestCase):
    def test_hull(self):
        a=histogram(192,173,175)
        self.assertEqual(len(a),18)
        self.assertEqual(a[0],(156,17,19,0))
        self.assertEqual(a[5],(161,12,14,5))
        self.assertEqual(a[-1],(173,0,2,17))
        self.assertEqual(histogram(64,60,61)[-1],(60,0,1,3))
        self.assertEqual(histogram(3,1,1),[(0,1,1,1),(1,0,0,2)])
        with self.assertRaises(ValueError): histogram(8,9,6)

    def test_endpoints(self):
        a=histogram(10,8,7)
        for x,y in product((1,2,64),(1,16)):
            z=interval(a[0],a[-1],x,y)
            self.assertAlmostEqual(z['value'],design(.6,.4,x,y)['loss'])
            self.assertAlmostEqual(interval(a[2],a[2],x,y)['value'],0)

    def test_optimum(self):
        loss=[[max(0,j-i)**2 for j in range(8)] for i in range(8)]
        self.assertEqual(partition(loss,2)[0],9)
        self.assertEqual(partition(loss,3)[0],4)
        self.assertEqual(partition(loss,9)[0],0)
        self.assertEqual(pack(loss,4),[(0,2),(3,5),(6,7)])
