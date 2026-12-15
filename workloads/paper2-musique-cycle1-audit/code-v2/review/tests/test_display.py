import unittest

from presentation import variants, combine, footprint
from locked import pack
from measurement import spans

TEXT = "Only Neri set the rate at 14 percent in 2002."
CASE = {"id":"q","steps":["Which rate?"],"question":"Rate in 2002?",
        "pool":{"p01":{"body":TEXT,"title":"Neri"}}}
REFS = spans(CASE,[["p01","Neri set the rate at 14 percent in 2002."],["p01","title","Neri"]])
DRAFT = {"id":"q", "inspected":["p01"],"selected":["p01"],
         "claims":[{"step":1,"value":"14 percent","refs":REFS}]}


class Display(unittest.TestCase):
    def test_preserves_covered_characters_and_complete_literal_value(self):
        before = pack(DRAFT)
        outputs, plans = variants(CASE, DRAFT)
        xs = outputs["split"]["claims"][0]["refs"]
        self.assertEqual(len(xs),3)
        self.assertEqual(xs[2],REFS[1])
        self.assertLess(xs[1][2],xs[0][3])
        self.assertEqual(footprint(DRAFT),footprint(outputs["split"]))
        self.assertEqual(combine(CASE, outputs["split"],plans),DRAFT)
        self.assertTrue(any("14 percent" in t[-1] for t in xs[:2]))
        self.assertEqual(outputs["whole"]["claims"][0]["refs"][0][-1],TEXT)
        self.assertEqual(outputs["expand_2"]["claims"][0]["refs"][0][2],3)
        self.assertEqual(outputs["duplicate"]["claims"][0]["refs"],[REFS[0],REFS[0],REFS[1],REFS[1]])
        self.assertEqual(pack(DRAFT),before)

    def test_keep_short_ambiguous_or_unbreakable_literal_unchanged(self):
        for text, value in (("ten","ten"),("a b c a b c","a"), ("the rate x","the rate x")):
            case = CASE | {"pool":{"p01":{"body":text,"title":"test"}}}
            draft = DRAFT | {"claims":[{"step":1,"value":value,"refs":spans(case,[["p01",text]])}]}
            outputs, plans = variants(case,draft)
            self.assertEqual(outputs["split"],draft)
            self.assertEqual(plans,[[1]])

    def test_certificate_allows_whole_alternate_bundle_but_not_mixing(self):
        from presentation import survives, extra_width
        label = dict(accepted=[dict(value="14 percent",refs=REFS)])
        outputs, plans = variants(CASE,DRAFT)
        original = DRAFT["claims"][0]
        split = outputs["split"]["claims"][0]
        self.assertTrue(survives(original,split,plans[0],label) is False)
        self.assertEqual(extra_width(original,label),0)
        other = dict(value="14 percent",refs=spans(CASE,[["p01","14 percent"]]))
        label["accepted"].append(other)
        self.assertTrue(survives(original,split,plans[0],label))
        label["accepted"] = [dict(value="14 percent",refs=spans(CASE,[["p01",TEXT]]))]
        self.assertEqual(extra_width(original,label),5)
        label["accepted"].append(dict(value="wrong",refs=REFS))
        self.assertEqual(extra_width(original,label),5)
        label["accepted"][0]["refs"][0][0]="p02"
        self.assertIsNone(extra_width(original,label))
