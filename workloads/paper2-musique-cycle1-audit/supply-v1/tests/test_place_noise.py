from unittest import TestCase
import place_noise as n
import star
from math import log2


class TestNoise(TestCase):
    def test_perfect(self):
        for x in (1,1.01,1.9,2,3,13):
            for y in (1,1.3,4,17):
                c=n.best([1,0,0,0],x,y)
                self.assertAlmostEqual(c["price"],log2(star.price(2,x,y)/4))
                a=n.performance(c,[1,0,0,0])
                self.assertAlmostEqual(a["net"],c["price"])
                self.assertAlmostEqual(a["observed"],a["intent"])

    def test_dependence(self):
        p=[.5,0,0,.5]
        q=n.product(p)
        self.assertEqual(tuple(q),(.25,)*4)
        self.assertEqual(n.maximum(p),(.5,1))
        self.assertEqual(n.maximum(q),(.5,.75))
        self.assertEqual(n.best(p,3,4)["action"],"BD")
        self.assertAlmostEqual(n.performance(n.best(q,3,4),q)["observed"],0)
        with self.assertRaises(ValueError):
            n.best([.6,.5,0,-.1],1,3)
