import unittest
from math import sqrt
from fractions import Fraction as F
from margin import even, odd, three, universal, universal_cost, check, height, witness, verify_formula, max_gap, base
import numpy as np


class TestGeometry(unittest.TestCase):
    def test_three(self):
        for a,b in ((1,1),(.01,1),(1,.01),(1,2),(2,1)):
            R2,x,q,w,tag=three(a,b)
            expected=4*(a*a+a*b+b*b)/9
            self.assertLessEqual(R2,expected+1e-12)
            self.assertEqual(R2<expected-1e-8,min(a,b)/max(a,b)>(sqrt(3)-1)/2)
            self.assertLess(check(x,q,w,R2,a,b),1e-9)
            for j in range(1,70):
                self.assertLessEqual(R2,height(j/5,a,b)+1e-12)

    def test_many(self):
        for m in range(3,14):
            R2,x,q,w=odd(m,1,1) if m%2 else even(m,1,1)
            self.assertLess(check(x,q,w,R2,1,1),1e-9)
            self.assertEqual(round(R2,10),round(float(verify_formula(m,F(1),F(1))),10))
            self.assertTrue(R2>=base(m,1,1)**2-1e-12)
            self.assertTrue(R2<=float(universal_cost(m,[1,1]))+1e-9)

    def test_universal(self):
        for m in range(3,9):
            gaps=[2,1][:m-1]
            R2,x,q,w=universal(m,gaps)
            self.assertLess(check(x,q,w,R2,*gaps),1e-9)
            self.assertEqual(len(q),m*(m-1))
            self.assertEqual(universal_cost(m,[1]),F((m-1)**2,m*m))
            self.assertLess(max_gap(m,[1]*(m-1)),1e-9)
