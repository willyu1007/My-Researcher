from unittest import TestCase
import channel_grid as r
from random import Random
import place_noise as n

class Grid(TestCase):
    def test_powers(self):
        for q in (1,2,3,29,37,53):
            for p in (0,1,q,2*q+1,68):
                a,b=r.power(p,q)
                self.assertLessEqual(a**q,r.SCALE**q << p)
                self.assertGreaterEqual(b**q,r.SCALE**q << p)
                self.assertLess((b-a)*2**75,a)
        self.assertEqual(r.power(1,1),(r.SCALE*2,)*2)

    def test_three(self):
        row=r.search([68,12,17,3],range(69,70))
        self.assertEqual(row["max_changes"],3)
        w=row["witness"]
        self.assertEqual(w["codes"],["BC","AC","AR","AC"])
        self.assertEqual(r.certify([68,12,17,3],w["j"],w["k"]),w["codes"])

    def test_roles(self):
        self.assertEqual(r.search([1,0,0,0],[10])["max_changes"],0)
        self.assertEqual(r.search([1,1,1,1],[10])["max_changes"],0)
        g=Random(344)
        for _ in range(20):
            d=[g.randrange(100) for k in range(4)]
            f=[z/sum(d) for z in d]
            k=g.randrange(500,8154)
            a=n.best(f,2**(k/512),2**(51/16))["action"]
            self.assertEqual(r.certify(d,51,[k]),[a])
        with self.assertRaises(ValueError): r.certify([1,1,1,1],8,[0])
