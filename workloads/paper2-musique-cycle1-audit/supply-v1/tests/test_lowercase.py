from unittest import TestCase
from tests.test_queries import fixture
from queries import project,article,describe
import lower_queries as L


class TestLower(TestCase):
    def test_layout_untouched(self):
        q,doc=project(fixture("where did wikipedia get that text","A wikipedia",["A biography in wikipedia. "*4,"Zed "*21]))
        lo=doc.replace(" - Wikipedia"," - wikipedia")
        self.assertIsNone(L.convert((q,doc)))
        self.assertIsNone(L.convert((q,lo.replace(" - wikipedia"," - wikipedia 123"))))
        r=L.convert((q,lo))
        self.assertEqual(article(*r),article(q,doc))
        self.assertEqual(describe(r),describe((q,doc)))
    def test_distinct(self):
        i=list(range(700))
        a=dict(selected=i,stratum=["rest"]*450+["link"]*250,deck=[str(k) for k in i])
        rows,sizes,deck=L.plan(a)
        self.assertEqual(len(rows),576)
        self.assertEqual(sizes["rest"]["n"],384)
        self.assertEqual(sizes["link"]["n"],192)
        self.assertEqual(sizes["link"]["N"],250)
        self.assertEqual(deck[185],"185")
    def test_bounds(self):
        def study(x):
            return {"strata":{"rest":dict(n=2,N=2,screened=2,Q_both=x,Q_possible=x)}}
        self.assertEqual(L.total(study(2),study(1))["qualified"],[3,3])
        self.assertEqual(L.total(study(2),study(1))["mapping"],[4,4])
