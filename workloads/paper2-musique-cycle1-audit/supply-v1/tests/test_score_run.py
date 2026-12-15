from unittest import TestCase
from score_run import details, summary, sample


class TestRead(TestCase):
    def test_upstream_gate(self):
        r=details([.1,.9,.9,.2,.95,.85])
        self.assertEqual([x["down"] for x in r],[False,False,True,False,True,True])
        x=summary({"a":[r,r]})
        self.assertEqual(x["pooled"]["local"]["counts"]["FP"],6)
        self.assertEqual(x["pooled"]["down"]["counts"]["FN"],4)
        self.assertEqual(x["both_languages_perfect"],{"local":0,"down":0})
        with self.assertRaises(ValueError):
            details([0]*5)

    def test_semantic_subsample(self):
        def rows(k):
            return [dict(player=k,year=2000+j,ab=112+j,po=j,team="T1",b=j,f=j,position="SS")
                    for j in range(3)]
        ss={f"s{i}":rows(f"s{i}") for i in range(120)}
        c,raw,t=sample(ss)
        self.assertEqual(len(c),48)
        self.assertEqual(len(set(t)),48)
        self.assertEqual(sum(sum(r["intended"]) for r in t.values()),36)
        self.assertEqual(sum(x["split"]=="train" for x in t.values()),0)
