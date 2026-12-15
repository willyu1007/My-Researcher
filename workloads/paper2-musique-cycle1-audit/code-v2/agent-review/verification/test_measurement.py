import unittest
import evidence_check as ec

def case():
    return dict(id="T",steps=["Rate?"],question="Rate?",pool={"p":dict(title="Z",body="Had 4%.")})
g=dict(pins=dict(subject=[["p","title",0,1,"Z"]],relation=[["p","body",0,3,"Had"]],
     scope=[],value=["p","body",4,6,"4%"]),refs=[["p","title",0,1,"Z"],["p","body",0,7,"Had 4%."]])
R=dict(id="T",tier="supported_only",steps=[dict(s="S",why="evidence",
            accepted=[g],incompatible=[],other_refs=[])])

class Evidence(unittest.TestCase):
    def test_independent_tier_and_range_validation(self):
        import copy
        self.assertEqual(ec.row(case(),R),("supported_only",(1,0,2,3)))
        bad=copy.deepcopy(R)
        bad["steps"][0]["accepted"][0]["pins"]["value"][2]=2
        with self.assertRaises(ValueError):ec.row(case(),bad)
        with self.assertRaises(ValueError):ec.row(case(),dict(R,tier="qualified"))
        with self.assertRaises(ValueError):ec.row(case(),dict(R,steps=[]))

    def test_independent_binary_counters_and_fixed_interval(self):
        tab=[45,0,1,2]
        self.assertAlmostEqual(ec.scores(tab)["kappa"],15/19)
        self.assertIsNone(ec.scores([10,0,0,0])["kappa"])
        self.assertEqual(ec.frame(0,0),([0,15],12))
        self.assertEqual(ec.frame(0,2)[0],[0,30])

    def test_occurrence_cut_controls(self):
        from copy import deepcopy
        x=deepcopy(g)
        x["refs"][1:]=[["p","body",0,2,"Ha"],["p","body",2,7,"d 4%."]]
        self.assertEqual(ec.flags(x,[g]),(False,True,False,True))
        self.assertEqual(ec.flags(g,[g]),(True,True,True,True))

    def test_count_from_raw_not_derived_tiers(self):
        raw={"T":R}
        key={"T":dict(stratum=0)}
        self.assertEqual(ec.confusions(raw,raw,key)["C"]["cells"],[0,0,0,1])
        self.assertEqual(ec.confusions(raw,raw,key)["Q"]["weighted"]["cells"],[103/24,0,0,0])
        self.assertTrue(ec.verify_counts([R],{"T":case()})["quotes"]==2)
        with self.assertRaises(ValueError):ec.verify_counts([R,R],{"T":case()})

    def test_designated_first_positions_count_literal_misses(self):
        import tries
        a,b=tries.unpack(case(),'put(1,S("Z report",B("p",T,"Had","4%",[T,"Had 4%."])))')
        self.assertEqual((a['pins'],a['pins_exact'],a['display'],a['display_exact'],a["bundle_steps_exact"]),(3,3,2,2,1))
        self.assertTrue(b)
        a,b=tries.unpack(case(),'put(1,S("Z report",B("p",T,"Had","7%",[T,"Had 4%."])))')
        self.assertEqual(a["bundle_steps_exact"],0)
        self.assertEqual(a["pins_exact"],2)
        self.assertFalse(b)

    def test_display_control_excludes_split_target_and_preserves_union(self):
        h=ec.reformat(case(),g,"split")
        self.assertNotEqual(h["refs"],g["refs"])
        self.assertTrue(ec.within(g["pins"]["value"],h["refs"]))
        self.assertEqual(ec.positions(g["refs"]),ec.positions(h["refs"]))
        self.assertEqual(ec.single(C=case(),sources=R,target=R,slack=0,mode="baseline"),
                         {"excerpt_original":[True],"extent":[True],"binding_original":[True],"binding_new":[True]})
