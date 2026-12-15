import unittest
import json
import registry
import controls


class Release(unittest.TestCase):
    def test_ledger_omits_text_and_retains_scope_cost_and_unknowns(self):
        from pathbook import page
        cases,meta,tasks,raw,books,probes=controls.construct()
        c=cases["transit"]
        s="p01,p02"
        plan=dict(bands={s:["1/2","2"]},count=1,request=[s],
                  atoms=[["1/2","1/2",[s]],["1/2","2",[s]],["2","2",[s]]])
        from decisions import one
        t="transit/2/"+s
        records={t:raw["transit/missing"]}
        detail=one(c,books["transit"],2,plan,records,{t:dict(votes="V-")})
        doc=page("Q01",c,plan,2,detail,records)
        self.assertNotIn("Kestrel",json.dumps(doc))
        self.assertNotIn("transit",json.dumps(doc))
        self.assertEqual(doc["candidates"][s]["pinned"],["p01"])
        self.assertEqual(doc["atoms"][0]["keys"],1)
        self.assertEqual(doc["atoms"][0]["unknown"],0)
        self.assertEqual(doc["candidates"][s]["grade"],False)
        outside=page("X01",c,plan,2,None,{})
        self.assertEqual(outside["atoms"][0]["unknown"],1)
        self.assertIsNone(outside["candidates"][s]["grade"])

    def test_unpinned_selections_do_not_create_new_votes(self):
        from pathbook import count_usage
        a=dict(band=["1/2","2"],pinned=["s"],shown=["s"],key=1,grade=True,blind=True)
        b=dict(band=["1/2","2"],key=None,grade=None,blind=None)
        docs=[dict(r=2,candidates={"s,y":a,"s,z":a,"a,b":b})]
        u=count_usage(docs)
        self.assertEqual(u["unused_pins"],2)
        self.assertEqual(u["unused_display"],2)
        self.assertEqual(u["groups_sharing_a_key"],1)
        self.assertEqual(u["sets_sharing_a_key"],2)
        self.assertEqual(u["known"],2)

    def test_standalone_replay_finds_corrupted_grade_certificate(self):
        from check_paths import verify_channel
        proof={"unavoidable":False,"possible":False,"avoid":{"x":True,"y":False},
               "attain":None,"triplet":None,"fixed_triplet":None}
        sets=[["x"],["x","y"],["y"]]
        self.assertTrue(verify_channel(sets,{"x":True},proof))
        proof["avoid"]["x"]=False
        with self.assertRaises(ValueError):
            verify_channel(sets,{"x":True},proof)

    def test_all_tie_sweep_at_endpoints_and_interior(self):
        from check_paths import winners
        from fractions import Fraction as Q
        lines={"a":(1,0),"b":(0,1),"c":(0,2)}
        self.assertEqual(winners(lines,2,Q(1)),{"a,c","b,c"})
        self.assertEqual(winners(lines,2,Q(1,2)),{"b,c"})
