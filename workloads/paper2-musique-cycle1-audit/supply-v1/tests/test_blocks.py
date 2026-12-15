from fractions import Fraction as F
from unittest import TestCase
from blocks import prices,demand,envelope,divide,perfect,shapegap,perfect_pair,check_prices

class TestBlocks(TestCase):
    def test_price(self):
        self.assertEqual(prices((F(5),F(4),F(1)),(F(2),F(1)),F(1))[0],(F(9,5),F(9,5),F(1)))
        self.assertEqual(prices((F(5),F(4),F(1)),(F(2),F(1)),F(0))[0],(5,4,1))
        with self.assertRaises(ValueError):
            prices((F(4),F(5),F(1)),(F(1),F(2)),F(1))
    def test_threshold(self):
        p=(F(53,100),F(22,100),F(13,100),F(12,100))
        self.assertEqual(perfect(p,3),(F(53,100),F(47,200),F(47,200)))
        self.assertEqual(perfect(p,1),(1,))
        self.assertEqual(perfect(p,4),p)
        self.assertEqual(perfect_pair(p,3,2),shapegap(p,(F(1),F(1),F(0))))
    def test_aggregate(self):
        b=((F(5),F(4),F(1)),(F(6),F(2),F(1)))
        a=(F(2),F(1),F(1))
        self.assertAlmostEqual(demand(b[0],a,5.9),1.)
        self.assertEqual(demand(b[0],a,15),0.)
        for t in (1.,10.,1e4):
            k,r=divide(b,a,t)
            self.assertAlmostEqual(sum(r),t,places=7)
            self.assertGreater(k,0)
            for p,x in zip(b,r):
                self.assertAlmostEqual(demand(p,a,k),x,places=7)
        check_prices((F(9),F(8),F(5),F(1)),a,F(12))
        self.assertLessEqual(abs(envelope(((F(1),)*3,)*2,a)),1e-11)
