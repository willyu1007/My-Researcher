from unittest import TestCase
from itertools import combinations
from random import Random
from sports import entries, matching, certify, select


class TestSports(TestCase):
    def fake(self,season,ab,po,pos="SS"):
        return dict(player="L",position=pos,year=season,ab=ab,po=po,b=season,f=100+season,team="X")

    def test_duplicate_source_year_discards(self):
        r=dict(playerID="L",yearID="2001",teamID="X",lgID="NL",stint="1",rownames="1")
        b=dict(r,AB="14")
        f=dict(r,POS="SS",PO="10")
        self.assertEqual(len(entries([b],[f])[0]),1)
        self.assertFalse(entries([b,b],[f])[0])
        self.assertFalse(entries([b],[f,f])[0])
        self.assertFalse(entries([b],[dict(f,stint="2")])[0])
        self.assertFalse(entries([b],[dict(f,teamID="Y")])[0])
        self.assertFalse(entries([b],[dict(f,PO="")])[0])

    def test_augment(self):
        rows=[self.fake(1,12,8),self.fake(2,12,9),self.fake(3,13,8)]
        s,c=matching(rows)
        self.assertTrue(certify(rows,s,c))
        self.assertEqual({v["year"] for v in s},{2,3})
        with self.assertRaises(ValueError):
            certify(rows,s,[])

    def test_equal_cost(self):
        rng=Random(7)
        for j in range(200):
            values=[self.fake(i,rng.randrange(4),rng.randrange(4)) for i in range(8)]
            opt=max(len(C) for n in range(5) for C in combinations(values,n)
                    if len({r["ab"] for r in C})==len({r["po"] for r in C})==n)
            self.assertEqual(len(matching(values)[0]),opt)

    def test_no_cross_position(self):
        rows=[self.fake(1,12,8),self.fake(2,13,9,"P")]
        chosen,details=select(rows)
        self.assertFalse(chosen)
        rows.append(self.fake(3,14,11))
        chosen,details=select(rows)
        self.assertEqual(len(chosen["L"]),2)
        self.assertEqual({r["position"] for r in chosen["L"]},{"SS"})
