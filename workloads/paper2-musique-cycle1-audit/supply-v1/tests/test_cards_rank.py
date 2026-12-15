from unittest import TestCase
from test_kopl_pairs import subject
from kopl_pairs import form
import card_rank as c


class Blind(TestCase):
    def test_matching(self):
        self.assertTrue(c.condition("The population is 2,891.","2891"))
        self.assertTrue(c.condition("date 2001-11-01","2001/11/1"))
        self.assertFalse(c.condition("at 12 kg","120 kg"))
        self.assertFalse(c.condition("number 912/3","912"))
        self.assertFalse(c.condition("the year 1870","1870/1/1"))
        self.assertFalse(c.condition("in 2001-11-01","2001"))
        self.assertTrue(c.condition("at 12 kg","12 kg"))
        self.assertFalse(c.condition("at 12 kg","12 cm"))

    def test_rank(self):
        scenes,_=form([subject(i) for i in range(1,3)])
        s,=scenes
        rows=c.apply(s)
        self.assertEqual(len(rows),4)
        for q in s["items"]:
            row=rows[q["key"]]
            for k,r in row["orders"].items():
                self.assertEqual(sorted(r),list(range(6)))
                if k in ("by_value","interleave","oracle"):
                    self.assertEqual(r[:2],[q["first"],q["last"]])
                if k=="breadth":
                    self.assertEqual(set(r[:2]),{0,3})
            self.assertEqual(row["short"]["number"]["n"],2)
        self.assertEqual(len({tuple(r["orders"]["blind"]) for r in rows.values()}),1)

    def test_no_hidden_identifiers(self):
        scenes,_=form([subject(i) for i in range(1,3)])
        s,=scenes
        q=s["items"][0]
        a=c.apply(s)[q["key"]]
        q["last"],q["other"]=q["other"],q["last"]
        b=c.apply(s)[q["key"]]
        for k in b["orders"]:
            self.assertEqual(a["orders"][k]==b["orders"][k],k!="oracle")
        self.assertEqual(a["short"],b["short"])
