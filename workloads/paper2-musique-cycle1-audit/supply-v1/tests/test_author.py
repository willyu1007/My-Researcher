import json
from unittest import TestCase
from author import parse, find, years
from grounded import choose, section


class AuthorTests(TestCase):
    def setUp(self):
        self.p = {"title":"Lenza","category":"sports","id":"secret",
                  "pool":["Lenza earned badge in 2005.","In 2005, Lenza joined Port.","In 2010 Lenza joined Ink."]}
        self.entry = {"q":"Which team did Lenza join in the year of the badge?",
                      "bridge":"When did Lenza get a badge?",
                      "target":"What team did Lenza join in #1?",
                      "a":[1,"Lenza earned badge in 2005.","2005"],
                      "b":[2,"In 2005, Lenza joined Port.","Port","2005"],
                      "x":[3,"In 2010 Lenza joined Ink.","Ink","2010"],
                      "why":"Each value is linked to a distinct year. The badge identifies the first date."}

    def test_valid_or_skip(self):
        r=parse([self.p],json.dumps([self.entry]))
        self.assertEqual(r[0]["proof"]["x"]["year"][2:4],[3,7])
        r=parse([self.p],json.dumps([{"skip":"The chronology in the article is incomplete."}]))
        self.assertIn("skip",r[0])

    def test_broken_bindings(self):
        for k,v in (("q","Who joined Port?"),("bridge","When in 2005?"),
                    ("x",self.entry["b"]),("target","Who?"),("b",[1,self.p["pool"][0],"badge","2005"])):
            with self.assertRaises(ValueError):
                parse([self.p],json.dumps([dict(self.entry,**{k:v})]))
        self.assertEqual(years("outside 1499, 1500-1501, 1999, 2031"),{"1500","1501","1999"})
        with self.assertRaises(ValueError):
            find("twice twice","twice")

    def test_choose_drops_duplicates_and_out_of_scope_fields(self):
        source=dict(paras=["Heading"]+[x+" "*60 for x in ("a 1999","b 2000","c 2005")],
                    link="link",type="P54",questions=["discard"])
        slot=section(source)
        self.assertNotIn("questions",slot)
        chosen,_=choose([source,source,dict(source,link="second")])
        self.assertEqual(len(chosen),1)
