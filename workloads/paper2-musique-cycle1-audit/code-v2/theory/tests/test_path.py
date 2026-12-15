import unittest
from robust_path import effective_constant, construct, hvalue, profile
import numpy as np


class Attainment(unittest.TestCase):
    def test_precise_constants_and_profile_distances(self):
        self.assertEqual(effective_constant(1,1,5),4)
        self.assertEqual(effective_constant(1,20,2),1)
        self.assertAlmostEqual(effective_constant(1,40,2.5),.7777777777777778)
        self.assertAlmostEqual(effective_constant(1,3,100),4/3)
        model=construct(n=7,M=10,E=2,gamma=.75,delta=.25,L=2,A=.4)
        self.assertEqual(profile(model["penalty"]), (7,2))
        np.testing.assert_allclose(hvalue(model,model["good_points"]),.75,atol=1e-9)
        np.testing.assert_allclose(hvalue(model,model["bad_points"]),-.25,atol=1e-9)
        self.assertAlmostEqual(np.ptp(model["good"][:,0])*2,70)


from independent_lp import min_width
class OptimalWidth(unittest.TestCase):
    def test_no_error_limit_and_skip_two(self):
        z=np.arange(8)/7+1
        y=(z[1:]+z[:-1])/2
        self.assertAlmostEqual(min_width(z,y,range(7),0),196)
        self.assertAlmostEqual(min_width(z,y,range(7),2),70)
        self.assertAlmostEqual(min_width(z,y,[0]*7,30),196)
        self.assertAlmostEqual(min_width([1,2],[1.2],[0],4),6.25)


from finite_design import design, to_pairs, block_embed
class FiniteDesign(unittest.TestCase):
    def test_exact_directed_criterion_and_embedding(self):
        z=[1,2,3,4,5]
        y=[1.5,2.5,3.5,4.5]
        r=design(z,y,[0,1,2,3],E=2)
        self.assertAlmostEqual(r["width"],20/3)
        m=to_pairs(r)
        np.testing.assert_array_less(1-1e-8,hvalue(m,z))
        np.testing.assert_allclose(hvalue(m,y),0,atol=1e-8)
        em=block_embed(r)
        self.assertTrue(np.all(em["incidence"].sum(axis=1)==em["budget"]))
        np.testing.assert_allclose(hvalue(m,z+y),hvalue(em,z+y),atol=1e-8)
        self.assertLessEqual(profile(m["penalty"])[1],2+1e-7)


    def test_integral_realization_strictly_better_than_symmetric(self):
        from exact_example import verify_example
        self.assertEqual(verify_example(),{"budget":25,"eta":"1/4","asymmetric":"15/2","symmetric":"23/3",
                                          "good_count":8,"bad_count":4})


class DirectVerification(unittest.TestCase):
    def test_all_labels_four_items(self):
        from verify import exhaustive, robust_threshold
        r=exhaustive(alphabet=(0,1),ts=(1,),radii=(0,1))
        self.assertEqual(r["configurations"],16*16*62*2)
        self.assertEqual(r["mismatches"],0)
        # Three actions: two acceptable supports; the upper competitor is only possible at a tie.
        self.assertAlmostEqual(robust_threshold([3,3,2],[[1,0],[0,1],[0,0]],[1,1,0],.5),1)
        self.assertAlmostEqual(robust_threshold([3,3,2],[[1,0],[0,1],[0,0]],[1,1,0],1),0)


    def test_prescribed_nonuniform_locations(self):
        from verify import check_sites
        v=check_sites([1,1.4,3.5,4.5],[1.1,2,4],[1,0,1],.5,.1,.125)
        self.assertLessEqual(v["geometry"],v["pair_width"]+1e-7)
        self.assertLessEqual(v["lower_bound"],v["geometry"]+1e-7)
        self.assertAlmostEqual(v["fixed_width"],v["pair_width"])


class FixedBudget(unittest.TestCase):
    def test_sharp_diameter_and_dual_at_prescribed_r(self):
        from fixed_budget import realize, dual
        z=[1,2,3,4,5]
        y=[1.5,2.5,3.5,4.5]
        for r,eta,w in [(1,.75,16),(2,.75,23/3),(4,.25,23/3),(5,0,16)]:
            m=realize(z,y,range(4),r,eta)
            self.assertTrue(np.all(m["incidence"].sum(axis=1)==r))
            self.assertAlmostEqual(profile(m["penalty"])[1],2*(r-1)*eta)
            self.assertAlmostEqual(np.ptp(m["good"][:,0]),w)
            self.assertAlmostEqual(dual(z,y,range(4),r,eta)["width"],w)
            np.testing.assert_allclose(hvalue(m,y),0,atol=1e-8)
            self.assertGreaterEqual(np.min(hvalue(m,z)),1-1e-9)
        self.assertAlmostEqual(dual([1,2],[1.2],[0],3,1)["width"],6.25)

