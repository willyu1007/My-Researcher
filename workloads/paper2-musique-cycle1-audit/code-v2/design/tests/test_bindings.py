"""All names and facts are generated for a parser test."""
import unittest
from copy import deepcopy
from bindings import score

POOL = {"p": {"title": "Zed (Z)", "body": "★ Z runs T. Z rate in 2002 was 4%, in 2003 7%, in 2004 4%."},
        "t": {"title": "T", "body": "It is in Q."}}
CASE = dict(id="example", steps=["Z rate in 2002?", "Where is T?"], pool=POOL)


def pin(text, source="p", field="body", last=False):
    raw = POOL[source][field]
    i = raw.rindex(text) if last else raw.index(text)
    return [source, field, i, i+len(text), text]


RATE = dict(subject=[pin("Z rate")], relation=[pin("rate")],
            scope=[pin("2002")], value=pin("4%"))
BAD = dict(RATE, scope=[pin("2003")], value=pin("7%"))
LOCATION = dict(subject=[pin("T", "t", "title")], relation=[pin("is in", "t")],
                scope=[], value=pin("Q", "t"))
LABEL = dict(id="example", groups=[dict(step=1, accepted=[RATE], incompatible=[BAD]),
                                   dict(step=2, accepted=[LOCATION], incompatible=[])])
SHORT = [pin("Z rate in 2002 was 4%")]
WIDE = [pin(POOL["p"]["body"])]
GOOD = dict(step=1, pins=RATE, refs=SHORT)
TOWN = dict(step=2, pins=LOCATION, refs=[pin("T", "t", "title"), pin("It is in Q.", "t")])


def scored(*claims, ref=LABEL, selected=("p", "t"), **changes):
    output = dict(id="example", inspected=["p", "t"], selected=list(selected), claims=list(claims))
    output.update(changes)
    return score(CASE, ref, output, inspections=2, passages=2, slots=4)


