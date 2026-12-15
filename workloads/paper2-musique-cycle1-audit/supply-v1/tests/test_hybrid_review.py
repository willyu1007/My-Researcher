from unittest import TestCase
from hybrid_review import cross,inspect,draw


def reg(x,y):
    def bind(k):
        pin=[k,"body",0,1,"s"]
        return dict(pins=dict(value=pin),refs=[pin])
    return dict(tier="qualified",steps=[dict(accepted=[bind(x)],incompatible=[]),
                           dict(accepted=[bind(y)],incompatible=[bind(x)])])


class TestHybridReview(TestCase):
    def test_overlap(self):
        a=reg("a01","a03")
        b=reg("a01","a02")
        c=reg("a02","a03")
        self.assertTrue(cross(a))
        self.assertFalse(cross(c))
        stats=inspect(a,b)
        self.assertTrue(stats["both_cross"])
        self.assertFalse(stats["same_cross"])
        self.assertTrue(stats["rival_table"])
        self.assertTrue(inspect(a,a)["same_cross"])
        b["steps"][1]["accepted"]=[]
        self.assertFalse(inspect(a,b)["both_cross"])
    def test_draw(self):
        t={str(i):dict(title=str(i)) for i in range(8)}
        q=[(str(i),"Who won in 2000?" if i%2 else "Who won?") for i in range(8)]
        sample,m=draw(q,list(range(8)),t,(2,3))
        self.assertEqual(len(sample),5)
        self.assertEqual([m[x]["N"] for x in ("cue","other")],[4,4])
        self.assertTrue(all(x["title"]==str(x["i"]) for x in sample))
        self.assertEqual(draw(q,list(reversed(range(8))),t,(2,3)),(sample,m))
