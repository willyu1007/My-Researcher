from unittest import TestCase
from copy import deepcopy
from span_results import scored, summarize_rows


class TestCounting(TestCase):
    def setUp(self):
        self.case={"steps":["year?","who in #1?"]}
        self.pin=["p03","body",0,4,"2000"]
        self.claim=dict(pins=dict(value=self.pin,subject=[self.pin],relation=[self.pin],scope=[]),refs=[self.pin])
        self.source=dict(tier="supported_only",steps=[dict(accepted=[]),dict(accepted=[self.claim])])
        self.args=("a",self.case,[dict(type="span",pin=self.pin),dict(type="span",pin=self.pin)],
                   [dict(type="unattributed",pin=self.pin),dict(type="tagged",claim=self.claim)],
                   [self.source]*2,["VV","VF"],["-F","-F"],{"a/1":.5})

    def test_fixed_denominator(self):
        item=scored(*self.args)
        self.assertTrue(item["C"])
        self.assertFalse(item["Q"])
        s=summarize_rows([item])
        self.assertEqual((s["positions"],s["submitted"],s["tagged"]),(2,2,1))
        self.assertEqual(s["binding_tests"]["probe"]["counts"]["FP"],1)
        self.assertEqual(s["value_tests"]["probe"]["counts"]["FN"],1)
        self.assertEqual(s["value_tests"]["probe"]["counts"]["accepted_unknown"],1)
        self.assertEqual(s["chains"]["guarded"]["whole"],[0,0])
        self.assertEqual(s["chains"]["value"]["whole"],[0,1])

    def test_upstream_uncertainty_not_credit(self):
        _,case,answers,roles,refs,value,_,_=deepcopy(self.args)
        roles[0]=roles[1]
        item=scored("a",case,answers,roles,refs,value,["VV","VV"],{"a/0":0.1,"a/1":0.5})
        s=summarize_rows([item])
        self.assertEqual(s["chains"]["guarded"]["steps"],[0,2])
        self.assertEqual(s["chains"]["binding"]["steps"],[2,2])
        self.assertEqual(s["chains"]["binding"]["whole"],[1,1])
        self.assertEqual(s["chains"]["guarded"]["whole"],[0,1])
        self.assertEqual(summarize_rows([])["chains"]["value"]["whole"],[0,0])
