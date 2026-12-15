from unittest import TestCase
from fractions import Fraction as F
from itertools import accumulate,permutations
from decimal import Decimal,localcontext
from math import log2
from information import lcm_profile,mixture,aggregate,log_enclosure,bits,TARGETS


class TestInfo(TestCase):
    def test_hull(self):
        p=[F(1,5)]*5
        self.assertEqual(lcm_profile(p,{1:F(1,2),2:F(3,4)}),[F(1,2),F(1,4)]+[F(1,12)]*3)
        self.assertEqual(lcm_profile(p,{1:F(1,4),2:F(4,5)}),[F(2,5)]*2+[F(1,15)]*3)
        self.assertEqual(lcm_profile(p,{1:F(1,10),2:F(1,10)}),p)
        self.assertEqual(lcm_profile(p,{1:F(1)}),[1,0,0,0,0])
        with self.assertRaises(ValueError):
            lcm_profile(p,{2:F(11,10)})
    def test_primal(self):
        for p in (list(map(lambda v:F(v,20),[10,5,3,2])),[F(1,5)]*5,[F(1),F(0),F(0)], [F(1,2),F(1,2)]):
            for x,y in TARGETS:
                q=lcm_profile(p,{1:x,2:y})
                coupler=mixture(p,q)
                self.assertEqual(sum(coupler.values()),1)
                self.assertTrue(all(w>0 and sorted(per)==list(range(len(p))) for per,w in coupler.items()))
                self.assertEqual(p,[sum(w*q[s[i]] for s,w in coupler.items()) for i in range(len(p))])
        with self.assertRaises(ValueError):
            mixture([F(1),F(0)],[F(1,2)]*2)
    def test_natural_logs(self):
        with localcontext() as context:
            context.prec=68
            for value in [F(2),F(1),F(1,3),F(163,173),F(10**22+454,317),F(233,2**37-1)]:
                true=F((Decimal(value.numerator)/Decimal(value.denominator)).ln())
                l,r=log_enclosure(value)
                self.assertLessEqual(l,true)
                self.assertLessEqual(true,r)
                self.assertLess(r-l,F(1,10**25))
    def test_aggregate(self):
        for z in ({4:9},{2:1,3:4,8:2},{2:10}):
            for x,y in (*TARGETS,(F(0),F(0)),(F(0),F(9,10)),(F(7,8),F(1,4)),(F(4,5),F(1))):
                d=aggregate(z,x,y)
                self.assertGreaterEqual(d["achieved"][0],x)
                self.assertGreaterEqual(d["achieved"][1],y)
                bound=d["interval"]
                self.assertLessEqual(bound[0],bound[1])
                self.assertLess(bound[1]-bound[0],F(1,10**10))
                if len(z)==1:
                    m=next(iter(z))
                    p=[F(1,m)]*m
                    q=lcm_profile(p,{1:x,2:y})
                    self.assertAlmostEqual(float(bound[1]),log2(m)+sum(float(y)*log2(y) for y in q if y))
    def test_direct_optimization(self):
        import numpy as np
        from scipy.optimize import minimize
        sizes={3:1,6:2}
        # Independent generic primal on the complete simplex. No Gibbs form or dual prices.
        def fun(u):
            a,b=u[:3],u[3:]
            return (np.sum(a*np.log2(3*a))+2*np.sum(b*np.log2(6*b)))/3
        for x,y in TARGETS[:-1]:
            initial=np.array([.92,.07,.01,.92,.07,.0025,.0025,.0025,.0025])
            def eq(u):
                return np.array([sum(u[:3])-1,sum(u[3:])-1])
            def ge(u):
                return np.array([(u[0]+2*u[3])/3-float(x),
                                  (sum(u[:2])+2*sum(u[3:5]))/3-float(y)])
            r=minimize(fun,initial,method="SLSQP",bounds=[(1e-10,1)]*9,
                 constraints=[dict(type="eq",fun=eq),dict(type="ineq",fun=ge)],options=dict(ftol=1e-12))
            self.assertTrue(r.success,r.message)
            self.assertAlmostEqual(r.fun,float(aggregate(sizes,x,y)["interval"][0]),7)
