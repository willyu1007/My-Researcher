from unittest import TestCase

import card_evaluate as c


class TestReadout(TestCase):
    def setUp(self):
        self.q=dict(first=0,last=1,other=2)
        self.c=[dict(subject="Y",object="X",object_type="T"),
                dict(value="110",qualifier_value="1880"),dict(value="4",qualifier_value="1888")]
        self.row=["a","X","b","1880","c","1888","110"]

    def mark(self,data):
        return c.mark(self.c,self.q,data,dict(a=0,b=1,c=2))

    def test_criteria(self):
        self.assertTrue(self.mark(self.row)["Q"])
        for i,z in enumerate(["d","Y","c","110","b","4",""]):
            x=self.row.copy()
            x[i]=z
            if i==0:
                x[0]="c"
            got=self.mark(x)
            self.assertEqual(got["U"],i>=4)
            self.assertFalse(got["Q"])
        no=self.mark(self.row[:4]+[""]*3)
        self.assertTrue(no["U"])
        self.assertFalse(no["Q"])
        self.assertFalse(self.mark("?")["U"])
        self.assertFalse(self.mark("D")["Q"])

    def test_gain(self):
        g=c.score(self.q,[2,0,3,1,4,5],2)
        self.assertEqual((g["first"],g["whole"],g["rival_only"]),(1,0,1))
        g=c.score(self.q,[1,3,0,2,4,5],2)
        self.assertEqual((g["first"],g["whole"],g["target"],g["wrong_first"]),(0,0,1,1))
        g=c.score(self.q,[2,0,1],4)
        self.assertEqual((g["whole"],g["both_leaves"],g["wrong_first"]),(1,1,0))

    def test_conditional_information(self):
        self.assertEqual(c.entropy([(0,1),(0,1),(1,0),(1,0)]),1.)
        self.assertEqual(c.entropy([1,1,1,1]),0.)
        self.assertAlmostEqual(c.bounds(8,8,1)["rate"],2.)
        self.assertEqual(c.bounds(20,30,5)["rate"],0.)
        self.assertAlmostEqual(c.bounds(5,6,1)["rate"],.25)

    def test_paired_effects(self):
        users=[]
        for i in [0,3]:
            for z in [1,2]:
                q=dict(first=i,last=i+z,other=i+3-z,swap=z==2)
                oracle=list(dict.fromkeys([i,i+z]+list(range(6))))
                keep=list(dict.fromkeys([i,i+1]+list(range(6))))
                users.append(dict(q=q,orders=dict(gold=oracle,keep=keep,blind=list(range(6)))))
        a=c.quartet(users,"gold")
        self.assertEqual(a["bits"]["set2"],2.)
        self.assertEqual(a["bits"]["set4"],1.5)
        self.assertEqual(a["early"],8)
        self.assertTrue(a["routed"])
        self.assertEqual(a["value_switches"],2)
        b=c.quartet(users,"keep")
        self.assertEqual(b["bits"]["set2"],1.)
        self.assertEqual(b["early"],6)
        self.assertFalse(b["routed"])
        self.assertEqual(b["value_switches"],0)
        d=c.quartet(users,"blind")
        self.assertEqual(d["bits"]["order"],0.)
        self.assertEqual(d["early"],3)
        self.assertEqual(d["direction_switches"],0)
        self.assertEqual(d["min"],0.)

    def test_masked_integration(self):
        from test_kopl_pairs import subject
        from kopl_pairs import form
        scenes,_=form([subject(i) for i in range(1,9)])
        preds={k:v for s in scenes for k,v in c.card_rank.apply(s).items()}
        tasks,code=c.card_packets.issue(scenes,4,4)
        answers={k:["M"]*4 for k in tasks}
        a=c.summarize(scenes,preds,answers,code)
        self.assertEqual(a["clean"]["n"],0)
        self.assertEqual(a["panels"]["oracle"]["routed"],4)
        self.assertEqual(a["paired"]["Q00"],8)
        self.assertEqual(a["panels"]["by_value"]["bits"]["set2"],2)
        self.assertEqual(a["views"]["complete"]["confirmed"]["n"],0)
        self.assertEqual(a["views"]["source"]["attempted"]["n"],8)
