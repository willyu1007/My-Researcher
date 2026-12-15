from unittest import TestCase
from swap_registry import sources,profile,gain,common,summary
import order_credit
import itertools


def make(d,v="v"):
    return dict(pins=dict(value=[d,"body",0,1,v]),refs=[[d,"body",0,1,v]])


def yes(a,b,x):
    return dict(tier="qualified",steps=[dict(accepted=[make(a)],incompatible=[]),
                         dict(accepted=[make(b)],incompatible=[make(x)])])


class TestProfile(TestCase):
    def test_profile(self):
        for m in (2,3):
            for matrix in order_credit.canonical_words(m,2):
                steps=[[[{d}] for d in row] for row in matrix]
                n=len(set(itertools.chain(*matrix)))
                r=profile(steps,list(range(n)),list(range(min(4,n))))
                self.assertEqual(r["all"],order_credit.unrestricted(matrix))
                self.assertEqual(r["cuts"],order_credit.unrestricted(matrix,[min(2,n),min(4,n)]))
                self.assertEqual(r["selected"],sum(order_credit.score(matrix,set(range(min(4,n))))))
    def test_shared(self):
        a=yes("p1","p2","p3")
        b=yes("p1","p2","p3")
        b["steps"][0]["accepted"][0]["refs"].append(make("p4")["refs"][0])
        self.assertEqual(common(a,b),[[{"p1","p4"}],[{"p2"}]])
        self.assertEqual(gain(common(a,b),{"p1","p2"}),0)
        self.assertEqual(gain(common(a,b),{"p1","p2","p4"}),2)
        a["steps"][0]["accepted"].append(make("p5"))
        b["steps"][0]["accepted"].append(make("p5"))
        self.assertEqual(gain(common(a,b),{"p2","p5"}),2)
        b["steps"][1]["accepted"][0]=make("p6")
        self.assertEqual(gain(common(a,b),{"p1","p2","p4","p6"}),1)
    def test_rival(self):
        s=lambda a,b:dict(a=dict(year=make(a)["pins"]["value"]),b=dict(value=make(b)["pins"]["value"]))
        group=[s("p1","p2"),s("p3","p4"),s("p5","p6")]
        tag=sources(group,0,yes("p1","p2","p4"),yes("p1","p2","p6"))
        self.assertTrue(tag["exact"])
        self.assertFalse(tag["matched"])
        self.assertTrue(sources(group,0,yes("p1","p2","p4"),yes("p1","p2","p4"))["matched"])
        self.assertFalse(sources(group,0,yes("p1","p2","p2"),yes("p1","p2","p2"))["matched"])
