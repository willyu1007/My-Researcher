from unittest import TestCase
from pointer import bind, parse
from copy import deepcopy
import json


class TestPinning(TestCase):
    def setUp(self):
        self.case=dict(id="x",steps=["A?","B #1?"],pool={"p01":dict(title="City",body="Z won in 2005; Z won in 2020.")})
        self.row=dict(id="x",pins=[["p01","body",15,16,"Z"],None])
        self.item=dict(s=["@title"],r=[["body","won",2]],c=["2020"])

    def test_single_occurrence_and_missing(self):
        r=bind(self.case,self.row["pins"][0],self.item)
        self.assertEqual(r["claim"]["pins"]["value"],self.row["pins"][0])
        self.assertEqual(r["claim"]["pins"]["relation"][0][2],17)
        miss=parse([self.case],[self.row],json.dumps([[{"missing":"no predicate"},None]]))
        self.assertEqual(miss[0]["steps"][0]["type"],"unattributed")

    def test_repeated_or_moved_literal_fails(self):
        with self.assertRaises(ValueError):
            bind(self.case,self.row["pins"][0],dict(self.item,r=["won"]))
        with self.assertRaises(ValueError):
            bind(self.case,self.row["pins"][0],dict(self.item,value="2011"))
        with self.assertRaises(ValueError):
            parse([self.case],[self.row],json.dumps([[None,None]]))
        drift=deepcopy(self.row)
        drift["pins"][0][2]=14
        with self.assertRaises(ValueError):
            parse([self.case],[drift],json.dumps([[self.item,None]]))
