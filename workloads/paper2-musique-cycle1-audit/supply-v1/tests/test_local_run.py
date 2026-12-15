from unittest import TestCase
from local_run import summarize, ledger_check
import reading


class TestRun(TestCase):
    def setUp(self):
        c = {"question":"qa","steps":["A","B"],"pool":{"p":{"title":"t","body":"ok"}}}
        self.cases={"0":dict(c,id="0"),"1":dict(c,id="1")}
        self.plan={k:reading.prepare(x) for k,x in self.cases.items()}
        self.queue=reading.order(self.cases)

    def test_passes_actual_prefix_and_preserves_denominator(self):
        row = dict(k=self.queue[0], finish="stop",text="[null,null]")
        entries = [row]
        output = ledger_check(self.cases,self.plan,entries,True)
        self.assertEqual(summarize(output)['slots'],dict(abstain=2,unserved=2))
        with self.assertRaises(ValueError):
            ledger_check(self.cases,self.plan, entries,False)
        with self.assertRaises(ValueError):
            ledger_check(self.cases,self.plan, [row,row],False)

    def test_truncation_is_never_repaired(self):
        entries = [dict(k=k,finish="length",text="[null,null]") for k in self.queue]
        out = ledger_check(self.cases,self.plan,entries,False)
        self.assertEqual(summarize(out)['slots'],dict(truncated=4))
