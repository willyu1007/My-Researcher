import unittest
import registry
import shared


class Bounds(unittest.TestCase):
    def test_gaps_ties_and_reused_labels(self):
        from decisions import certify
        fixed={"p":True,"n":False}
        got=certify([["p"],["x"],["p"]],fixed)
        self.assertTrue(got["possible"])
        self.assertFalse(got["unavoidable"])
        self.assertEqual(got["triplet"],(0,1,2))
        self.assertFalse(got["attain"]["x"])
        self.assertTrue(got["avoid"]["x"])
        for rows in ([["x"],["x"],["p"]],[["p"],["x","p"],["p"]]):
            self.assertFalse(certify(rows,fixed)["possible"])
        self.assertTrue(certify([["p"],["n"],["p"]],fixed)["unavoidable"])
        with self.assertRaises(ValueError):
            certify([["x"],["n"],["x"]],fixed)

    def test_availability_is_not_an_event_bound(self):
        import decisions as d
        atoms=[(0,0,["a"]),(1,1,["b"]),(2,2,["c"])]
        rows={"atoms":atoms,"bands":{x:(i,i) for i,x in enumerate("abc")}}
        seen={"a":dict(exact=True,semantic=True,key="plus"),
              "b":dict(exact=False,semantic=True,key="minus"),
              "c":dict(exact=True,semantic=True,key="plus")}
        outcome=d.channels(rows,dict.fromkeys("abc",True),seen)
        self.assertTrue(outcome["exact"]["unavoidable"])
        self.assertFalse(outcome["semantic"]["possible"])
        self.assertFalse(outcome["material"]["possible"])
        seen.pop("b")
        o=d.channels(rows,dict.fromkeys("abc",True),seen)
        self.assertEqual(o["semantic"]["known"],"+?+")
        self.assertFalse(o["semantic"]["unavoidable"])
        self.assertTrue(o["semantic"]["possible"])
        seen["a"]["exact"]=False
        with self.assertRaises(ValueError):
            d.channels(rows,dict.fromkeys("abc",True),seen)

    def test_draft_preserves_selected_sets_and_does_not_impute_the_unread(self):
        from decisions import one
        import controls
        c,book,_=controls.transit()
        _,_,_,records,_,_=controls.construct()
        k="transit"
        plan=dict(bands={"p01,p02":(0,1)},atoms=[(0,0,["p01,p02"])],request=["p01,p02"])
        task="transit/2/p01,p02"
        r=one(c,book,2,plan,{task:records["transit/repeat_valid"]},{task:dict(votes="VV")})
        self.assertTrue(r["channels"]["material"]["known"]=="+")
        self.assertTrue(r["channels"]["exact"]["known"]=="-")
        self.assertTrue(r["channels"]["semantic"]["known"]=="+")
        self.assertEqual(r["seen"]["p01,p02"]["marks"][1],["unmatched"])
        self.assertEqual(r["seen"]["p01,p02"]["states"],"SS")
        r=one(c,book,2,dict(plan,request=[]),{}, {})
        self.assertEqual(r["channels"]["semantic"]["known"],"?")
        self.assertEqual(r["channels"]["exact"]["known"],"?")

    def test_summary_separates_unknowns_and_does_not_discard_abstentions(self):
        from decisions import summarize, one
        import controls
        ca,_,_,raw,books,_=controls.construct()
        c=ca["transit"]
        t="transit/2/p01,p02"
        path=dict(bands={"p01,p02":(0,1)},atoms=[(0,0,["p01,p02"])],request=["p01,p02"])
        result=one(c,books["transit"],2,path,{t:raw["transit/missing"]},{t:dict(votes="V-")})
        a=summarize([result])
        self.assertEqual(a["groups"],2)
        self.assertEqual(a["assertions"],1)
        self.assertEqual(a["outcomes"],{"fail/fail":1})
        self.assertEqual(a["paths"]["semantic"],{"impossible":1})

    def test_all_source_structures_have_explicit_denominators(self):
        import decisions as d
        p=dict(count=9,bands={"a":(0,0),"b":(0,1)},request=["b"],
               atoms=[(0,0,["a","b"]),(0,1,["b"]),(1,1,["b"])],probes=3)
        r=d.structure([p])
        self.assertEqual((r["sets"],r["active"],r["ties"],r["singleton_only"],
                          r["plans"],r["cells"]),(9,2,1,1,1,3))
        self.assertEqual(r["constant"],0)
