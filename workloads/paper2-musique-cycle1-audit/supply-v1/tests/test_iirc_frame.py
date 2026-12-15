from unittest import TestCase
from iirc_frame import candidates, role, incidence, fit_frame, check_draw
from copy import deepcopy


def page(n):
    return dict(title="Page "+str(n),text="A small group. "+str(n),
                questions=["How many years passed?","Where was this?",
                           "Who led the group in 1990?" if n%2 else "Who chaired it?"],
                links=[f"Doc_{n}"])


class TestIirc(TestCase):
    def test_overlap_includes_anchor_targets(self):
        p=[page(1),page(2)]
        p[1]["links"]=["page 1"]
        rows=incidence(p)
        self.assertTrue(set(rows[0])&set(rows[1]))

    def test_no_arithmetic_as_bridge(self):
        self.assertIsNone(role("How many years passed before 1990?"))
        self.assertEqual(role("Who led the group in 1990?"),"cue")
        self.assertEqual(role("What color was the whale?"),"other")
        self.assertIsNone(role("Did it pass?"))

    def test_finite_draw_preserves_request(self):
        source=[page(n) for n in range(180)]
        packed=list(range(180))
        available={p['links'][0].casefold() for p in source}
        pool=candidates(source,packed,available)
        self.assertEqual(len(pool),180)
        proposed,counts=fit_frame(pool)
        self.assertEqual((counts["cue"]["n"],counts["other"]["n"]),(72,48))
        self.assertEqual(check_draw(source,proposed,counts),120)
        for item in proposed:
            self.assertIn(item["question"],source[item["i"]]["questions"])
        bad=deepcopy(proposed)
        bad[0]=bad[1]
        with self.assertRaises(ValueError):
            check_draw(source,bad,counts)
