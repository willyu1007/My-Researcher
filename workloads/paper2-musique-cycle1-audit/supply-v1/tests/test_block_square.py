from unittest import TestCase
from fractions import Fraction as F
from block_square import coefficients,certificate,check_cover,terms,check_identity
from block_break import candidate,verify


class TestSquare(TestCase):
    def test_degrees(self):
        for s in (2,3,5,38,39,150):
            for x in (F(0),F(1,5),F(1)):
                for y in (F(0),F(9,23),F(1)):
                    for V in (1,20,F(1,7)):
                        check_identity(s,x,y,V)
            b,d=coefficients(s)
            self.assertEqual((len(b),len(b[0]),len(d),len(d[0])),(4,3,7,5))

    def test_domain(self):
        for s in (2,3,4,5,31,38):
            c=certificate(s)
            self.assertNotIn("?",c)
            check_cover(s,c)
            with self.assertRaises(ValueError):
                check_cover(s,c+"B")
        z=candidate(39,F(7,3*39+4),F(1,4),F(3*39+4,39))
        self.assertGreater(verify(z)['lower_bits'],0)
        self.assertIn("?",certificate(39,9))
