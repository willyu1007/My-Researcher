from unittest import TestCase
from fractions import Fraction as F

from swap_scores import by_votes
from swap_rules import LOCAL
from retest_metrics import repeated,together,examination,population,between


def answer(x,y,status=("claim","claim"),levels=("WW","WW")):
    pred=dict(status=list(status),levels=list(levels),choice={k:[True,False] for k in LOCAL+tuple(t+"&" for t in LOCAL)})
    return by_votes(pred,x,y)


class TestPairing(TestCase):
    def test_factual(self):
        a=answer("VV","XV")
        b=answer("LV","XV")
        t=together(a,b)
        self.assertEqual(t["binding"],[None,True])
        self.assertEqual(t["prefix"],[None,None])
        d=between([a],[b])
        self.assertEqual(d["binding"],{"?N":1,"YY":1})
        self.assertEqual(d["whole"],{"?N":1})
        g=examination([t])
        self.assertEqual(g["tagged"],2)
        self.assertEqual(g["whole"],[0,1])
        self.assertEqual(g["steps"],[0,2])
        self.assertEqual(g["raw"]["W"]["counts"]["FN"],1)
        self.assertEqual(g["prefix"]["W"]["counts"]["rejected_unknown"],1)
        self.assertEqual(examination([])["whole"],[0,0])
        c=answer("LF","FF")
        e=answer("FV","LV")
        self.assertEqual(together(c,e)["binding"],[False,None])

    def test_omission(self):
        p=answer("-V","-V",("absent","claim"),("--","RR"))
        self.assertEqual(together(p,p)["prefix"],[False,False])
        self.assertEqual(examination([p])["tagged"],1)
        self.assertEqual(between([p],[p])["binding"],{"YY":1})
        with self.assertRaises(ValueError):
            together(p,answer("VV","VV"))

    def test_weight(self):
        none=answer("--","--",("abstention","blocked"),("--","--"))
        y=answer("VV","VV")
        u=answer("VV","VX")
        metric=population({"y":y,"n":none,"x":u},{"y":F(2),"n":F(5),"x":F(3),"failed":F(1)})
        self.assertEqual(metric["whole_count"],[2,5])
        self.assertEqual(metric["prefix_count"],[7,10])
        self.assertEqual(metric["denominators"],dict(attempted=11,mapped=10,submitted=5))
        self.assertAlmostEqual(metric["by_denominator"]["mapped"]["prefix"][0],.35)
        self.assertEqual(metric["by_denominator"]["submitted"]["whole"],[.4,1.])
