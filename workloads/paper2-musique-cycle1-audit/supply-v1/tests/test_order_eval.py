from unittest import TestCase
import itertools

import year_words as w
import order_eval as e


class OrderEval(TestCase):
    def test_order_and_lists(self):
        same=[w.DELTAS]*4
        x=e.measures(same)
        self.assertEqual((x["hit2"],x["hit4"],x["bits"]),(1,3,0))
        ranks=[w.DELTAS[j:]+w.DELTAS[:j] for j in range(4)]
        y=e.measures(ranks)
        self.assertEqual((y["bits"],y["set2"],y["set4"],y["hit2"],y["hit4"]),(2,2,2,4,4))
        self.assertEqual(y["limit"],2.)
        self.assertAlmostEqual(y["limit4"],2-__import__("math").log2(3))
        for perm in itertools.permutations(w.DELTAS):
            z=e.measures([perm]*4)
            self.assertEqual(z,x)
        with self.assertRaises(ValueError):
            e.measures([(1,2,3,4)]*4)

    def test_bag(self):
        ph=list(w.conditions().values())
        self.assertEqual(len(set(map(e.bag,ph))),1)
        labels=e.interpret(list(zip(w.DELTAS,w.DELTAS)))
        self.assertEqual(labels["resolved"],4)
        self.assertTrue(labels["matched"])
        flags=e.interpret([(None,-2),(-1,1),(1,1),(-2,-2)])
        self.assertEqual((flags["resolved"],flags["wrong"],flags["open"]),(2,1,2))
        self.assertFalse(flags["matched"])
        self.assertEqual(e.meanings([w.DELTAS[j:]+w.DELTAS[:j] for j in range(4)],[(-2,None),(-1,1),(1,1),(2,2)],1),(2,4))

    def test_four_candidates(self):
        readings=tuple(zip(w.DELTAS,w.DELTAS))
        uniform=[[.25]*4]*4
        oracle=[[float(i==j) for j in range(4)] for i in range(4)]
        for s in itertools.permutations(w.DELTAS):
            r,a=e.rank(uniform,s,readings)
            self.assertEqual(a["hit2"],1)
            self.assertEqual((a["fn"],a["fp"],a["tie2"],a["tie4"]),(4,0,4,4))
            self.assertEqual(a["margin"],0)
            _,b=e.rank(oracle,s,readings)
            self.assertEqual((b["hit2"],b["tp"],b["fp"],b["fn"]),(4,4,0,0))
            self.assertEqual(b["margin"],1)
            self.assertEqual(b["all2"],1)
            c=e.summary([(a,1),(b,1)])
            self.assertEqual(c["pages"],2)
            self.assertEqual(c["total"]["hit4"],7)
            self.assertEqual(c["hit2"],5/8)
            self.assertEqual(c["prefix2"],13/16)
            self.assertLess(c["pooled"],c["mean"]["limit"])

    def test_locations(self):
        data={"col":1,"year":0,"rows":[dict(y=1998+i,text=str(i),
           raw=f"<Tr><Td>{1998+i}</Td><Td>{i}</Td></Tr>") for i in range(6)]}
        cfg=dict(anchor=2,order=[1,4,5,2,0,3])
        self.assertEqual(e.verify_words(data,cfg),(-1,2,-2,1))
        data["rows"][0]["text"]="9"
        with self.assertRaises(ValueError):
            e.verify_words(data,cfg)
