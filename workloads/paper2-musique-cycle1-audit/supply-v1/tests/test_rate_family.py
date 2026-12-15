from unittest import TestCase
from fractions import Fraction as F
from copy import deepcopy

from finite_rate import slates
from rate_family import collection,verify,from_orders,schedules,report


class TestRateFamily(TestCase):
    def test_build(self):
        for x in ( [[[ {1} ],[{2}]],[[{3}],[{1}]]],
                   [[[ {1} ],[{2}]],[[{3}],[{4}]],[[{5}],[{6}]]],
                   [[[ {1},{2,3}],[]],[[{2},{1}],[{3,4}]]] ):
            self.assertEqual(from_orders(x,range(1,7)),slates(x,range(1,7)))
        with self.assertRaises(ValueError):
            from_orders([],[])
    def test_report(self):
        z=slates([[[{0}],[{1}]],[[{2}],[{3}]]],range(4))
        records=[dict(qualified=q,authored=(z,True),dual=(z,True)) for q in (True,False)]
        archive=collection(records)
        self.assertEqual(len(archive['problems']),1)
        self.assertEqual(len(schedules(z)),6)
        stats=report(archive)
        self.assertEqual(stats['dual/all']['priorities']['zero'],4)
        self.assertEqual(stats['dual/matched']['u4']['positive'],1)
        self.assertAlmostEqual(stats['dual/all']['u4']['mean_hi'],1)
        verify(archive)
        bad=deepcopy(archive)
        bad['problems'][0]['lawful']=False
        with self.assertRaises(ValueError):
            verify(bad)
        bad=deepcopy(archive)
        del bad['problems'][0]['solutions']['u3']
        with self.assertRaises(ValueError):
            verify(bad)
