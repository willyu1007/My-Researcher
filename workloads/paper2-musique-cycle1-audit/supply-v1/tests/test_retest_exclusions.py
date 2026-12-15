from unittest import TestCase
import retest_exclusions as e
import review_budget as b


def make(n):
    return {str(i):dict(prefix=[True if i%2 else False,None if i%2 else False],
             binding=[True,True],choice={"W&":[True,i%2==0],"H&":[True,False]}) for i in range(n)}


class Removed(TestCase):
    def test_uniform_or_strata(self):
        first=make(24)
        second=make(24)
        for j in [3,8,17]:
            second[str(j)]["prefix"]=[False,False]
        plan=b.registry(first)
        base=b.report(first,second,plan)
        test=e.subset_report(first,second,plan,set())
        self.assertEqual(test,base)
        new=e.subset_report(first,second,plan,{"3","8","10"})
        self.assertEqual(new["N"],21)
        self.assertEqual(new["changed"],1)
        for d,p in new["designs"].items():
            for k,r in p["budgets"].items():
                self.assertEqual(r["n"],sum(len(set(w)-{"3","8","10"}) for w in plan[d][k].values()))
            self.assertEqual(p["budgets"]["4"]["missed"],0)
        with self.assertRaises(ValueError):
            e.subset_report(first,second,plan,{"77"})
