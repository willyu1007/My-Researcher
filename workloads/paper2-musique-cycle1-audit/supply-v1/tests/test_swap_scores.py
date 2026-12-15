from unittest import TestCase
from swap_scores import by_votes,measures,choose
from swap_rules import METHODS,MUTATIONS


def data(s="claim",lv="WW"):
    return dict(status=[s,"claim"],levels=[lv,"WW"],choice={m:[s=="claim",True] for m in METHODS})


class TestStats(TestCase):
    def test_propagation(self):
        r=by_votes(data(),"XF","XV")
        self.assertEqual(r["binding"],[False,None])
        self.assertEqual(r["prefix"],[False,False])
        s=by_votes(data("unattributed","--"),"-V","-V")
        self.assertEqual(s["prefix"],[False,False])
        t=by_votes(data("claim","UU"),"VV","VV")
        self.assertEqual(t["guarded"],[None,None])
        rows=[r,s,t]
        count=measures(rows)
        self.assertEqual(count["whole"],[1,1])
        self.assertEqual(count["positions"],6)
        self.assertEqual(count["tagged"],5)
        self.assertEqual(count["raw"]["W"]["counts"]["FP"],1)
        self.assertEqual(count["full"]["W"]["counts"]["FP"],1)
        self.assertEqual(count["prefix"]["W"]["counts"]["FP"],3)
    def test_gaps(self):
        with self.assertRaises(ValueError):
            by_votes(data(),"VV","V-")
        with self.assertRaises(ValueError):
            by_votes(data("absent","--"),"VV","VV")
        self.assertEqual(measures([])["positions"],0)
    def test_balanced(self):
        c=choose([str(i) for i in range(24)])
        self.assertEqual(set(c.values()),set(MUTATIONS))
        self.assertTrue(all(list(c.values()).count(k)==4 for k in MUTATIONS))
