from unittest import TestCase
from copy import deepcopy
from packing_proof import redact,certificate,shape
from fractions import Fraction


class Compact(TestCase):
    def test_compact(self):
        rows=[{13,24,523,967},{25,24,524,958},{13,526,897}]
        x=redact(rows,[1,2],{"24":19,"13":19},19,555)
        self.assertEqual(certificate(x),(3,2,2))
        self.assertNotIn("967",str(x))
        self.assertNotIn("526",str(x))
        self.assertEqual(x,redact(rows,[1,2],{"24":19,"13":19},19,555))
        for k in ("rows","selected","denominator","weights"):
            y=deepcopy(x)
            if k=="rows": y[k][0]=[]
            if k=="selected": y[k]=[0,1,2]
            if k=="denominator": y[k]=20
            if k=="weights": y[k][0]=False
            with self.assertRaises(ValueError): certificate(y)

    def test_unweighted(self):
        rows=[{100,200},{1,200}]
        with self.assertRaises(ValueError):
            redact(rows,[0,1],{"100":8,"1":8},8,5)
        self.assertEqual(certificate(redact(rows,[1],{"100":8,"1":8},8,5)),(2,1,2))

    def test_decimal(self):
        d=[10655,13,911,0]
        expected=["BC","AC","AR","AC"]
        w=shape(d,33,[110,275,694,8192])
        self.assertEqual(w["actual"],expected)
        z=shape([683,4,49,0],33,[110,275,694,8192])
        self.assertEqual(z["actual"],["BC","AR","AR","AC"])
        self.assertEqual(z["radii"],[1,1,4,1])
