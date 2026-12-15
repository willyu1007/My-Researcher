from unittest import TestCase
from fractions import Fraction as F
from menus import intact, primal, dual, pair_witness, exact
import slates


class TestMenus(TestCase):
    def test_cover(self):
        g=intact(4)
        self.assertEqual(primal(g,(0,1,2),2,[1,F(1,2),0,0]),F(3,2))
        self.assertEqual(dual(g,(0,1,2),2,[F(1,2),F(1,2),0,0]),F(3,2))
        with self.assertRaises(ValueError):
            primal(g,(0,1,2),2,[1,0,0,0])
        with self.assertRaises(ValueError):
            dual(g,(0,1,2),2,[F(2,3),F(1,2),0,0])
    def test_multiple(self):
        for m in (4,6,10,22):
            for x in (F(1),F(4,3),F(2),F(9,4),F(17,1)):
                for i in range(m):
                    for j in range(m):
                        if i!=j:
                            self.assertLessEqual(pair_witness(m,i,j,x),F(3,2))
    def test_limits(self):
        H=slates.cliques(3,2)
        self.assertEqual(exact(H,(0,2),1),2)
        self.assertEqual(exact(H,(0,1),3),1)
        self.assertEqual(exact(intact(4),(0,1,2),2),F(3,2))
        self.assertEqual(exact(intact(6),(0,1,2,3,4),1),F(1))
