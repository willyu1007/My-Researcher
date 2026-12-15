from unittest import TestCase
from test_families import kit
from singletons import standalone, program, audit_counts
from public_sample import inspect_book


class TestSingletons(TestCase):
    def test_assignment_includes_whole_cases(self):
        corpus={"f01.1":{"kit":kit(),"split":"train"}}
        c,raw,truth=program(corpus)
        book,idx=standalone(c,7,8)
        inspect_book(c,book,idx)
        self.assertEqual(len(c),1)
        self.assertEqual(len(raw["f01_1"]),2)
        self.assertEqual(truth["f01_1"]["intended"],[True,True])
        self.assertTrue(all("prior" not in v and "target" not in v for v in raw["f01_1"]))

    def test_semantic_audit_does_not_turn_unknown_to_success(self):
        key={"k":{"kind":"bad_bridge","intended":[False,None],"split":"stress"}}
        result=audit_counts(key,{"k":{"votes":"F-"}},{"k":{"votes":"U-"}})
        self.assertEqual(result["all"]["intended_negative"]["unresolved"],1)
        self.assertEqual(result["all"]["omitted"],1)
