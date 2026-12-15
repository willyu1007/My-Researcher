from unittest import TestCase
from test_places import town,join
import place_scores as s
import place_packets as p
import place_fit as fit
import places


class Check(TestCase):
    def setUp(self):
        self.deck=join(town(1,"Hill city",50),town(2,"Cove town",60))[0]

    def test_answer(self):
        case=dict(i=0,z=2)
        a,b=(s.truth(self.deck,case,f) for f in (False,True))
        self.assertEqual(a[0],b[0])
        self.assertNotEqual(a[1],b[1])
        good=s.compare(a,a,True)
        self.assertTrue(good["match"])
        self.assertTrue(good["rival"])
        self.assertTrue(s.compare(a,a[:3],False)["match"])
        self.assertFalse(s.compare(a,None,False)["match"])
        self.assertFalse(s.compare(a,b[:3],False)["match"])
        self.assertTrue(s.compare(a,a[:3]+b[3:],True)["match"])
        self.assertFalse(s.compare(a,a[:3]+b[3:],True)["rival"])

    def test_budget(self):
        seats=places.ledger(self.deck[0],0,False)
        for z in range(4):
            for k in "RCD":
                order=s.route(seats,self.deck[0],z,k)
                self.assertEqual(sorted(order),list(range(6)))
                responses=[s.assess(seats,self.deck[0],i,order) for i in range(4)]
                self.assertTrue(responses[z]["whole"])
                self.assertEqual(sum(r["first"] for r in responses),2)
                self.assertEqual(sum(r["whole"] for r in responses),1)
                self.assertEqual(sum(r["last"] for r in responses),2)
                self.assertTrue(responses[z^{"R":1,"C":2,"D":3}[k]]["last"])

    def test_date(self):
        from test_place_packets import samples
        t=p.writers()[0]["w49"]
        book={"w49":samples(t)}
        model={"weights":[],"constant":0}
        rows=s.interpreter(p.items(book),model,{})
        v=s.run_decks(self.deck*4,book,rows,model,{})
        self.assertEqual(v["flow"]["queries"],16)
        self.assertEqual(v["panels"]["real/both/fair"]["whole"],4.)
        self.assertEqual(v["panels"]["switch/both/order_C"]["last"],8.)

    def test_bound(self):
        from test_place_packets import samples
        t=p.writers()[0]["w49"]
        book={"w49":samples(t)}
        model={"weights":[],"constant":0}
        for i in range(4):
            if p.indices(t["tasks"][i])[1]==1:
                book["w49"][i]={"skip":"not used"}
        rows=s.interpreter(p.items(book),model,{})
        s.run_decks(self.deck*4,book,rows,model,{})

    def test_two_worlds(self):
        row=dict(i=0,z=1,a="w49",j=0,text="Rivergate town over Oakbrook city in 2019, not 2016",
                 t=p.writers()[0]["w49"]["tasks"][0])
        a,b=(s.truth(self.deck,row,i) for i in (False,True))
        base=dict(kind="array",response=a[:3])
        ledger={"0/both/real":base,"0/both/leaf":base,"0/both/switch":dict(kind="array",response=b[:3])}
        out=s.qwen(self.deck,[row],ledger)
        self.assertEqual(out["cells"]["both/leaf"]["match"],0)
        self.assertEqual(out["cells"]["both/leaf"]["answer"],1)
        self.assertEqual(out["cells"]["both/both"]["match"],2)
        self.assertEqual(out["cells"]["simple/both"]["unserved"],2)
        self.assertEqual(out["paired"]["both"]["match_11"],1)
        self.assertEqual(out["paired"]["both"]["answer_changed"],1)
        self.assertEqual(out["cells"]["both/leaf"]["wrong_place"],1)
