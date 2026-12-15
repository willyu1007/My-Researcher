from unittest import TestCase
from decimal import Decimal as D
import table_years as t

T=(("", "2021","2022","note"),
   ("sales","( $ 1,875 )","$ 22","4"),
   ("parts","$29","$45","10"))
Q=["2021 sales?", "2022 sales?", "Show PARTS 2021","Show parts 2022",
   "sales from 2021 to 2022", "sales from 2022 to 2021"]


class TableYears(TestCase):
    def test_values(self):
        for s in ["43,6","(1.2","1.2*","--3","- (1)","", "5 9","1,284."]:
            self.assertIsNone(t.number(s))
        self.assertEqual(t.number("( $ 1,875 )"),("$","",D(-1875)))
        self.assertEqual(t.number("-1,234.3 %"),("","%",D("-1234.3")))
        self.assertEqual(t.matches("parts, spare",["part","spare"]),["spare"])

    def test_dual(self):
        out=t.measure([(T,Q)],True)
        self.assertEqual(out["two"],2)
        self.assertEqual(out["reversed"],2)
        self.assertEqual(out["paired_shapes"],1)
        self.assertEqual(out["rectangles"],1)
        self.assertEqual(out["sourced"],1)
        self.assertEqual(out["both_one"],4)
        self.assertEqual(out["both_two"],2)
        self.assertEqual(t.measure([(T,Q[1:])],False)["sourced"],0)
        for damaged in ((T[0],T[1],T[2],T[2]),(T[0],T[1],("parts","29","$45","")),
                        (("","2021","2022","2021"),T[1],T[2])):
            self.assertEqual(t.measure([(damaged,Q)],True)["rectangles"],0)

    def test_distinct_units(self):
        table2=(T[0],T[1],("wages","$34","$65",""))
        many=[(T,Q[:2]),(T,Q[1:4]),(table2,Q[:1])]
        out=t.measure(many,True)
        self.assertEqual((out["contexts"],out["tables"],out["questions"]),(3,2,6))
        self.assertEqual((out["table_unique"],out["unique"]),(5,4))
        self.assertEqual(out["two"],0)
        self.assertEqual(out["rectangles"],2)
        self.assertEqual(out["sourced"],1)
