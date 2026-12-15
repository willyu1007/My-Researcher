from unittest import TestCase
from families import validate, render


def kit():
    return {"a":["Veq","Jiv","Etz","Opu"],"s":["Yune","Lume","Pear","Miri"],
            "c":["Junov","Tomek","Ruby","Inor"],"v":["Nolu","Adur","Tico","Gern"],
            "q":"Which surface did {s} choose where {a} happened?",
            "one":"Where was {a} held?","two":"What did {s} choose at #1?",
            "link":"{a} [was held in] {c}.",
            "fact":"At {c}, {s} [chose] {v}.",
            "alt":"{v} [was selected by] {s} in {c}.",
            "no":"In {c}, {s} [did not choose] {v}.",
            "foil":"At {c}, {s} [sold] {v}."}


class TemplateTests(TestCase):
    def test_typed_kit(self):
        k=kit()
        validate(k)
        r=render(k["alt"],dict(s="Miri",c="Café",v="🥖"))
        self.assertEqual(r["text"],"🥖 was selected by Miri in Café.")
        for role,literal in [("s","Miri"),("v","🥖"),("r","was selected by"),("c","Café")]:
            l,u=r[role]
            self.assertEqual(r["text"][l:u],literal)

    def test_bad_templates(self):
        for name,bad in (("alt","{v} is in {c}"),("one","What is {a} {v}?"),
                         ("foil",kit()["fact"]),("two","{s} in #2?"),("v",["X"]*4)):
            with self.assertRaises(ValueError):
                validate(dict(kit(),**{name:bad}))
