import unittest
from fractions import Fraction as F


class Design(unittest.TestCase):
    def test_effect_of_an_unproved_local_invariance(self):
        from bounds import at_risk
        links=[[],[1],[],[2,3]]
        self.assertEqual(at_risk(links,[2]),F(1,2))
        self.assertEqual(at_risk(links,[1]),F(3,4))
        self.assertEqual(at_risk(links,[4]),F(1,4))
        self.assertEqual(at_risk(links,[]),0)
        with self.assertRaises(ValueError):
            at_risk([[1]],[])
        with self.assertRaises(ValueError):
            at_risk(links,[0])

    def test_known_clusters_and_ambiguity(self):
        from bounds import profile, required
        homogeneous=profile([("a",F(1,4)),("b",F(1,2))])
        self.assertAlmostEqual(homogeneous["amplitude"],.375)
        self.assertAlmostEqual(homogeneous["scale_squared"],5/64)
        pooled=profile([("a",F(1,4)),("a",F(1,2))], F(1,100))
        self.assertAlmostEqual(pooled["scale_squared"],9/64)
        self.assertGreater(pooled["normal"],homogeneous["normal"])
        self.assertEqual(required(F(1,2)),1496)
        self.assertEqual(required(F(1,2),F(1,200)),1847)
        self.assertEqual(required(1),2991)
        self.assertIsNone(required(1,F(1,20)))
        self.assertEqual(required(1,0,finite=True),4615)
        with self.assertRaises(ValueError):
            profile([])

    def test_quantized_planning_floor_and_attaining_examples(self):
        from bounds import discrete
        for finite,expected in [(False,[155,78,52,39]),(True,[236,118,79,59])]:
            for h,n in enumerate(expected,1):
                d=discrete(h, finite=finite)
                self.assertEqual((d["necessary"],d["first_attained"]),(n,n))
                self.assertGreaterEqual(d["amplitude"],.05)
                self.assertLessEqual(d["halfwidth"],.05)
        self.assertIsNone(discrete(2,radius=F(1,20)))
        self.assertNotEqual(discrete(4,radius=F(1,100))["first_attained"],39)

    def test_planning_table_has_no_efficacy_or_label_input(self):
        from bounds import scenarios
        p=scenarios()
        self.assertEqual(p["family"],8)
        self.assertEqual(p["illustrations"][0]["n_normal_V1"],2991)
        self.assertLess(p["illustrations"][1]["allowed_at_1812"],.5)
        self.assertEqual(p["floors"]["normal"]["4"]["first_attained"],39)
        self.assertEqual(p["floors"]["hoeffding"]["4"]["first_attained"],59)
        self.assertAlmostEqual(p["normal_rho_limit_V05"], .00458, places=4)
