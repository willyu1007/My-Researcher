from unittest import TestCase
from collections import Counter
from year_words import (tokens,conditions,atoms,training,active,roster,bind,structure,
                        question,realize)
from year_form import parse_offer,interpret,answer
from copy import deepcopy


class TestYearLanguage(TestCase):
    def test_quartets(self):
        self.assertEqual(set(conditions()),{-2,-1,1,2})
        self.assertEqual(len({tuple(sorted(tokens(v))) for v in conditions().values()}),1)
        examples=training()
        self.assertEqual({i[0] for i in examples},{1,2,3,4,5})
        self.assertEqual(len(examples),len({g[1] for g in examples}))
        self.assertTrue(not set(conditions().values())&{i[1] for i in examples})
        all_words=roster(examples)
        a,b=conditions()[-2],conditions()[1]
        self.assertEqual(active(a,-1,all_words,ablate=True),active(b,-1,all_words,ablate=True))
        self.assertNotEqual(active(a,-1,all_words),active(b,-1,all_words))
        self.assertFalse(active(a,-1,all_words)&active(a,1,all_words))

    def test_assignment(self):
        rows=[dict(y=2000+i,text="Label "+str(i),raw="dummy") for i in range(6)]
        d=dict(i=35,title="Z",field="Name",year=0,col=2,rows=rows)
        config=bind("nq",d)
        self.assertIn(config["anchor"],(2,3))
        self.assertEqual(sorted(config["order"]),list(range(6)))
        self.assertEqual(config,bind("nq",d))
        self.assertEqual(len(structure(d,config)["adjacent"]),4)
        for delta,w in conditions().items():
            q=question(d,config,w)
            self.assertIn(w,q["steps"][1])
            self.assertNotIn(d["rows"][config["anchor"]+delta]["text"],q["steps"][0])
            result=realize(d,config,[delta,-delta])
            self.assertEqual(result[:3],[config["anchor"],config["anchor"]+delta,config["anchor"]-delta])
        with self.assertRaises(ValueError):
            realize(d,config,[1,1])
        with self.assertRaises(ValueError):
            bind("tab",dict(d,rows=rows[:4]))

    def test_checks(self):
        q=[conditions()[j] for j in (-2,-1,1,2)]
        c={"bound1":q,"bound2":{"skip":"No further variants."},"free1":list(reversed(q)),
           "free2":{"skip":"Unable to make another."}}
        self.assertEqual(parse_offer(c),c)
        broken=deepcopy(c)
        broken["bound1"][0]+=" more"
        with self.assertRaises(ValueError):
            parse_offer(broken)
        self.assertEqual(interpret(["?","+2","-1"],3),["?","+2","-1"])
        with self.assertRaises(ValueError):
            interpret(["1",2],2)
        self.assertEqual(answer({"a":["1991","France"],"b":["1992","Wales"]},0,1,
                                ["a","1991","b","Wales","a","France"]),
                         ["a","1991","b","Wales","a","France"])
        with self.assertRaises(ValueError):
            answer({"a":["1991","France"],"b":["1992","Wales"]},0,1,
                   ["a","1990","b","Wales","a","France"])
