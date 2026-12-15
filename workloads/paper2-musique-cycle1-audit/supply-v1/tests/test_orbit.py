from unittest import TestCase
from math import log2
from orbit import clock, slice_cost, uniform, vertex
from orbit_check import report,law,table


class Transfer(TestCase):
    def test_vertex(self):
        law0=vertex(.25)
        actual=report(table(law0),law("AR",[1,0,0,0]))
        self.assertEqual((actual["report"],actual["intent"]),(1.5,1.5))
        self.assertEqual((actual["early"],actual["late"]),(.875,1))
        ref=slice_cost(.25,.875)
        self.assertAlmostEqual(ref["robust"],1.5)
        self.assertAlmostEqual(ref["standard"],2+sum(z*log2(z) for z in (.25,.75)))
        self.assertAlmostEqual(ref["report"],2)
        self.assertAlmostEqual(slice_cost(.5,.75)["robust"],1)
        self.assertEqual(slice_cost(.42,.65)["standard"],1)

    def test_invalid_corner(self):
        for pair in [(.25,.9),(0,.875),(.51,.8),(.5,.751)]:
            with self.assertRaises(ValueError): slice_cost(*pair)

    def test_orbit(self):
        m=table([0,.25,0,.75])
        result=uniform(m)
        self.assertAlmostEqual(sum(map(sum,result)),1)
        self.assertAlmostEqual(result[1][0],1/16)
        z=law("AR",[.5,.5,0,0])
        self.assertEqual(report(m,z),report(result,z))
        self.assertEqual(clock(.3,.5),.5)
