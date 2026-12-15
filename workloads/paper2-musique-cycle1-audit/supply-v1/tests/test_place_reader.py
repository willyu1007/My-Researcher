from unittest import TestCase
import place_reader as r
import place_packets as p
from test_places import join,town


class Read(TestCase):
    def test_shape(self):
        for raw in ('["","","999"]','["1","3","053"]'):
            self.assertEqual(r.decode(raw)["kind"],"array")
        for bad in ('["a","b",33]','[]','"Hi"','["a","b","1,000"]','["a","b","33"] more'):
            self.assertEqual(r.decode(bad)["kind"],"bad")
        self.assertEqual(r.decode("null")["kind"],"null")

    def test_worlds(self):
        d=join(town(1,"Hill city",50),town(2,"Cove town",60))[0]
        a=p.writers()[0]["w49"]["tasks"][0]
        row=dict(i=0,z=1,t=a,text="Rivergate town or Oakbrook city? Report 2016, not 2019.")
        q=r.jobs(d,[row])
        self.assertEqual(len(q),6)
        self.assertTrue(all(len(v["records"])==(4 if k.endswith("/leaf") else 6) for k,v in q.items()))
        self.assertFalse(any("want" in str(v) or "flip" in str(v) for v in q.values()))
        s=r.material(q)
        self.assertEqual(s,r.material(q))
        with self.assertRaises(ValueError):
            r.check_order(q,[],False)
