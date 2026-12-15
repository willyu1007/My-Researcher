from copy import deepcopy
from fractions import Fraction as F
from itertools import permutations
from unittest import TestCase

from information import exact, TARGETS
from finite_rate import compress, slates, upper_floors, certify, confirm, pure

P=(F(1,2),)*2
PRIVATE=(((0,2),(2,2)),((2,2),(0,2)))


class TestFiniteRate(TestCase):
    def test_compress(self):
        self.assertEqual(compress(PRIVATE+(( (0,0),(1,2)),PRIVATE[0])),PRIVATE)
        self.assertEqual(compress([[(0,0),(0,0)]]),(((0,0),(0,0)),))
        for a in [[],[[(2,1)]],[[(1,2)],[(0,0),(0,0)]],[[(0,.2)]]]:
            with self.assertRaises(ValueError):
                compress(a)

    def test_witnesses(self):
        v=slates([[ [{1}],[{2}] ],[ [{3}],[{4}]]],range(1,5))
        self.assertIn(((1,2),(1,2)),v)
        self.assertEqual(upper_floors(v,P),(F(1,2),1))
        self.assertEqual(upper_floors(v,(F(3,5),F(2,5))),(F(3,5),1))
        bad=[[ [{1,2},{3,4,5}],[{3,4,5,6}] ]]
        z=slates(bad,range(1,7))
        self.assertEqual(z,(((0,2),),((1,1),)))
        self.assertEqual(upper_floors(z,(F(1),)),(F(1,2),1))
        for u,status in [((F(1,2),1),'impossible'),((0,1),'zero'),
                         ((F(1,4),F(3,4)),'zero'),((F(1,3),F(3,4)),'impossible')]:
            self.assertEqual(certify(z,(F(1),),u)['status'],status)
        with self.assertRaises(ValueError):
            slates(bad,range(1,6))

    def test_private(self):
        for m in [2,3]:
            x=slates([[[{i}],[{m+i}]] for i in range(m)],range(2*m))
            for p in [(F(1,m),)*m,tuple(F(i,m*(m+1)//2) for i in range(1,m+1))]:
                for u in (*TARGETS,(F(2,3),1),(F(2,3),F(2,3)),(0,0)):
                    q=certify(x,p,u)
                    v=exact(list(sorted(p,reverse=True)),*u)['bits']
                    self.assertNotEqual(q['status'],'impossible')
                    l,r=confirm(x,p,u,q)
                    self.assertLessEqual(r-l,F(1,10**6))
                    self.assertLessEqual(float(l)-1e-12,v)
                    self.assertGreaterEqual(float(r)+1e-12,v)
                    self.assertEqual(q['status']=='zero',v<1e-12)

    def test_missing(self):
        z=slates([[[{0}],[]], [[],[]] ],range(4))
        for p in permutations((F(2,3),F(1,3))):
            u=upper_floors(z,p)
            self.assertEqual(certify(z,p,u)['status'],'zero' if p[0]>p[1] else 'impossible')
        with self.assertRaises(ValueError):
            certify(z,(1,1),(0,0))

    def test_face_and_tampering(self):
        v=certify(PRIVATE,P,(1,1))
        self.assertEqual(v['status'],'positive')
        self.assertTrue(v['faces'])
        for key,change in [('joint',[[0,0],[0,0]]),('exp',[0,1]),('scale',[10,10]),
                           ('status','zero'),('faces',[[1,-1]])]:
            w=deepcopy(v)
            w[key]=change
            with self.assertRaises(ValueError):
                confirm(PRIVATE,P,(1,1),w)
        v=certify(PRIVATE,P,(F(1,2),1))
        with self.assertRaises(ValueError):
            confirm(PRIVATE,P,(1,1),v)

    def test_extreme_cases(self):
        for p in [P,(F(1,5),F(4,5))]:
            for u in [(F(2,3),F(9,10)),(F(1,2),1),(0,0)]:
                self.assertIsNotNone(pure(PRIVATE,p,u))
