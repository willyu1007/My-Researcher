import unittest
from copy import deepcopy
from test_measurement import R

class HandOff(unittest.TestCase):
    def test_swap_and_vote_order_are_checked_against_received_bundles(self):
        from delivery import check_display
        rec={z:{"T":dict(R,marker=z)} for z in "abj"}
        rec["a"]["T"]=deepcopy(rec["a"]["T"])
        rec["a"]["T"]["steps"][0]["incompatible"].extend([{}])
        item=dict(id="T",record=R,why="verified",verdict="VLX")
        pair=dict(id="T",self=rec["j"]["T"],A=rec["b"]["T"],B=rec["a"]["T"])
        v=check_display(pair,1,rec,item)
        self.assertEqual(v,{"a":{"1|accepted|1":"L","1|incompatible|1":"X"},"b":{"1|accepted|1":"V"}})
        for change in [dict(verdict="VL"),dict(why=" "),dict(verdict="NYN")]:
            with self.assertRaises(ValueError):check_display(pair,1,rec,dict(item,**change))
        with self.assertRaises(ValueError):check_display(pair,0,rec,item)

    def test_prospective_requirement_uses_full_family(self):
        from delivery import planning
        p=planning()
        self.assertEqual(p["n_worst"],2991)
        self.assertEqual(p["n_sensitivity"],1496)
        self.assertGreater(p["best_case_worst_half_width"],.05)
        self.assertLess(p["max_variance_at_cap"],1.)
