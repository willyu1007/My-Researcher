from unittest import TestCase
from span_task import plans, summarize, confirm_header
from copy import deepcopy


class TestProcedure(TestCase):
    def setUp(self):
        self.cases={"a":dict(id="a",question="Which city?",
               steps=["Where was the exhibit?","At what date in #1?"],
               pool={f"d{i:02d}":dict(title="city",body="A city exhibit.") for i in range(1,8)})}

    def test_iirc_uses_fixed_ordinal(self):
        self.assertEqual(plans(self.cases,"human")["a"],["d01","d02","d03","d04"])
        self.assertEqual(len(plans(self.cases,"composed")["a"]),4)

    def test_error_slots_are_never_dropped(self):
        summary=summarize({"a":[dict(type="null"),dict(type="blocked")]},[
            dict(steps=[dict(type="null",runs=[{}],seconds=.5),dict(type="blocked",runs=[])])])
        self.assertEqual(summary["positions"],2)
        self.assertEqual(summary["windows"],1)
        self.assertEqual(summary["submitted"],0)

    def test_receipts_match(self):
        confirm_header({"abc":123},{"abc":123})
        self.assertRaises(ValueError,confirm_header,{"abc":123},{"abc":125})
