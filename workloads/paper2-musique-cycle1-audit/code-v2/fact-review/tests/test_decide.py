"""All constructed examples have literal expected behavior."""
import copy
import unittest
from fact_cases import scenarios, reader


class Decisions(unittest.TestCase):
    def setUp(self):
        self.cases, self.tasks = scenarios()
        self.base = self.tasks["f-year/year"]["raw"]["steps"][1]["accepted"][0]

    def test_same_witness_versus_same_string(self):
        from decide import grade_relation
        ref = reader.support("literal", self.base)
        self.assertEqual(grade_relation(ref,self.base), "R")
        copyb = copy.deepcopy(self.base)
        # Preserve exact offsets by cutting the original span.
        p,f,i,j,t = self.base["pins"]["scope"][0]
        copyb["pins"]["scope"] = [[p,f,i,i+2,t[:2]],[p,f,i+2,j,t[2:]]]
        self.assertEqual(grade_relation(ref,copyb), "R")
        moved = self.tasks["f-year/moved"]["raw"]["steps"][1]["accepted"][0]
        self.assertEqual(grade_relation(ref,moved), "W")  # display covers, requires two judgments
        ref2 = reader.support("direct", self.tasks["f-mentor/direct"]["raw"]["steps"][1]["accepted"][0])
        self.assertEqual(grade_relation(ref2,self.tasks["f-mentor/passive"]["raw"]["steps"][1]["accepted"][0]),"O")
        self.assertEqual(grade_relation(ref2,self.tasks["f-mentor/reverse"]["raw"]["steps"][1]["accepted"][0]),"U")

    def test_two_sources_two_judgments_no_role_splice(self):
        from decide import grade_relation, judgment
        other = copy.deepcopy(self.base)
        other["pins"]["relation"] = [self.base["pins"]["scope"][0]]
        moved = self.tasks["f-year/moved"]["raw"]["steps"][1]["accepted"][0]
        hybrid = copy.deepcopy(other)
        hybrid["pins"]["scope"] = moved["pins"]["scope"]
        self.assertEqual(grade_relation(reader.support("separate", other, moved),hybrid), "W")
        for levels,v,expected in (
            ("RO","VV",True), ("WU","VV",None), ("WW","VL",None), ("OO","FF",False),
            ("RR","XX",None), ("OR","XL",False), ("RR","UU",None), ("UR","VU",None),
            ("RW","VV",True), ("RR","VV",True)):
            self.assertIs(judgment(levels,v)["guarded"],expected)
        self.assertIs(judgment("RR","XX")["semantic"],False)
        self.assertIs(judgment("OU","VV")["semantic"],True)
        with self.assertRaises(ValueError):
            judgment("RR","V")

    def test_original_budget_same_display_only_no_guessing(self):
        from decide import mechanical
        from controls import out
        c=self.cases["f-year"]
        first = self.tasks["f-year/year"]["raw"]["steps"][0]["accepted"][0]
        second = self.tasks["f-year/cut"]["raw"]["steps"][1]["accepted"][0]
        draft = out(c,[first,second])
        def flags(query, n=2):
            return [f for f,b in mechanical(c,query,n,[False,True])]
        self.assertEqual(flags(draft),["valid","valid"])
        self.assertEqual(flags(None),["invalid_query"]*2)
        self.assertEqual(flags(dict(draft,selected=["p01"])),["invalid_query"]*2)
        self.assertEqual(flags(draft,1),["invalid_query"]*2)
        self.assertEqual(flags(dict(draft,claims=draft["claims"]*2)),["valid"]*2)
        self.assertEqual(flags(dict(draft,claims=draft["claims"]*3)),["invalid_query"]*2)
        self.assertEqual(flags(dict(draft,claims=[])),["missing"]*2)
        self.assertEqual(flags(out(c,[first,None])),["valid","missing"])
        bad=copy.deepcopy(draft)
        bad["claims"][1]["refs"][1][2]+=1
        self.assertEqual(flags(bad),["valid","invalid"])
        other=copy.deepcopy(draft)
        other["claims"][1]["pins"]["scope"]=[]
        self.assertEqual(flags(other),["valid","invalid"])
        other["claims"].append(draft["claims"][1])
        self.assertEqual(flags(other),["valid","invalid"])
        self.assertEqual(flags(dict(draft,inspected=["p01"]*20+["p02"])),["invalid_query"]*2)

    def test_inherited_uncertainty_and_fixed_denominator(self):
        from decide import evaluate
        from controls import out
        c=self.cases["f-year"]
        keep=self.tasks["f-year/year"]["raw"]
        first,second = [s["accepted"][0] for s in keep["steps"]]
        def solve(v, draft=None, case=c, source=keep):
            return evaluate(case, source, source, out(c,[first,second]) if draft is None else draft,
                            2, [False,True], *v)
        got = solve(("VV","UV"))
        self.assertEqual(got["guarded"],dict(bits="??",lo=0,hi=2,whole=None))
        self.assertEqual(got["h"],2)
        self.assertEqual(solve(("VV","VX"))["guarded"]["bits"],"1?")
        missing = solve(("-V","-V"),out(c,[None,second]))
        self.assertEqual(missing["guarded"],dict(bits="00",lo=0,hi=0,whole=False))
        partial = solve(("V-","V-"),out(c,[first,None]))
        self.assertEqual(partial["guarded"],dict(bits="10",lo=1,hi=1,whole=False))
        parallel = dict(c,steps=[c["steps"][0],"Which post did Ria hold in 2020?"])
        self.assertEqual(solve(("VV","UV"),case=parallel)["guarded"]["bits"],"?1")
        self.assertEqual(solve(("VV","VV"))["guarded"]["whole"],True)
        with self.assertRaises(ValueError):
            solve(("V-","VV"))
