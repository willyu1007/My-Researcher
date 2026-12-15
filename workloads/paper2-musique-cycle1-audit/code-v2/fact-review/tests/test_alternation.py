import unittest


class Certificates(unittest.TestCase):
    def test_cheapest_edit_and_rejected_input(self):
        from alternation import edits
        rows=[[1],[1,2],[2],[2,3],[3]]
        result=edits(rows,{1:False,2:True,3:True},{1:4,2:3,3:5})
        self.assertEqual(result["cost"],7)
        self.assertEqual(result["keys"],[1,2])
        self.assertEqual(result["sites"],[0,2,4])
        self.assertIsNone(edits(rows,{1:False},{1:None}))
        self.assertEqual(edits(rows,{},{} )["cost"],0)
        self.assertIsNone(edits([[1],[1,2],[2]],{},{}))
        with self.assertRaises(ValueError):
            edits([[1],[2],[1]],{}, {})
        with self.assertRaises(ValueError):
            edits(rows,{1:True},{1:-1})
        with self.assertRaises(ValueError):
            edits(rows,{},{},"++")

    def test_positive_certificate_retains_entire_tied_sites(self):
        from alternation import retain_true
        known={1:True,2:True,3:False,4:True}
        cost={1:1,2:4,3:2,4:8}
        a=retain_true([[1,2],[3],[4]],known,cost)
        self.assertEqual(a["cost"],15)
        self.assertEqual(a["keys"],[1,2,3,4])
        b=retain_true([[1,2],[1],[3],[4]],known,cost)
        self.assertEqual(b["cost"],11)
        self.assertIsNone(retain_true([[1,2],[3],[4]],known,cost|{2:None}))
        self.assertIsNone(retain_true([[1,2],[3],[4]],{1:True},{1:0}))

    def test_blocking_uses_an_interval_once(self):
        from alternation import retain_false
        rows=[["a"],["x"],["x","y"],["y"],["b"]]
        self.assertEqual(retain_false(rows,{"x":True,"y":True},{"x":4,"y":2})["cost"],6)
        self.assertIsNone(retain_false(rows,{"x":True},{"x":1}))
        result=retain_false([[0],[0],[0],[1]],{}, {})
        self.assertEqual((result["cost"], result["keys"]),(0,[]))
        self.assertEqual(retain_false([[1],[2],[3]],{2:True},{2:10})["keys"],[2])
        r=retain_false([[1],[2],[3],[4],[5]],{i:False for i in range(1,6)},
                       {1:1,2:1,3:10,4:1,5:2})
        self.assertEqual(r["cost"],4)
        self.assertEqual(len(r["keys"]),3)
        self.assertEqual(retain_false([],{}, {})["cost"],0)

    def test_subsets_and_edit_families(self):
        from enumerate_costs import oracle, compare
        rows=[[0],[1],[2]]
        f=oracle(rows,"+-+")
        self.assertEqual(f[0],{(1,0,1)})
        self.assertEqual(len(f[1]),7)
        self.assertEqual(compare(rows,{0:True,1:True,2:True},{0:2,1:3,2:5},"+-+",f),
                         (3,None,3))
        self.assertEqual(compare(rows,{},{},"+-+",f),(0,None,None))
        self.assertEqual(compare(rows,{0:True,1:False,2:True},{0:3,1:1,2:2},"+-+",f),
                         (0,6,None))

    def test_paid_and_visible_cost_transfer(self):
        from path_costs import record
        item = dict(id="Q01",r=4,atoms=[[0,0,["A"]],[0,1,["B"]],[1,1,["C"]]],
                    views={"A":{"guarded":False,"forced":True},"B":{"guarded":True,"forced":False}},
                    certificate={"distance":None})
        result=record(item)
        self.assertEqual(result["all"]["cost"],1)
        self.assertEqual(result["semantic"]["cost"],0)
        self.assertEqual(result["semantic"]["keys"],["A"])
        self.assertEqual(result["minimum_sets"],[["A"],["B"]])
        self.assertEqual(result["mechanical_only"],True)
