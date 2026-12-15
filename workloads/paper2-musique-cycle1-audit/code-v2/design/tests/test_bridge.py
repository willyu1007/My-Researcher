import unittest
from test_bindings import CASE, WIDE, TOWN, RATE, GOOD, BAD
from bridge import compare_rules


class MatchedReadout(unittest.TestCase):
    def test_quotation_length_can_reject_the_same_binding(self):
        label = dict(id="example", groups=[
            dict(step=1, accepted=[dict(pins=RATE, refs=WIDE)],
                 incompatible=[dict(pins=BAD, refs=WIDE)]),
            dict(step=2, accepted=[dict(pins=TOWN["pins"], refs=TOWN["refs"])], incompatible=[])])
        output = dict(id="example", inspected=["p","t"], selected=["p","t"], claims=[GOOD,TOWN])
        caps = dict(inspections=2, passages=2, slots=4)
        result = compare_rules(CASE, label, output, **caps)
        self.assertEqual(result["paired_acceptance"], ["pins_only","both"])
        self.assertEqual([result[k]["fidelity"] for k in ("excerpt_rule", "pin_rule")], [.5, 1.])
        real_conflict = dict(step=1, pins=BAD, refs=WIDE)
        wrong = compare_rules(CASE, label, dict(output, claims=[real_conflict,TOWN]), **caps)
        self.assertEqual(wrong["paired_acceptance"], ["neither","both"])
        self.assertEqual([wrong[k]["incompatible"] for k in ("excerpt_rule", "pin_rule")], [1, 1])
