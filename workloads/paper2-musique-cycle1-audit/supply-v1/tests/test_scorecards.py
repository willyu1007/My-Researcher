from copy import deepcopy
from unittest import TestCase
from scorecards import build, cases, examine, perturbations
from scorekeys import decode, verify, solve, effect


class TestCards(TestCase):
    def setUp(self):
        self.rows=[dict(player="testabc",position="SS",year=y,team="ABC",b=10+j,f=20+j,ab=22+j,po=22-j)
                   for j,y in enumerate((1965,1966,1967))]
        self.bats={10+j:dict(playerID="testabc",yearID=str(r["year"]),stint="1",lgID="AL",teamID="ABC",
                              AB=str(r["ab"])) for j,r in enumerate(self.rows)}
        self.fields={20+j:dict(playerID="testabc",yearID=str(r["year"]),stint="1",lgID="AL",teamID="ABC",
                                PO=str(r["po"]),POS="SS") for j,r in enumerate(self.rows)}

    def test_answers_and_omissions(self):
        for language in (0,1):
            for i,source in enumerate(self.rows):
                c,slots,raw=build(self.rows,language,i)
                self.assertEqual(len(c["pool"]),6)
                decoded=verify(c,slots,raw,self.bats,self.fields)
                self.assertEqual(solve(decoded,source["ab"]),(source["year"],source["po"]))
                self.assertEqual(perturbations(decoded,source["ab"]),((None,None),(source["year"],None)))
                jobs=examine(c,slots,i)
                self.assertEqual(len(jobs),6)
                for name,a,b,expected in jobs:
                    self.assertIs(effect(decoded,source["ab"],a,b),expected)

    def test_mapping_and_coordinate_tamper(self):
        c,slots,raw=build(self.rows,1,0)
        claim=slots[0][0]
        decoded=verify(c,slots,raw,self.bats,self.fields)
        p=claim["pins"]["value"][0]
        wrong=deepcopy(raw)
        wrong[p]=("B",12)
        with self.assertRaises(ValueError):
            verify(c,slots,wrong,self.bats,self.fields)
        moved=deepcopy(slots)
        moved[0][0]["pins"]["subject"][0][2]+=1
        with self.assertRaises(ValueError):
            verify(c,moved,raw,self.bats,self.fields)
        case=deepcopy(c)
        case["pool"][p]["body"]=case["pool"][p]["body"].replace("1965","1970")
        with self.assertRaises(ValueError):
            verify(case,slots,raw,self.bats,self.fields)
        self.assertFalse(effect(decoded,22,slots[1][0],slots[1][1]))
        self.assertFalse(effect(decoded,22,slots[1][0],slots[0][1]))
        self.assertFalse(effect(decoded,22,slots[0][0],slots[1][1]))
