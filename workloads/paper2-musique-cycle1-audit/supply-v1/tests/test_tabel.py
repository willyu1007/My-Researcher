from unittest import TestCase
from copy import deepcopy

import tabel
from annual import single
from test_annual import tab
from collections import Counter


def source(title="Event",pid=2,phrase="Code"):
    def cell(s):
        return dict(subtableID=-1,text=str(s),tdHtmlString='<td colspan="1" rowspan="1"/>',cellID=0)
    header=[[cell("Year"),cell("Label")]]
    rows=[[cell(2000+i),cell(f"{phrase} {i}")] for i in range(6)]
    return dict(pgTitle=title,pgId=pid,tableId=3,numHeaderRows=1,numDataRows=6,numCols=2,
                tableHeaders=header,tableData=rows)


class TestTableAdapter(TestCase):
    def test_serialization(self):
        s=source()
        z,reason=tabel.adapt(2,s,set(),"hash",Counter())
        self.assertEqual(reason,"candidate")
        self.assertEqual((z["i"],z["page"],z["id"],z["col"]),(2,2,3,1))
        self.assertEqual(z["rows"][2]["row"],2)
        self.assertIn("<Td> Code 2 </Td>",z["rows"][2]["raw"])
        for k,v in (("subtableID",0),("tdHtmlString","<td rowspan = '2'>"),
                    ("text","<tag>"),("tdHtmlString",'<td ColSpan=3>')):
            q=deepcopy(s)
            q["tableData"][3][1][k]=v
            self.assertIsNone(tabel.adapt(2,q,set(),"x",Counter())[0])
        del s["tableHeaders"][0][0]
        self.assertIsNone(tabel.adapt(2,s,set(),"x",Counter())[0])

    def test_cross_source(self):
        prev=single(0,tab([(y,"Code "+str(y-2000)) for y in range(2000,2005)]),set(),Counter())
        seq=[source("other",3),source("Happy",4,"New"),source("HAPPY !",5,"More"),source("Z",4,"Other")]
        items,status=tabel.scan(((j,s,str(j)) for j,s in enumerate(seq)),set(),[prev])
        self.assertEqual(len(items),1)
        self.assertEqual(items[0]["title"],"Happy")
        self.assertEqual(status["counts"]["row_conflict"],1)
