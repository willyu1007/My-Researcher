from unittest import TestCase
import scale_audit as a
from scale import Ray


class IndependentSum(TestCase):
    def test_direct(self):
        for x,k in zip([1.5,7/3,4,16],["BC","AC","AR","AC"]):
            scores=a.direct([.68,.12,.17,.03],x,20)
            self.assertEqual(k,max(scores,key=scores.get))

    def test_contact(self):
        r=Ray(7/6,.7)
        d=r.point()["d"]
        self.assertAlmostEqual(d,.4190598,6)
        sizes=a.widths(r)
        self.assertLess(abs(sizes[-1]["ratio"]-1),.002)
        self.assertGreater(sizes[0]["delta"],sizes[-1]["delta"])

    def test_small_grid(self):
        out=a.lattice(10)
        self.assertGreater(out["observations"],100)
        self.assertGreater(out["negative"],0)
