import unittest


class Precision(unittest.TestCase):
    def test_frozen_precision_vs_eligibility(self):
        from feasible import envelope
        a=envelope(1812,1)
        self.assertEqual(a["need"],2991)
        self.assertAlmostEqual(a["variance_limit"],0.6058763861806847)
        self.assertAlmostEqual(a["best_half"],0.0642359263013799)
        self.assertTrue(a["exceeds_cap"])
        b=envelope(1812,.5)
        self.assertEqual(b["need"],1496)
        self.assertFalse(b["exceeds_cap"])
        self.assertAlmostEqual(b["rate"],1496/1812)
        self.assertLess(envelope(30,1)["variance_limit"],.05)
        for n,v in [(0,1),(2,1.1),(False,1),(2,-1)]:
            with self.assertRaises(ValueError):
                envelope(n,v)

    def test_exposure_bound_is_label_free_and_finite_target_changes_sample(self):
        from feasible import guard, finite_only
        r=guard(1812,.5)
        self.assertFalse(r["precision_excluded"])
        self.assertFalse(r["delta_excluded"])
        self.assertTrue(guard(1812,.02)["delta_excluded"])
        self.assertTrue(guard(30,.05)["precision_excluded"])
        self.assertIn(finite_only(1812,1),[1128,1129])
        self.assertEqual(finite_only(30,1),30)
        with self.assertRaises(ValueError):
            guard(56,-.1)

    def test_no_reuse_of_seen_pairs_or_pretending_screened_rows_are_independent(self):
        from feasible import frames
        r=frames(1812,dict(frame=261,seen=56,direct_step=35,unused_steps=170,
                            no_old_or_new_material=30))
        self.assertEqual(r["step_fresh"]["cap"],170)
        self.assertEqual(r["source_fresh"]["cap"],30)
        self.assertLess(r["inventory"]["v1"]["rate"],2)
        self.assertTrue(r["inventory"]["v1"]["exceeds_cap"])
        self.assertEqual(r["inventory"]["v05"]["need"],1496)
        self.assertTrue(r["step_fresh"]["v05"]["exceeds_cap"])
        with self.assertRaises(ValueError):
            frames(1812,dict(frame=261,seen=56,direct_step=35,unused_steps=205,no_old_or_new_material=30))
