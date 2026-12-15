from unittest import TestCase
import inspect
from pathlib import Path
from tempfile import TemporaryDirectory
import json
from swap_read import selections,anchors
from singletons import issue_check
from span_audit import point
from swap_frame import decks


class TestMatchedReader(TestCase):
    def setUp(self):
        self.cases={f"a.{n}":dict(id=f"a.{n}",question="A?",steps=["Year?","Job in #1?"],
                    pool={f"d{i}":dict(title="Z",body=f"Year 190{i} as mayor.") for i in range(5)}) for n in range(2)}
        self.chosen={k:["d2","d1","d3","d4"] for k in self.cases}
        def pair(i):
            return dict(a=dict(year=[f"d{i}","body",5,9,"190"+str(i)]),
                        b=dict(value=["d3","body",13,18,"mayor"]))
        self.families={"a":dict(requests=[pair(0),pair(1)])}
    def test_choices(self):
        self.assertEqual(selections(self.cases,self.chosen),self.chosen)
        self.chosen["a.1"].reverse()
        with self.assertRaises(ValueError):
            selections(self.cases,self.chosen)
    def test_authored(self):
        visible,raw=anchors(self.cases,self.families)
        self.assertEqual(visible,self.cases)
        self.assertEqual(raw["a.0"][0]["claim"]["pins"]["value"][0],"d0")
        self.families["a"]["requests"][1]["a"]["year"][-1]="1902"
        with self.assertRaises(ValueError):
            anchors(self.cases,self.families)
    def test_decks(self):
        with TemporaryDirectory() as tmp:
            base=Path(tmp)
            for name in ("protocol","private","checks"):
                (base/name).mkdir()
            for name in ("point","examiner"):
                (base/f"protocol/{name}.md").write_text(name)
            cases,raw=anchors(self.cases,self.families)
            point(base,"sb",cases,raw,"issue",packager=decks)
            issue_check(base,cases,raw,{"iris":1},"blind",packager=decks)
            for n in ("blind","point-sb"):
                self.assertEqual(len(list((base/"private"/n).glob("*/cases.json"))),2)
