from unittest import TestCase
from fractions import Fraction as F
from signal_graph import arc_mask,obstruct
from prior_graph import (law,residual,ratio,critical,placement,violation,verify,feasible,
                         direct,complete,profile_test)


class TestFixed(TestCase):
    def test_profiles(self):
        p=law(47,21,18,9,5)
        self.assertEqual(critical(p),[0,p[4],p[3],p[2]])
        for t in critical(p):
            rho=residual(p,t)
            for theta in (F(1,4),F(1,2),F(3,4)):
                if ratio(rho)>=theta:
                    u,q=placement(p,t,theta)
                    self.assertEqual(q[0],t+u[0])
                    self.assertEqual(q[1],t+u[1])
                    self.assertEqual(q[2:],tuple(min(t,a) for a in p[2:]))
        with self.assertRaises(ValueError):
            placement(p,p[2],F(3,4))
        with self.assertRaises(ValueError):
            placement(p,p[1],F(1,2))

    def test_star(self):
        p=law(6,2,1,1)
        star=[(0,i) for i in range(1,4)]+[(i,0) for i in range(1,4)]
        self.assertIsNone(violation(p,arc_mask(4,star)))
        for t in star[:3]:
            mask=arc_mask(4,set(star)-{t})
            bad=violation(p,mask)
            self.assertEqual(bad["rule"],"star")
            self.assertTrue(verify(p,mask,bad))

    def test_uniform(self):
        p=law(1,1,1)
        for mask in range(64):
            self.assertEqual(violation(p,mask) is None,obstruct(3,mask) is None)
    def test_pair(self):
        match=arc_mask(4,[(0,1),(1,0),(2,3),(3,2)])
        self.assertIsNone(violation(law(4,4,1,1),match))
        p=law(4,3,2,1)
        self.assertTrue(verify(p,match,violation(p,match)))
    def test_intermediate(self):
        p=law(7,1,1,1,1,1,1,1)
        mask=arc_mask(8,[(0,i) for i in range(1,8)]+[(1,0)]+[(i,1) for i in range(2,8)])
        bad=dict(t=F(0),theta=F(1,2),y=(1,4,-2,-2,-2,-2,-2,-2))
        self.assertTrue(verify(p,mask,bad))
    def test_three(self):
        p=law(5,4,3,2)
        u=[F(1,2),F(2,7),F(3,14)]
        z=profile_test(p,F(0),u)
        self.assertEqual(z[-1],0)
        self.assertTrue(complete(p,z))
