"""Checks only the offline design calculation. No sampling or model calls."""
import copy
import unittest
from fractions import Fraction as F


class Prospective(unittest.TestCase):
    def test_eight_contrasts_require_the_original_criteria(self):
        from design_check import draft, assess
        plan = draft()
        report = assess(plan)
        self.assertEqual(len(report["contrasts"]), 8)
        self.assertEqual(report["status"], "hold")
        self.assertEqual(report["shortfall_even_at_cap"], 1179)
        self.assertEqual(report["fresh_development_pairs"], 30)
        self.assertEqual(report["fresh_context_cap"], 60)
        self.assertEqual(report["audit_claim_kappa"], None)
        self.assertEqual(report["alpha_per_contrast"], .00625)
        for key, value in [
            ("controls", plan["controls"][:-1]), ("h", [2]), ("alpha", .06),
            ("width", .06), ("kappa", .6), ("agreement", .75),
            ("offset_accuracy", .90), ("denominator", "submitted"),
            ("primary", "complete"), ("variance", .5), ("inventory_cap", 4000),
            ("new_access", True), ("initially_sealed", 3635), ("run", True),
            ("independent_negative_validation", True), ("pre_review", "pass")
        ]:
            with self.subTest(key=key), self.assertRaises(ValueError):
                assess({**plan, key: value})
        with self.assertRaises(ValueError):
            assess({**plan, "arm_scores": [1]})

    def test_hypothetical_masks_are_joint_and_keep_dependence(self):
        from design_check import contrasts, scenarios
        labels = contrasts()
        def row(i):
            return dict(key=str(i), cluster=str(i//2), parents=[[], [1], [1], [2,3]],
                        uncertified={c: [2] for c in labels})
        rows = [row(i) for i in range(4)]
        rows[0]["uncertified"][labels[0]] = None  # no proof of invariance
        rows[3]["uncertified"][labels[1]] = []
        result = scenarios(rows, F(1,200))
        self.assertEqual(result[labels[0]]["amplitude"], .625)
        self.assertEqual(result[labels[0]]["scale_squared"], F(13,64))
        self.assertEqual(result[labels[1]]["amplitude"], .375)
        self.assertEqual(result[labels[1]]["clusters"], 2)
        self.assertFalse(result[labels[0]]["normal_compatible"])
        with self.assertRaises(ValueError):
            scenarios(rows + [row(1)])
        with self.assertRaises(ValueError):
            scenarios([{**rows[0], "score": 1}])
        with self.assertRaises(ValueError):
            scenarios([{**rows[0], "uncertified": {}}])
        with self.assertRaises(ValueError):
            scenarios([{**rows[0], "cluster": ""}])

    def test_quantized_example_can_only_certify_a_design_envelope(self):
        from design_check import contrasts, scenarios
        labels = contrasts()
        rows = [dict(key=str(i), cluster=str(i), parents=[[], [1], [1], [2]],
                     uncertified={c: [4] if i<12 else [] for c in labels}) for i in range(59)]
        self.assertTrue(all(x["bounded_compatible"] for x in scenarios(rows).values()))
        grouped = copy.deepcopy(rows)
        for row in grouped:
            row["cluster"] = "shared"
        self.assertFalse(any(x["bounded_compatible"] for x in scenarios(grouped).values()))
        # Full invariance has perfect precision but excludes a meaningful difference.
        self.assertFalse(any(x["normal_compatible"] for x in scenarios(rows[12:]).values()))