class Anchors(unittest.TestCase):
    def test_irrelevant_surroundings_preserve_score_but_not_another_occurrence(self):
        self.assertEqual(scored(GOOD, TOWN)["fidelity"], 1)
        self.assertEqual(scored(dict(GOOD, refs=WIDE), TOWN)["fidelity"], 1)
        false_pin = dict(RATE, value=pin("4%", last=True))
        other = scored(dict(GOOD, refs=WIDE, pins=false_pin), TOWN)
        self.assertEqual(other["fidelity"], .5)
        self.assertEqual(other["groups"][0], ["unmatched"])


    def test_redacted_scope_title_only_wrong_field_and_fake_offset_fail(self):
        mutations = [dict(GOOD, refs=[pin("Z rate"), pin("4%")]),
                     dict(GOOD, pins=dict(RATE, scope=[])),
                     dict(GOOD, refs=[["p", "body", 0, 1, "Z"]]),
                     dict(GOOD, refs=[["p", "title", 0, 1, "Z"]]),
                     dict(GOOD, refs=[["p", "body", False, 1, "★"]]),
                     dict(GOOD, refs=[["p", "body", [], 1, "★"]]),
                     dict(GOOD, pins={"subject": []}), dict(GOOD, refs=None)]
        for bad in mutations:
            with self.subTest(bad=bad):
                result = scored(bad, TOWN)
                self.assertEqual(result["groups"][0], ["invalid"])
                self.assertEqual(result["fidelity"], .5)
        self.assertEqual(scored(GOOD, dict(TOWN, refs=[TOWN["refs"][1]]))["fidelity"], .5)


    def test_alternatives_are_complete_bundles_duplicate_credit_and_veto(self):
        alternate = dict(RATE, subject=[pin("Zed", "p", "title")])
        alt_claim = dict(GOOD, pins=alternate, refs=WIDE + [pin("Zed", "p", "title")])
        ambiguous = scored(alt_claim, TOWN)
        self.assertEqual(ambiguous["groups"][0], ["unmatched"])
        approved = deepcopy(LABEL)
        approved["groups"][0]["accepted"].append(alternate)
        self.assertEqual(scored(alt_claim, TOWN, ref=approved)["fidelity"], 1)
        self.assertEqual(scored(GOOD, GOOD, alt_claim, TOWN, ref=approved)["fidelity"], 1)
        spliced = dict(RATE, subject=RATE["subject"] + alternate["subject"])
        self.assertEqual(scored(dict(alt_claim, pins=spliced), ref=approved)["fidelity"], 0)
        wrong = dict(step=1, pins=BAD, refs=WIDE)
        veto = scored(GOOD, wrong, TOWN)
        self.assertEqual(veto["groups"][0], ["accepted", "incompatible"])
        self.assertEqual((veto["incompatible"], veto["missing"], veto["fidelity"]), (1, 0, .5))
        self.assertEqual(scored(GOOD, alt_claim, TOWN)["fidelity"], .5)
        self.assertEqual(scored(dict(step=1, abstain=True), TOWN)["missing"], 1)
        self.assertEqual(scored()["denominator"], 2)


    def test_bad_envelope_zeros_whole_query_including_duplicates_charged(self):
        failures = [scored(GOOD, TOWN, id="foreign"),
                    scored(GOOD, TOWN, selected=["p"]),
                    scored(GOOD, TOWN, inspected=["p"]),
                    scored(GOOD, TOWN, selected=["p", "p", "t"]),
                    scored(GOOD, TOWN, inspected=["p", "p", "t"]),
                    scored(GOOD, GOOD, GOOD, GOOD, TOWN),
                    scored(GOOD, TOWN, dict(step=True, abstain=True)),
                    scored(GOOD, TOWN, dict(step=3, abstain=True)),
                    scored(GOOD, TOWN, "bad"),
                    scored(GOOD, TOWN, extra=None),
                    scored(GOOD, TOWN, dict(GOOD, refs=[["x","title",0,1,"X"]]))]
        for out in failures:
            self.assertEqual((out["invalid_query"], out["denominator"], out["fidelity"]),
                             (True, 2, 0))


    def test_invalid_references_block_even_empty_outputs(self):
        broken = [dict(LABEL, id="different"), dict(LABEL, groups=LABEL["groups"][:1])]
        for change in (dict(accepted=[]), dict(accepted=[BAD]),
                       dict(accepted=[dict(RATE, relation=[pin("Zed", "p", "title")])]),
                       dict(accepted=[dict(RATE, value=["p", "body", 0, 1, "?"])]),
                       dict(accepted=[dict(RATE, scope=[])]), dict(step=True)):
            broken.append(dict(LABEL, groups=[dict(LABEL["groups"][0], **change),
                                               LABEL["groups"][1]]))
        for ref in broken:
            with self.assertRaises(ValueError):
                scored(ref=ref)


    def test_absent_and_repeated_submission_keeps_the_original_row(self):
        from bindings import batch
        other = dict(CASE, id="untouched")
        ref = dict(LABEL, id=other["id"])
        frozen = [(CASE, LABEL), (other, ref)]
        one = dict(id=CASE["id"], inspected=["p","t"], selected=["p","t"], claims=[GOOD,TOWN])
        caps = dict(inspections=2, passages=2, slots=4)
        out = batch(frozen, [one], **caps)
        self.assertEqual([r["fidelity"] for r in out], [1, 0])
        dup = batch(frozen, [one, one], **caps)
        self.assertEqual([r["fidelity"] for r in dup], [0, 0])
        with self.assertRaises(ValueError):
            batch(frozen, [dict(one, id="orphan")], **caps)


    def test_exhaustive_excerpt_variants_on_the_fictitious_body(self):
        text = POOL["p"]["body"]
        good = short = gapped = 0
        for i in range(len(text)):
            for j in range(i+1, len(text)+1):
                ref = [["p", "body", i, j, text[i:j]]]
                passes = i <= text.index("Z rate") and j >= text.index("4%")+2
                result = scored(dict(GOOD, refs=ref), TOWN)
                self.assertEqual(result["fidelity"], 1. if passes else .5)
                good += int(passes)
                short += int(not passes)
                swapped = dict(RATE, value=pin("4%", last=True))
                self.assertEqual(scored(dict(GOOD, refs=ref, pins=swapped), TOWN)["fidelity"], .5)
                gapped += 1
        # 58 code points, required interval [12,33). There are 13*26 containing ranges.
        self.assertEqual((good, short, gapped), (338, 1373, 1711))
