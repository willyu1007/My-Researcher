import json
import unittest
from reading import prepare, decode, order, prompt, restricted


class TestReading(unittest.TestCase):
    def setUp(self):
        self.c=dict(id="TOPSECRET",question="Who made the fob?",steps=["Which firm made the fob?","Who owns #1?"],
                    pool={f"d{i:02d}":dict(title=f"Bay {i}",body="Bay 7 made the fob. Bay 7 is owned by Z." if i==7 else "trees green.")
                          for i in range(1,8)})

    def test_budget_and_mask(self):
        d=prepare(self.c)
        self.assertEqual(len(d["selected"]),4)
        self.assertEqual(d["selected"][0],"d07")
        self.assertEqual(len(d["scores"]),7)
        self.assertNotIn("TOPSECRET",json.dumps(prompt(self.c,d)))
        self.assertEqual(order({"a":1,"b":2}),order({"b":3,"a":4}))

    def test_locators_repetition_and_abstain(self):
        plan=prepare(self.c)
        r=decode(self.c,plan,'\x60\x60\x60json\n[[1,"fob","made","Bay 7",""],null]\n\x60\x60\x60')
        self.assertEqual([s["type"] for s in r],["claim","abstain"])
        self.assertEqual(r[0]["claim"]["pins"]["value"],["d07","body",0,5,"Bay 7"])
        self.assertIn("value",r[0]["repeated"])

    def test_malformed_or_missing(self):
        plan=prepare(self.c)
        for bad in ("[]","not json",'{}','[null,null,null]'):
            self.assertEqual([s["type"] for s in decode(self.c,plan,bad)],["malformed"]*2)
        for a in ([1,"fob","made","Bay7",""],[False,"fob","made","Bay",""],
                  [99,"@title","made","Bay",""],[1,"fob","made","Bay","late"]):
            self.assertEqual(decode(self.c,plan,json.dumps([a,None]))[0]["type"],"invalid")

    def test_limits(self):
        self.assertFalse(restricted(self.c))
        self.c['pool'].update({str(k):v for k,v in zip(range(30),[dict(title="x",body="a")]*24)})
        with self.assertRaises(ValueError):
            prepare(self.c)
