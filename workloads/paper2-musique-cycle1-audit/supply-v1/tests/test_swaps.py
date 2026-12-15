from unittest import TestCase
from copy import deepcopy
from collections import Counter
import json
from swap_author import parse
from swap_frame import visible, decks
from public_sample import inspect_book


class TestSwap(TestCase):
    def setUp(self):
        self.doc=dict(id="a",title="Test",category="test",pool=["An award in 1982.",
                "Named coach in 1982.","Ceremony in 1990.","Named mentor in 1990.","Extra."])
        A=dict(q="Job at award?",bridge="Year of award?",a=[1,self.doc["pool"][0],"1982"],
               b=[2,self.doc["pool"][1],"coach","1982"])
        B=dict(q="Job at ceremony?",bridge="Year of ceremony?",a=[3,self.doc["pool"][2],"1990"],
               b=[4,self.doc["pool"][3],"mentor","1990"])
        self.fam=dict(target="Job taken in #1?",items=[A,B],why="Event determines job.")
        self.parse=lambda f:parse([self.doc],json.dumps([f]))[0]

    def test_leak(self):
        self.assertEqual(len(self.parse(self.fam)["requests"]),2)
        for text in ("1990","coach","Mentor"):
            d=deepcopy(self.fam)
            d["items"][0]["bridge"]+=" "+text
            with self.assertRaises(ValueError):
                self.parse(d)
        d=deepcopy(self.fam)
        d["items"][1]=d["items"][0]
        with self.assertRaises(ValueError):
            self.parse(d)

    def test_shared_pool(self):
        f=self.parse(self.fam)
        c,sel=visible({"a":self.doc},{"a":f})
        self.assertEqual(set(c),{"a.0","a.1"})
        self.assertEqual(c["a.0"]["pool"],c["a.1"]["pool"])
        self.assertEqual(sel["a.0"],sel["a.1"])
        self.assertEqual(len(sel["a.0"]),4)
        b,index=decks(c,1,8)
        self.assertEqual(len(b),2)
        inspect_book(c,b,index)

    def test_balanced_no_repeated_family(self):
        pool={f"x{j}.{t}":dict(id=f"x{j}.{t}",question="q",steps=["a","b #1"],
                    pool={"p01":dict(title="Title",body=str(j))}) for j in range(23) for t in range(j%3+1)}
        b,index=decks(pool,7,8)
        inspect_book(pool,b,index)
        self.assertEqual(len(b),6)
        self.assertLessEqual(max(map(len,b)),8)
