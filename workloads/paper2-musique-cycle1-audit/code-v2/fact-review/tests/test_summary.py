import unittest


class Agreement(unittest.TestCase):
    def test_undefined_and_mixed_margins(self):
        from summary_counts import agreement
        same = agreement(["VV"]*4)
        self.assertEqual(same["agreement"],1)
        self.assertIsNone(same["kappa"])
        self.assertIsNone(same["negative"])
        self.assertEqual(same["positive"],1)
        both = agreement(["VV","VV","XU","FV","UF"])
        self.assertEqual(both["n"],5)
        self.assertAlmostEqual(both["agreement"],.8)
        self.assertAlmostEqual(both["kappa"], 8/13)
        self.assertAlmostEqual(both["positive"],.8)
        self.assertAlmostEqual(both["negative"],.8)
        self.assertEqual(both["same_label"],2)
        self.assertEqual(both["cross"],{"VV":2,"XU":1,"FV":1,"UF":1})
        self.assertIsNone(agreement([])["agreement"])

    def test_review_fixed_step_and_whole_denominators(self):
        from summary_counts import tabulate
        from fact_cases import scenarios
        from controls import out
        from decide import evaluate
        cases, tasks=scenarios()
        c=cases["f-year"]
        src=tasks["f-year/year"]["raw"]
        display=out(c,[s["accepted"][0] for s in src["steps"]])
        one=evaluate(c,src,src,display,2,[False,True],"VV","UV")
        other=evaluate(c,src,src,out(c,[None,None]),2,[False,True],"--","--")
        result=tabulate([one,other])
        self.assertEqual(result["guarded"]["steps"],{"0":2,"?":2})
        self.assertEqual(result["guarded"]["whole"],{"0":1,"?":1})
        self.assertEqual(result["agreement"]["n"],2)
        self.assertEqual(result["missing"],2)
        self.assertEqual(result["guarded"]["macro"],[0,.5])
        self.assertEqual(tabulate([])["guarded"]["macro"],[None,None])

    def test_one_frozen_draft_per_pair_of_visits(self):
        from results import grade_one
        from fact_cases import scenarios
        cases, tasks=scenarios()
        c=cases["f-year"]
        source=tasks["f-year/year"]["raw"]
        moved=tasks["f-year/moved"]["raw"]
        grade=grade_one(c, "F", ["p01","p02"], moved, (source,source), ("VX","VF"))
        self.assertEqual(grade["guarded"]["bits"],"10")
        self.assertTrue(grade["disputed"])
        self.assertFalse(grade["forced"])
        self.assertEqual(grade["steps"][1]["route"], "W")
        self.assertNotIn("exact", grade)
        with self.assertRaises(ValueError):
            grade_one(c, "Q", ["p01","p02"], moved, (source,source), ("VX","VF"))

    def test_strata_and_target_subsets_not_folded(self):
        from results import source_agreement, grade_one, diagnostic
        from fact_cases import scenarios
        c,t=scenarios()
        key="f-year"
        source=t[key+"/year"]["raw"]
        books = {"alpha":{key:source},"beta":{key:source}}
        agree=source_agreement([key],books)
        self.assertEqual(agree["C"]["both_yes"],1)
        self.assertEqual(agree["Q"]["both_no"],1)
        self.assertEqual(agree["S"]["both_yes"],2)
        values=grade_one(c[key],"F",["p01","p02"],source,(source,source),("VV","VX"))
        summary=diagnostic([(values,1),(values,0)])
        self.assertEqual(summary["judgments"]["cross"],{"VX":1,"VV":1})
        self.assertEqual(summary["guarded"],{"1":1,"?":1})

    def test_fixed_path_has_stable_candidate_names(self):
        from results import on_path
        example = {"atoms":[["0","0",["x"]],["0","1",["x","y"]],["1","1",["y"]]],
                   "request":["x"],"bands":{"x":["0","1"],"y":["0","1"]}}
        grade = dict(disputed=True,forced=False,semantic={"whole":True},
                     guarded={"whole":None},exact=False)
        result = on_path("subject",1,example,{"subject/1/x":grade})
        self.assertEqual(result["atoms"][1][2],["k1","k2"])
        self.assertEqual(result["views"],{"k1":{"forced":False,"disputed":True,
                       "guarded":None,"exact":False,"semantic":True}})
        self.assertFalse(result["certificate"]["guarded"]["possible"])
        self.assertNotIn("subject",str(result))
