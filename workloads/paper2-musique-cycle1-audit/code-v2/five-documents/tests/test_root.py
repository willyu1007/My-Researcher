import unittest
from fractions import Fraction as F
from fixed import root_box, matrices, form, residuals, jacobian


class LocalRoot(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.box = root_box()

    def test_banach_enclosure(self):
        x, h, info = self.box
        self.assertEqual(len(x),39)
        self.assertLess(F("237.35834235"),x[0]-h)
        self.assertLess(x[0]+h,F("237.35834236"))
        self.assertTrue(all(isinstance(t,F) and t>h for t in x[11:]))
        self.assertLess(info["derivative"],F(1,2))
        self.assertLess(info["displacement"] + h*info["derivative"],h)

    def test_gradient_checked_by_alternate_step_and_finite_order(self):
        x, h, _ = self.box
        J = jacobian(x)
        for i in (0,5,14,15,18,29,38):
            r, l = list(x),list(x)
            r[i]+=F(1,11)
            l[i]-=F(1,11)
            col=[(a-b)*F(11,2) for a,b in zip(residuals(r),residuals(l))]
            self.assertEqual(col,[v[i] for v in J])
        K = matrices(x)[0]
        self.assertEqual(K[2][2],x[0])
        self.assertEqual(K[0][1],x[1])
        self.assertEqual(K[4][3],x[10])
        self.assertEqual(form("01234", K)[0][0],2*x[0]-2*x[1]-13)
        self.assertEqual(form("01234", K)[0][3],K[1][4]+K[0][3]-K[0][4]-K[1][3]-31)
