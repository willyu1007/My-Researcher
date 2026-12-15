from unittest import TestCase
from fractions import Fraction as F

from block_break import transfer,candidate,verify,monotone


class TestBlockBreak(TestCase):
    def test_limit(self):
        self.assertIsNone(candidate(4,F(1,2),F(2,5),1))
        witness=candidate(2000,F(1,10),F(2,5),1)
        self.assertIsNotNone(witness)
        self.assertGreater(verify(witness)["lower_bits"],0)
        with self.assertRaises(ValueError):
            verify(dict(witness,h=F(1,2000)))
        with self.assertRaises(ValueError):
            verify(dict(witness,s=20))

    def test_static(self):
        t=(F(2),F(1),F(0))
        for p in [(1,)*6,(70,20,10,1,1,1),(7,2,3,7,1,1)]:
            for c in [(0,2,1,0,0,0),(1,0,1,0,0,1),(0,0,0,2,1,0)]:
                self.assertEqual(sum(transfer(tuple(F(i,sum(p)) for i in p),t,c)),3)
        with self.assertRaises(ValueError):
            transfer((F(1,6),)*6,t,(3,0,0,0,0,0))
        self.assertEqual(monotone()["slope"],F(-1,60))


class TestAllocation(TestCase):
    def test_adjust(self):
        from block_break import distribute
        p=tuple(F(x,100) for x in (22,23,20,15,6,6,5,3))
        output=distribute(p,(20,10),(4,0,5,0,7,3,6,5))
        self.assertEqual(output["receivers"],2)
        self.assertEqual(output["charge"],2)
        self.assertLessEqual(output["sum"],2)
        z=distribute(p,(0,0),(0,)*8)
        self.assertEqual(z['sum'],2)
        with self.assertRaises(ValueError):
            distribute(p,(20,10),(25,5,0,0,0,0,0,0))

    def test_witness(self):
        from block_break import example
        for s in (39,40,100,10000):
            v=example(s)
            self.assertGreater(v['gain_excess_bits'],0)
            self.assertEqual(v['discounted_first'],v['h'])
            self.assertLess(v['discounted_last'],1)
            self.assertGreater(v['discounted_last'],v['discounted_first'])
