import json
import unittest
from copy import deepcopy

from intake import audit

CASE = dict(id="fiction", question="2002 rate?", steps=["Which rate in 2002?"],
            pool={"p01":dict(title="Rate",body="Neri 2002: 4%. Neri 2003: 7%.")})
ROW = {"id":"fiction", "steps":[dict(s="S", why="stated", value="4%",
        refs=[["p01","Neri 2002: 4%."],["p01","title","Rate"]],
        contrast=dict(cue="2002", target="2002", other="2003", value="7%",
                      refs=[["p01","Neri 2003: 7%."]], why="different year"))]}
CASES = {"fiction":CASE}


def wire(*rows):
    return b"".join((json.dumps(r)+"\n").encode() for r in rows)


class Returns(unittest.TestCase):
    def test_invalid_excerpt_is_not_silently_dropped(self):
        result = audit(wire(ROW), CASES)
        self.assertEqual(result["offsets"], [3,3])
        self.assertEqual(result["support"], [1,1])
        self.assertTrue(result["complete"])
        bad = deepcopy(ROW)
        bad["steps"][0]["contrast"]["refs"][0][1] = "Neri 2004: 7%."
        result = audit(wire(bad), CASES)
        self.assertEqual(result["offsets"], [2,3])
        self.assertEqual(result["support"], [0,1])
        self.assertFalse(result["complete"])
        self.assertNotIn("Neri",str(result))

    def test_missing_duplicate_unknown_or_malformed(self):
        for data in (b"", wire(ROW, ROW), wire(ROW | {"id":"other"}), b'{"id":true,"id":null}', b'bad'):
            self.assertFalse(audit(data, CASES)["complete"])

    def test_no_new_approval_and_undefined_is_inconclusive(self):
        from intake import diagnostics
        row = audit(wire(ROW), CASES)
        marks = diagnostics({"kappa":None, "raw":1}, [row])
        self.assertIsNone(marks["Q_kappa"]["threshold_met"])
        self.assertFalse(marks["human_provenance_verified"])
        self.assertNotIn("approved", marks)
        exact = diagnostics({"kappa":.65, "raw":.8}, [dict(complete=True,offsets=[49,50],support=[1,1])])
        for name in ["Q_kappa", "Q_raw", "offsets", "support"]:
            self.assertTrue(exact[name]["threshold_met"])
        marks = diagnostics({"kappa":.64999,"raw":.79}, [dict(complete=True,offsets=[0,0],support=[0,0])])
        self.assertFalse(marks["Q_kappa"]["threshold_met"])
        self.assertFalse(marks["Q_raw"]["threshold_met"])
        self.assertIsNone(marks["offsets"]["threshold_met"])
        self.assertIsNone(marks["support"]["threshold_met"])

    def test_order_and_whitespace_cannot_disguise_whole_model_return(self):
        from intake import fingerprint
        other = ROW | {"id":"unrelated"}
        raw = b"\n".join(json.dumps(r, sort_keys=True, separators=(",",":")).encode() for r in [other, ROW])
        self.assertEqual(fingerprint(wire(ROW,other)), fingerprint(raw))
        self.assertNotEqual(fingerprint(wire(ROW)),fingerprint(wire(other)))
