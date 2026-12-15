from unittest import TestCase
import place_noise as model
from price_robust import phi
from chord import design,free


class Chord(TestCase):
    def test_no_uncertainty(self):
        for pair in [(1,.8),(.7,1)]:
            z=design(*pair,16,64)
            self.assertLess(abs(z['loss']),1e-12)
            self.assertTrue(free(*pair,16,64))

    def test_late_only(self):
        for a,b,zero in [(0,0,False),(.8,.3,True),(.9,.9,False),(.5,0,True)]:
            self.assertEqual(free(a,b,1,4),zero)
            z=design(a,b,1,4)
            self.assertEqual(abs(z["loss"])<1e-10,zero)

    def test_orbit_mixture(self):
        # Equality of two distinct optimal types can require randomization.
        z=design(.6,.6,1,4)
        self.assertEqual(len(z["rules"]),2)
        self.assertAlmostEqual(sum(w for w,k in z["rules"]),1)
        self.assertAlmostEqual(z["f"],.6)
        for f in (.2,.3,.4,.5,.6,.7,.8,1.):
            p=phi(.6,.6,f)
            net=sum(w*model.performance(k,p)["net"] for w,k in z["rules"])
            loss=model.best(p,1,4)["price"]-net
            self.assertLessEqual(loss,z["loss"]+1e-10)
            if f in (.2,1.): self.assertAlmostEqual(loss,z["loss"])

    def test_domain(self):
        with self.assertRaises(ValueError): design(-.1,.5,1,4)
        with self.assertRaises(ValueError): design(.1,.5,0,4)
