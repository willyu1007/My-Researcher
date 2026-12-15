from copy import deepcopy
import unittest

from test_measurement import g

class Attrition(unittest.TestCase):
    def test_frame_exclusion_is_direct_and_ordered(self):
        from meaning import exposure
        data={a:dict(s=int(a in "de"),steps=b,source=list(c),prior=d)
              for a,b,c,d in [("a",[1,2],"xy",False),("b",[2,3],"y",False),
                ("c",[3,4],"z",False),("d",[5],"x",False),("e",[6],"t",True)]}
        samples={"a"}
        table=exposure(data,samples)
        self.assertEqual(table["all"],dict(frame=5,seen=1,direct_step=1,
                unused_steps=3,no_old_or_new_material=1,prior_source=1,new_source=1,both_sources=0))
        self.assertEqual(table["other"]["unused_steps"],2)
        with self.assertRaises(ValueError):exposure(data,{"a","f"})

    def test_nearest_reference_never_pools_across_options(self):
        from meaning import contrast
        a,b=deepcopy(g),deepcopy(g)
        a["pins"]["scope"]=deepcopy(a["pins"]["subject"])
        b["pins"]["relation"][0][-1]="Has"
        self.assertEqual(contrast(g,[a,b]),("same_position","relation"))
        self.assertEqual(contrast(g,[b,a]),("same_position","relation"))
        self.assertEqual(contrast(g,[b,a,g]),("exact","none"))
        c=deepcopy(g)
        c["pins"]["value"]=["p","body",9,11,"4%"]
        self.assertEqual(contrast(g,[c]),("same_literal_other_position","value"))
        c["pins"]["value"][-1]="5%"
        self.assertEqual(contrast(g,[c]),("different_literal","value"))

    def test_readout_key_counts_only_same_context(self):
        from meaning import group_keys
        records={"a":[(1,2),(1,2)],"b":[(1,2),None],"c":[None,None],"d":[(1,2),(1,3)]}
        self.assertEqual(group_keys(records),dict(contexts=4,comparable=2,
            same=1,different=1,unavailable=2,valid_drafts=5,distinct_within_context=4))
        with self.assertRaises(ValueError):group_keys({"a":[(1,2)]})
