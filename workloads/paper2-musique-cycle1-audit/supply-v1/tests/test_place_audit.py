from unittest import TestCase
from fractions import Fraction as F
import place_audit as a
import place_noise as n


class Audit(TestCase):
    def test_truth(self):
        self.assertEqual(len(list(a.actions())),90)
        for p in ((5,5,1,1),(3,3,3,3),(6,0,0,6),(12,0,0,0)):
            self.assertEqual(list(a.caps(p))[:2],list(n.maximum([F(k,12) for k in p])))
        self.assertEqual(a.caps((3,3,3,3))[2],4)
        self.assertEqual(a.caps((12,0,0,0))[2],1)

    def test_prices(self):
        self.assertEqual(a.signed("AR","AC",8),1)
        self.assertEqual(a.signed("AR","AC",128),-1)
        self.assertEqual(a.signed("AR","BC",2),-1)
        self.assertEqual(a.signed("BR","BR",4),0)
        p=n.independent(.8,.85)
        for x,y in ((2,4),(6,5),(2,1),(1,1),(128,2)):
            opt=n.best(p,x,y)
            score=n.performance(opt,p)
            for k,v in a.verify(opt,p).items():
                self.assertAlmostEqual(v,score[k])
