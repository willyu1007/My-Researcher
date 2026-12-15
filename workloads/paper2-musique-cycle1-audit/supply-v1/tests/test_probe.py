from unittest import TestCase
from test_families import kit
from probe import fit, predict, synthetic, summary, natural
from worlds import build_world
from copy import deepcopy
import math


class ProbeTest(TestCase):
    def test_training_fold_only_and_threshold(self):
        data={"f01.1":{"kit":kit(),"split":"train"},"f07.5":{"kit":kit(),"split":"stress"}}
        rows=list(synthetic(data))
        self.assertEqual(len(rows),3*24*12)
        m=fit(rows)
        self.assertEqual(m["examples"],24*12)
        before=[predict(m,row["x"]) for row in rows]
        for r in rows:
            if r["split"]!="train":
                r["y"]=not r["y"]
        self.assertEqual(m,fit(rows))
        self.assertTrue(all(0<=s<=1 for s in before))
        b=summary(rows,before)
        self.assertEqual(b["train"]["joint"]["total"],24*12)
        self.assertEqual(b["train"]["grammars"],1)

    def test_public_scores_are_blind_to_target(self):
        w=build_world(kit(),0)
        cases={"x":w["case"]}
        raw={"x":[dict(type="claim",claim=w["trials"][0]["claim"]),dict(type="invalid")]}
        self.assertEqual(list(natural(cases,raw))[0][0],"x/0")
        self.assertEqual(len(list(natural(cases,raw))),1)

    def test_empty_or_constant_training_data(self):
        with self.assertRaises(ValueError):
            fit([])
        with self.assertRaises(ValueError):
            fit([dict(split="train",x=dict(a=1),y=False,family="f01.1")])
