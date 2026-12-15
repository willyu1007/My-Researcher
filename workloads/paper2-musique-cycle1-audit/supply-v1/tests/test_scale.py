import math,unittest
from scale import Ray


class SwitchBoundary(unittest.TestCase):
    def test_examples(self):
        r=Ray(7/6,.7)
        p=r.point()
        self.assertGreater(p["t"],.3*math.log(20))
        self.assertLess(p["d"],.6)
        self.assertGreater(p["d"],1/(3+r.m+r.q))
        self.assertLessEqual(.6,r.cap())
        self.assertTrue(r.triple(.6,.3*math.log(20)))
        self.assertFalse(r.triple(.6,p["t"]+.01))
        self.assertIsNone(r.window(p["d"]))
        self.assertRaises(ValueError,r.window,2)
        lo,hi=r.window(.6)
        self.assertTrue(lo<.3*math.log(20)<hi)

    def test_impossible(self):
        for a,q in [(1,.1),(3,0),(2,.5),(math.sqrt(3),.2),(1.7,-1.7),(1,1)]:
            self.assertIsNone(Ray(a,q).point())
        self.assertRaises(ValueError,Ray,1.1,-1.3)

    def test_sign(self):
        r=Ray(1.75,-1)
        peak=r.peak(0)
        self.assertGreater(peak,0)
        self.assertGreater(r.score(peak,0),r.score(0,0))
        self.assertGreater(r.score(peak,0),0)
        self.assertIsNotNone(r.point())

    def test_law(self):
        r=Ray(7/6,.7)
        for w,f in zip(r.law(.6),(.68,.12,.17,.03)):
            self.assertAlmostEqual(w,f)
        self.assertAlmostEqual(r.cap(),1/(1+7/6-.7))

    def test_finite_difference(self):
        r=Ray(4/3,.45)
        s,t=.42,.25
        a,b,u=r.derivatives(s,t)
        h=1e-5
        self.assertAlmostEqual(a,(r.score(s+h,t)-r.score(s-h,t))/(2*h),6)
        self.assertAlmostEqual(b,(r.score(s,t+h)-r.score(s,t-h))/(2*h),6)
        self.assertAlmostEqual(u,(r.score(s+h,t)+r.score(s-h,t)-2*r.score(s,t))/h**2,4)
        j=r.cut(s,t)[1]
        self.assertAlmostEqual(j,(r.cut(s+h,t)[0]-r.cut(s-h,t)[0])/(2*h),5)
