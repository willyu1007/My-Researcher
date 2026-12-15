from unittest import TestCase
from account import classes, contribution


class TestLedger(TestCase):
    def test_minority(self):
        self.assertEqual(classes({0:[7,4],1:[0,4],2:[1,1]})["irreducible"],5)
        self.assertEqual(classes({0:[7,4],1:[0,4],2:[1,1]})["mixed"],2)

    def test_signed_terms(self):
        model={"bias":5,"mean":[2,1],"scale":[1,2],"coefficients":[.3,.6],"columns":["a","b"]}
        x=contribution(model,{"a":5,"b":-3})
        self.assertAlmostEqual(x["a"],.9)
        self.assertAlmostEqual(x["b"],-1.2)
