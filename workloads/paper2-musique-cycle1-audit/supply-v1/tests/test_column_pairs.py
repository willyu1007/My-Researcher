from unittest import TestCase
from copy import deepcopy
from itertools import product
from collections import Counter

import column_pairs as cp
import column_scores as cs
import column_audit as ca


def toy(i=0,a=1,question="Which TOWN in the Blue category?"):
    return dict(question=question,
                table=dict(id="X",header=["Category","Town","Province","Weight"],
                           rows=[["Blue","Honey","Snow","5"],["Orange","River","Meadow","6"]],
                           types=["text"]*3+["real"]),
                sql=dict(sel=a,agg=0,conds=dict(column_index=[0],operator_index=[0],
                                               condition=[("BLUE"," Orange ")[i]])))


class Column(TestCase):
    def test_projection(self):
        t=toy()
        z=cp.target(t)
        self.assertEqual(z,(0,1,0))
        self.assertEqual(cp.candidates(t,z),[(2,1)])
        self.assertEqual(ca.rebuild(t),(z,[(2,1)]))
        for way in range(8):
            v=deepcopy(t)
            b,s=v["table"],v["sql"]
            if way==0:b["rows"][1][0]=" BLUE "
            elif way==1:b["header"][3]="Town"
            elif way==2:b["rows"][1][2]=" honey "
            elif way==3:b["rows"][1][2]="?"
            elif way==4:s["agg"]=1
            elif way==5:s["conds"]["operator_index"]=[1]
            elif way==6:b["rows"][1].pop()
            else:s["sel"]=0
            req=cp.target(v)
            self.assertEqual(cp.candidates(v,req),[])
            self.assertEqual(ca.rebuild(v),(req,[]))

    def test_filter_and_reuse(self):
        rows=[toy(), toy(question="Which town  in the BLUE category?"),
              toy(1,1,"Town, Orange"),toy(0,2,"Which province in blue?"),toy(1,2,"Orange province?")]
        chosen,totals=cp.take(rows)
        self.assertEqual(len(chosen),1)
        self.assertEqual(totals["corners"][4],1)
        self.assertEqual(totals["counts"]["qualified_grid"]["questions"],4)
        self.assertEqual(totals["counts"]["selected"]["rows"],1)

    def test_worlds(self):
        data=cp.worlds(toy(),4,(0,1,0),(2,1))
        self.assertEqual(len(data),4)
        self.assertEqual([k["value"] for _,k in data],["Honey","River","Snow","Meadow"])
        self.assertEqual(len({ca.mask(o["input"],True,True) for o,k in data}),1)
        for o,k in data:
            d=o["input"]["records"]
            self.assertEqual(Counter(cs.measure(d,k["ref"],list(p))[0] for p in product(d,repeat=2)),
                             dict(exact=1,condition=1,property=2,link=4,type=28))
            for method in ["fraction","literal","unique"]:
                self.assertEqual(ca.policy(o["input"],method)[0],k["ref"])
            self.assertEqual(cs.measure(d,k["ref"],None)[0],"abstain")
            self.assertEqual(cs.measure(d,k["ref"],["r0","r2"])[0],"unknown")
            self.assertEqual(cs.measure(d,k["ref"],1)[0],"shape")
        entries,keys=map(list,zip(*data,strict=True))
        submissions={k["id"]:k["ref"] for k in keys}
        self.assertEqual(cs.score(entries,keys,submissions)["paired"]["exact_all"],1)
        submissions.pop(keys[2]["id"])
        self.assertEqual(cs.score(entries,keys,submissions)["paired"]["exact_all"],0)
        with self.assertRaises(ValueError): cs.score(entries,keys,{"bad":None})
        with self.assertRaises(ValueError): cs.score(entries[:-1],keys[:-1],{})

    def test_cues(self):
        self.assertFalse(ca.appears("in bluetown", "blue"))
        self.assertTrue(ca.appears("in BLUE!", "blue"))
        t=toy(question="Blue or orange? Town or Province?")
        data=cp.worlds(t,4,(0,1,0),(2,1))
        o,k=data[0]
        self.assertIsNone(ca.policy(o["input"],"unique")[0])
        self.assertEqual(ca.policy(o["input"],"literal")[1],(True,True))

    def test_cross_check(self):
        t=toy()
        chosen,m=cp.take([t])
        worlds=cp.worlds(t,0,(0,1,0),(2,1))
        check=ca.audit(chosen,[worlds])
        self.assertEqual(check["positions"],144)
        self.assertEqual(check["policies"]["literal"]["all"],1)
        self.assertEqual(check["policies"]["first"]["all"],0)
        worlds[3][0]["input"]["question"]="different"
        with self.assertRaises(ValueError): ca.audit(chosen,[worlds])

    def test_round_trip_private_records(self):
        import json
        for pair in cp.worlds(toy(),4,(0,1,0),(2,1)):
            for row in pair:
                self.assertEqual(row,json.loads(json.dumps(row)))
