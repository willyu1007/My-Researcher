from copy import deepcopy
from unittest import TestCase
import kopl as k
import kopl_pairs as p
from test_kopl import ask,data


def subject(i,edit=True):
    x=k.Index(data()).resolve(i,ask())
    x["entity"]=str(i)
    x["first"]["entity"]="Site "+str(i)
    x["first"]["match"]=["name","Producer "+str(i)]
    x["question"]="Which year did producer "+str(i)+(" make 11 kg?" if edit else " make eleven kg?")
    return x


class TestPair(TestCase):
    def test_surfaces(self):
        for q in ("11/2018","2018-11","11A","x11","-11","11.8","211","11,799","1,11","1.11","11/4"):
            self.assertNotIn(11,[x[0] for x in p.numerals(q)])
        line="12,456.50, or 234? In 11."
        self.assertEqual([z[0] for z in p.numerals(line)],[12456.50,234,11])
        self.assertEqual(p.replace("Over 10,222.0 km",10222,3009)[0],"Over 3,009 km")
        with self.assertRaises(k.Drop):
            p.replace("11, 11 or 17",11,17)
        with self.assertRaises(k.Drop):
            p.replace("11 or 17",11,17)

    def test_pairing(self):
        offers=[subject(i,i%3!=0) for i in range(1,10)]
        z,flow=p.form(offers)
        self.assertEqual((len(z),flow["edits"],flow["complete"]),(5,6,3))
        self.assertEqual(sorted(a["id"] for bundle in z for a in bundle["people"]),list(range(1,10)))
        for s in z:
            self.assertEqual(len(s["cards"]),3*len(s["people"]))
            for q in s["items"]:
                self.assertTrue(p.validate(s,q))
                with self.assertRaises(ValueError):
                    p.validate(s,dict(q,last=q["other"]))
                if q["swap"]:
                    self.assertIn("17 kg",q["question"])
        copy=deepcopy(offers)
        copy[0]["question"]=copy[1]["question"]
        self.assertRaises(ValueError,p.form,copy)
