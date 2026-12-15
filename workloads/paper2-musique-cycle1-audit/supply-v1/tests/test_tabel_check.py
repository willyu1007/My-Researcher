from unittest import TestCase
from copy import deepcopy
from test_tabel import source
from collections import Counter
import tabel
from tabel_check import confirm
from public_sample import sha
import json


class TestSecondParser(TestCase):
    def test_certs(self):
        r=source()
        r["tableData"].reverse()
        r["tableData"][1][1]["text"]=" A value with  spaces . "
        data=json.dumps(r).encode()
        v=tabel.adapt(10,r,set(),sha(data),Counter())[0]
        self.assertEqual(confirm(v,data)["private"],3)
        for k,n in (("raw","shift"),("row",2),("text","a")):
            item=deepcopy(v)
            item["rows"][0][k]=n
            with self.assertRaises(ValueError):
                confirm(item,data)
        with self.assertRaises(ValueError):
            confirm(v,data+b" ")
