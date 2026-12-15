from unittest import TestCase
from copy import deepcopy
from swap_rules import alias,tokens,link,contact,decisions,controls,MUTATIONS


class TestRules(TestCase):
    def setUp(self):
        self.body="Smith joined The Fire College in 2003. Smith joined Fox in 2009."
        self.c=dict(id="a.0",steps=["Year?","Where in #1?"],pool={"d":dict(body=self.body,title="Smith")})
        def at(s,last=False):
            start=(self.body.rindex if last else self.body.index)(s)
            return ["d","body",start,start+len(s),s]
        self.at=at
        def tagged(w,y,last):
            return dict(type="claim",claim=dict(refs=[at(self.body)],pins=dict(subject=[at("Smith",last)],
                        relation=[at("joined",last)],value=at(w),scope=[at(y)])))
        self.x=[tagged("2003","The Fire College",False),tagged("The Fire College","2003",False)]
        self.y=[tagged("2009","Fox",True),tagged("Fox","2009",True)]
        self.reg={"steps":[dict(accepted=[x["claim"]]) for x in self.x]}
        self.tag=self.x[1]["claim"]

    def test_token(self):
        self.assertFalse(tokens(self.c,[self.at("Sm")]))
        self.assertEqual(tokens(self.c,[self.at("Sm"),self.at("ith")]),tokens(self.c,[self.at("Smith")]))
        self.assertNotEqual(tokens(self.c,[self.at("Smith",True)]),tokens(self.c,[self.at("Smith")]))
        self.assertFalse(tokens(self.c,[self.at("200")]))
    def test_alias(self):
        self.assertTrue(alias(self.at("The Fire College"),self.at("Fire College")))
        self.assertTrue(alias(self.at("The Fire"),self.at("The Fire College")))
        self.assertFalse(alias(self.at("Fire"),self.at("The Fire College")))
        self.assertFalse(alias(self.at("Smith"),self.at("Smith",True)))
    def test_contact(self):
        self.assertTrue(contact(self.c,self.tag,self.tag,False))
        x=deepcopy(self.tag)
        x["pins"]["value"]=self.at("Fire College")
        self.assertFalse(contact(self.c,self.tag,x,False))
        self.assertTrue(contact(self.c,self.tag,x,True))
        x["pins"]["relation"]=[self.at("joined",True)]
        self.assertFalse(contact(self.c,self.tag,x,True))
        x=deepcopy(self.tag)
        x["pins"]["subject"]=[self.at("2003")]
        self.assertFalse(contact(self.c,self.tag,x,False))
        x=deepcopy(self.tag)
        x["pins"]["scope"]=[]
        self.assertFalse(contact(self.c,self.tag,x,False))
        x=deepcopy(self.tag)
        x["refs"]=[]
        self.assertFalse(contact(self.c,self.tag,x,True))
    def test_link(self):
        self.assertTrue(link(self.c,self.x))
        self.assertFalse(link(self.c,[self.y[0],self.x[1]]))
        self.assertFalse(link(self.c,[dict(type="absent"),self.x[1]]))
        self.x[1]["claim"]["pins"]["scope"]=[]
        self.assertFalse(link(self.c,self.x))
    def test_rules(self):
        for v in (self.x,self.y,[self.y[0],self.x[1]]):
            d=decisions(self.c,v,[self.reg]*2,[.49,.51])
            self.assertEqual(d["choice"]["probe"],[False,True])
            self.assertEqual(d["choice"]["probe&"],[False,False])
            self.assertEqual(d["choice"]["H&year"],[v[0]==self.x[0],v==self.x])
        missing=decisions(self.c,[{"type":"unattributed"},self.x[1]],[self.reg]*2,[None,.7])
        self.assertEqual(missing["choice"]["W&year"],[False,False])
    def test_construct(self):
        f={"a":dict(requests=[dict(b=dict(year=self.at(y))) for y in ("2003","2009")])}
        fold={"a.0":self.x,"a.1":self.y}
        bundle=controls(f,fold)
        self.assertEqual(list(bundle["a.0"]),list(MUTATIONS))
        q=list(bundle["a.0"].values())
        self.assertEqual(q[1],[self.x[0],self.y[1]])
        self.assertEqual(q[4][1]["claim"]["pins"]["subject"],[self.at("2003")])
        self.assertEqual(q[5][1]["claim"]["pins"]["scope"],[])
        self.assertEqual(self.tag["pins"]["scope"],[self.at("2003")])
        missing=controls(f,{"a.0":self.x,"a.1":[dict(type="unattributed")]*2})
        self.assertNotIn("claim",list(missing["a.1"].values())[4][1])
