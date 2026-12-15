from unittest import TestCase
from hybrid_frame import title,render,release,seen


class TestFrame(TestCase):
    def setUp(self):
        self.t=dict(url="root",title="Roll",section_title="Season",header=[["Year",[]],["Winners",[]]],
             data=[[[str(1990+i),[]],[x,["/wiki/"+x]]] for i,x in enumerate("ABCDEF")])
        self.p={"/wiki/"+x:"This is "+x for x in "ABCDEF"}
        self.r=lambda n=9:release(self.t,self.p,2,"Who founded the winner in 1993?",n)
    def test_text(self):
        self.assertEqual(title("/wiki/M%C3%BCller_Bay"),"Müller Bay")
        self.assertFalse(title("http://example.org/wiki/X"))
        self.assertEqual(render(self.t).splitlines()[:3],["Season","Year | Winners","1990 | A"])
        self.t["data"][2][0][0]="c | d"
        self.assertFalse(render(self.t))
    def test_choice(self):
        r=self.r(1)
        self.assertEqual(r["pool"][1],("D",self.p["/wiki/D"]))
        self.p["/wiki/A"]="1993 founded winner"
        self.assertEqual(self.r(1)["pool"][1],r["pool"][1])
        self.p["/wiki/D"]=" "
        self.assertFalse(self.r())
    def test_resources(self):
        self.p["/wiki/A"]=self.p["/wiki/D"]
        r=self.r()
        self.assertEqual(len(r["pool"]),6)
        self.assertIn("D",[t for t,s in r["pool"]])
        x=seen(r)
        self.assertFalse(x.isdisjoint(seen(dict(r,question="other",pool=[]))))
        self.assertFalse(x.isdisjoint(seen(dict(r,url="different",pool=[]))))
