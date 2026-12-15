from collections import Counter
from itertools import combinations,combinations_with_replacement
import unittest
import review_plan as r


def exhaustive(rows,cap):
    for size in range(len(rows)+1):
        for left in combinations(rows,len(rows)-size):
            if all(sum(bool(q>>i&1) for q in left)<=cap for i in range(8)):
                return size


class Planner(unittest.TestCase):
    def test_equal_marginal_examples(self):
        a=r.plan({"11111111":10,"00000000":90})
        b=r.plan({**{format(1<<i,"08b"):10 for i in range(8)},"00000000":20})
        self.assertEqual(a["potential"],b["potential"])
        for z,n in [(a,5),(b,40)]:
            self.assertEqual((z["lower"],z["upper"],z["cap"]),(n,n,5))
            self.assertTrue(z["certified_minimum"])
            self.assertEqual(z["remaining"],[5]*8)
    def test_floor(self):
        d=r.plan({"01101000":28})
        self.assertEqual(d["upper"],27)
        self.assertEqual(d["cover"],{"01101000":27})
        self.assertEqual(d["remaining"],[0,1,1,0,1,0,0,0])
        self.assertEqual(r.plan({"11111111":10**15})["upper"],95*10**13)
    def test_all_or_none(self):
        for value in ("00000000","00000001","11111111"):
            self.assertEqual(r.plan({value:12},"1")["upper"],0)
            self.assertEqual(r.plan({value:12},"0")["lower"],12*int("1" in value))
    def test_reject(self):
        for h in [{},{"1101":1},{"11111111":0},{"00000000":1.5},{"11111110":-1},
                  {"00000000":True},{0:1},{"OOOOOOOO":1},[("00000000",1)]]:
            with self.assertRaises(ValueError):r.plan(h)
        for w in [True,0.05,"5/0","22/20","-1/20","NaN"," 1/5 ",".05"]:
            with self.assertRaises(ValueError):r.plan({"11111111":1},w)
        for s in ['{"00000000":1,"00000000":2}','{"11111110":1.1}']:
            with self.assertRaises(ValueError):r.plan(r.parse(s))
    def test_small_frames_by_direct_enumeration(self):
        loose=0
        for rows in combinations_with_replacement(range(8),5):
            h=dict(Counter(f"{x:08b}" for x in rows))
            for cap in (1,2):
                a=r.plan(h,f"{cap}/5")
                b=exhaustive(rows,cap)
                self.assertLessEqual(a["lower"],b)
                self.assertGreaterEqual(a["upper"],b)
                self.assertEqual(sum(a["cover"].values()),a["upper"])
                self.assertEqual(a["certified_minimum"],a["lower"]==a["upper"])
                for key,val in a["cover"].items():
                    self.assertTrue(0<val<=h[key])
                for j in range(8):
                    n=sum(v-a["cover"].get(k,0) for k,v in h.items() if k[j]=="1")
                    self.assertEqual(n,a["remaining"][j])
                    self.assertLessEqual(n,cap)
                loose+=not a["certified_minimum"]
        self.assertGreater(loose,0)
    def test_order_is_immaterial(self):
        h={"00110110":2,"00000000":11,"11110000":3,"01010101":9}
        self.assertEqual(r.plan(h),r.plan(dict(reversed(list(h.items())))))
