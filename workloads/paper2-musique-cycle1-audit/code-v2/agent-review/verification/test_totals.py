import unittest


class Totals(unittest.TestCase):
    def test_small_counterexample_retains_unavailable_projections(self):
        from totals import exchange
        p={"both":1,"old_only":4,"new_only":2,"neither":3,"unavailable":5}
        self.assertEqual(exchange(p,15),dict(available=10,unavailable=5,both=1,neither=3,
                                               old_only=4,new_only=2,old=5,new=3))
        with self.assertRaises(ValueError):exchange(p,16)
        with self.assertRaises(ValueError):exchange({"both":1,"new_only":-1},0)

    def test_weighted_counts_and_uncertainty(self):
        from totals import agreement,yield_bounds
        t=agreement({"cue":[46,0,0,2],"other":[62,1,1,0]})
        self.assertEqual(t["cells"],[108,1,1,2])
        self.assertAlmostEqual(t["kappa"],.6574923547400612)
        self.assertAlmostEqual(t["weighted_kappa"],.6251124753103554)
        t=yield_bounds({"cue":{"least":0,"most":0},"other":{"least":0,"most":0}})
        self.assertEqual(t["interval"],[0,15])
        self.assertEqual(t["upper"],12)
        with self.assertRaises(ValueError):yield_bounds({"cue":{"least":1,"most":0},"other":{"least":0,"most":0}})
