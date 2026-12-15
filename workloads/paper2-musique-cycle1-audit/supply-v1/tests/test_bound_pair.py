from unittest import TestCase
from itertools import product
from collections import Counter
from bound_pair import evaluate, report, MISSING, parse
from ledger_export import build
from test_places import town,join


def demo():
    display=join(town(1,"Tree town",100),town(2,"Reed city",400))[0][0]
    q=dict(a="w01",j=0,text="I have Cane town and 2016. Need Rose city in 2019.",
           t=dict(places=["Cane town","Rose city"],years=["2016","2019"],want=["Rose city","2019"]))
    return list(build([display],[q]))


class BoundRecord(TestCase):
    def test_cases(self):
        rows=demo()
        self.assertEqual(len(rows),8)
        a,k=rows[0]
        self.assertEqual(set(a),{"id","input"})
        self.assertEqual(set(a["input"]),{"instruction","state","question","records"})
        self.assertNotIn("Cane",a["input"]["question"])
        self.assertEqual(k["display"],0)
        self.assertEqual(set(a["input"]["records"]),{f"r{i}" for i in range(1,7)})
        for frame,key in rows:
            values=frame["input"]["records"]
            tests=Counter(evaluate(values,key["ref"],list(pair))[0] for pair in product(values,repeat=2))
            self.assertEqual(tests,dict(exact=1,condition=1,subject=2,link=4,type=28))
            for invalid,kind in [(None,"abstain"),(MISSING,"absent"),(True,"shape"),
                                 (["r3","r11"],"unknown"),(["r1","r1",13],"shape")]:
                self.assertEqual(evaluate(values,key["ref"],invalid)[0],kind)
            self.assertEqual(evaluate(values,key["ref"],key["ref"]),( "exact",1,key["value"]))

    def test_cases_together(self):
        rows=demo()
        entries=[d for d,k in rows]
        keys=[k for d,k in rows]
        answers={k["id"]:k["ref"] for k in keys}
        self.assertEqual(report(entries,keys,answers)["matched"]["exact_both"],4)
        self.assertEqual(report(entries,keys,{})["original"]["absent"],4)
        self.assertEqual(report(entries,keys,answers)["swapped"]["credit_sum"],4)
        truths={k["z"]:k["ref"] for k in keys if not k["flip"]}
        never={k["id"]:truths[k["z"]] for k in keys}
        r=report(entries,keys,never)
        self.assertEqual(r["matched"]["exact_both"],0)
        self.assertEqual(r["swapped"]["link"],4)
        with self.assertRaises(ValueError): report(entries,keys,{"unknown":None})
        with self.assertRaises(ValueError): report(entries,keys+keys,answers)

    def test_parse(self):
        item='{"id":"a","choice":["r2","r1"]}'
        self.assertEqual(parse([item]),{"a":["r2","r1"]})
        with self.assertRaises(ValueError): parse([item,item])
        with self.assertRaises(ValueError): parse(['{"id":"a","id":"b","choice":null}'])
        with self.assertRaises(ValueError): parse(['{"id":"a","choice":NaN}'])
