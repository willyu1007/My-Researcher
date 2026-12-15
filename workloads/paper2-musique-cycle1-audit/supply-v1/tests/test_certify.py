import unittest
from certify import inspect, solve_steps
from supply_cover import index, check, greedy_cover
import frames


class VerifyTest(unittest.TestCase):
    def test_rebuild_both_witnesses_from_fresh_index(self):
        rows = index(["a","ab","b","c"])
        x = solve_steps(rows)
        self.assertEqual(len(x), 3)
        w,denominator = greedy_cover(rows)
        rec = dict(id=frames.PIN,incidence=frames.key(rows),selected=x,
                   stats=check(rows,x,w,denominator),weights={str(k):v for k,v in w.items()})
        self.assertEqual(inspect(rows,rec), (3,3))
        for key,bad in (("stats",dict(rec['stats'],ceiling=2)),
                        ("selected",[0,1,3]), ("weights",{}), ("incidence","x")):
            with self.assertRaises(ValueError):
                inspect(rows,dict(rec,**{key:bad}))
