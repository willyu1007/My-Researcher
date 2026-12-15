import unittest
from analysis_q2 import agreement


class Reliability(unittest.TestCase):
    def test_reproduce_previous_table_and_degenerate_class(self):
        r=agreement([107,5,5,3])
        self.assertAlmostEqual(r["kappa"],.330357142857)
        self.assertAlmostEqual(r["alpha"],.333147321428)
        self.assertAlmostEqual(r["raw"],11/12)
        self.assertAlmostEqual(r["positive_agreement"],.375)
        zeros=agreement([48,0,0,0])
        for key in ["alpha","kappa","positive_agreement"]:
            self.assertIsNone(zeros[key])
        self.assertEqual(zeros["raw"],1)


from analysis_q2 import load_submissions, components, bootstrap

class Paired(unittest.TestCase):
    def test_authenticated_coverage(self):
        data,key,annot,pairings,spans=load_submissions()
        self.assertEqual(len(annot),4)
        self.assertEqual(sum(len(d) for d in annot.values()),96)
        self.assertTrue(all(len(v)==2 for v in pairings.values()))
        self.assertEqual(len(components(key)),23)
        self.assertEqual(len(pairings),48)
        self.assertEqual(sum(sum(len(a['groups']) for a in d.values()) for d in annot.values()),208)
        res=bootstrap({1:[1,0,0,0],2:[1,0,0,0]},[{1},{2}])
        self.assertEqual(res["kappa"],{"valid":0,"undefined_fraction":1.0,"p025_p975":None})


from analysis_q2 import advisory, preaudit, replay, tag

class Review(unittest.TestCase):
    def test_one_record_per_question_and_declared_gaps(self):
        data,key,ann,paired,_=load_submissions()
        reviewed=advisory(data,key,paired)
        ids={tag(key,u):u for u in key}
        self.assertEqual(set(reviewed),set(data))
        self.assertEqual([x["s"] for x in reviewed[ids["19X"]]["groups"]],["U","D"])
        self.assertEqual([x["s"] for x in reviewed[ids["04Y"]]["groups"]],["S","M"])
        names=[x["value"] for x in reviewed[ids["08Y"]]["groups"][0]["accepted"]]
        self.assertEqual(len(set(names)),2)
        self.assertTrue(names[0].startswith(names[1]+","))
        self.assertEqual([x["s"] for x in paired[ids["19X"]][0]["groups"]],["S","M"])
        pre=preaudit(paired,key)
        self.assertEqual(pre["Q"]["table_nn_ny_yn_yy"],[45,0,1,2])
        self.assertEqual(pre["C"]["table_nn_ny_yn_yy"],[40,0,0,8])
        self.assertEqual(pre["S"]["n"],104)
        with self.subTest("same-interval dates"):
            r=replay(data[ids["13X"]],reviewed[ids["13X"]])
            self.assertEqual(r["reference"],1)
            self.assertEqual(r["empty"],0)
            self.assertEqual(r["both"],[.5])
            self.assertEqual(r["wrong_only"],[.5])
            self.assertEqual(r["omitted"],[.5,.5])


from benchmark_check import diagnostic, planning

class Adequacy(unittest.TestCase):
    def test_review_lock_and_design_calculation(self):
        out=diagnostic()
        self.assertEqual(out["pairs"],24)
        self.assertEqual(out["rows"],48)
        self.assertEqual(out["reference_positive"],24)
        self.assertEqual(out["reference_negative"],24)
        plan=planning()
        self.assertEqual(plan["n_worst"],2991)
        self.assertEqual(plan["n_sensitivity"],1496)
        self.assertEqual(plan["upper_pairs_srs95"],85)
        self.assertEqual(plan["cluster_ceiling_from_manifest"],1812)


from score_audit import cross_test, controls

class Controls(unittest.TestCase):
    def test_disagreement_retained_when_value_same_but_span_differs(self):
        data,key,ann,paired,_=load_submissions()
        r=cross_test(data,key,paired)
        self.assertEqual((r["groups"],r["accepted"]),(34,28))
        self.assertEqual(len(r["conflicts"]),6)
        self.assertEqual(r["differing_values"],2)
        self.assertEqual(r["same_value_different_evidence"],4)
        c=controls(data,key,advisory(data,key,paired))
        self.assertEqual((c["qualified"]["both"],c["qualified"]["wrong_only"]),(3,3))
        self.assertEqual(c["qualified"]["omitted"]+c["supported_only"]["omitted"],17)


from sensitivity import identified_range, witness_sensitivity

class References(unittest.TestCase):
    def test_same_reference_used_for_both_drafts(self):
        # Nested outcomes cancel on the first query. The optional query may enter or leave.
        self.assertEqual(identified_range([[(0,0),(1,1)], [None,(0,1)]]),(-.5,0))
        self.assertEqual(identified_range([[None,None]]),(None,None))
        self.assertEqual(identified_range([[None,(.5,1)],[None,(1,0)]]),(-.5,1))
        d,k,a,p,_=load_submissions()
        result=witness_sensitivity(d,k,p)
        self.assertEqual(result["both_qualified"],2)
        self.assertEqual(tuple(result["fixed_reference_range"]),(-.25,.25))
        self.assertEqual(tuple(result["possible_eligibility_range"]),(-.25,.25))

