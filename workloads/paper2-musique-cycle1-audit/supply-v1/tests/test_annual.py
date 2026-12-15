from unittest import TestCase
from collections import Counter

import annual


def tab(rows,extra="",body=""):
    head="<Tr> <Th> Year </Th> <Th> Label </Th> </Tr>"
    records=" ".join(f"<Tr> <Th> {y} </Th> <Td> {v} </Td> </Tr>" for y,v in rows)
    return "A - wikipedia <H1> X </H1> <Table>"+extra+head+" "+records+body+"</Table>"


class TestAnnual(TestCase):
    def setUp(self):
        self.rows=[(2001+i,"Code "+str(i)) for i in range(7)]

    def test_pin(self):
        doc=tab(self.rows[::-1])
        r=annual.single(4,doc,set(),Counter())
        self.assertEqual((r["title"],r["year"],r["col"]),("A",0,1))
        self.assertEqual([i["y"] for i in r["rows"]],list(range(2001,2008)))
        self.assertEqual([i["text"] for i in r["rows"]],[f"Code {i}" for i in range(7)])
        for f in [r["header"],*r["rows"]]:
            self.assertEqual(doc[f["start"]:f["end"]],f["raw"])
        self.assertIsNone(annual.single(4,doc,annual.queries.titles("a."),Counter()))

    def test_failures(self):
        d=tab(self.rows)
        for bad in (d.replace("<Th> Year","<Th colspan=2> Year"),
                    d.replace("<Td>","<Td rowspan=2>",1),d.replace("Code 4","<Table>X</Table>"),
                    d.replace("2003","2004"),d.replace("Code 3","CODE_2"),d.replace("Code 3","no 1987"),
                    d.replace("Code 3","[Ref]"),d.replace("Code 3","N/A")):
            self.assertIsNone(annual.single(4,bad,set(),Counter()))
        self.assertEqual(len(annual.single(2,d.replace("Code 0","-"),set(),Counter())["rows"]),6)

    def test_dedup(self):
        doc=tab(self.rows)
        small=tab(self.rows[:5])
        pool,stage=annual.screen([small,doc,doc.replace("A -","B -"),doc.replace("A -","C -").replace("Code","Z")],set())
        self.assertEqual([d["i"] for d in pool],[1,3])
        self.assertEqual(stage["counts"]["row_conflict"],1)
        self.assertEqual(stage["sizes"],{"7":2})
