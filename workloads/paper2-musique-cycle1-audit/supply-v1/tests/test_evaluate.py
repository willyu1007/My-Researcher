from unittest import TestCase
from evaluate import guarded_chain, mask_claims, confusion, paired_rates


class TestEvaluation(TestCase):
    def test_propagation(self):
        self.assertEqual(guarded_chain(["A","B #1","C","D #1 #3"],[False,True,True,None]),
                         [False,False,True,False])
        self.assertEqual(guarded_chain(["A","B #1","C #2"],[None,True,False]),[None,None,False])

    def test_never_discards_unknowns(self):
        t=confusion([(True,True),(True,False),(True,None),(False,True),(False,None)])
        self.assertEqual(t["counts"],dict(TP=1,FP=1,TN=0,FN=1,accepted_unknown=1,rejected_unknown=1))
        self.assertEqual(t["negative_acceptance_interval"],[.5,1.0])
        self.assertEqual(t["accepted_negative_share_interval"],[1/3,2/3])
        t=confusion([(False,None)])
        self.assertIsNone(t["accepted_negative_share"])
        self.assertIsNone(t["negative_acceptance"])

    def test_claims_hide_source_persona_and_slots(self):
        raw={"k.0":[dict(type="claim",claim={"pins":{"value":["d07","body",0,1,"a"]},
                  "refs":[["d07","body",0,1,"a"]]}),dict(type="abstain")]}
        view={"id":"alias","steps":["A","B"]}
        idx={"alias":{"k":"k.0","names":{"p01":"d07"}}}
        c=mask_claims(view,idx,raw)
        self.assertEqual(c["claims"][0]["pins"]["value"][0],"p01")
        self.assertIsNone(c["claims"][1])
        self.assertEqual(set(c),{"id","claims"})
