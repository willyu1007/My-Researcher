from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from io import BytesIO
from hashlib import sha256
import json
import tarfile
from hybrid import records,archives,table_stats


def agent_table():
    return {"url":"ref","title":"Events","header":[["Year",[]],["Result",[]]],
            "data":[[["2000",[]],["a",["/wiki/A"]]],[["2005",[]],["b",["/wiki/B"]]]]}


class TestHybrid(TestCase):
    def test_minimum_projection(self):
        r=records([{"question":"original","table_id":"foo","answer-text":"do not use","question_id":2}])
        self.assertEqual(r,[("foo","original")])
        with self.assertRaises(ValueError):
            records([{"question":"text","table_id":"../nonlocal"}])
    def test_archive(self):
        def run(files):
            with TemporaryDirectory() as tmp:
                source=Path(tmp)/"demo.tar.gz"
                with tarfile.open(source,"w:gz") as f:
                    for n,s in files:
                        h=tarfile.TarInfo(n)
                        h.size=len(s)
                        f.addfile(h,BytesIO(s))
                return archives(source,{"foo"},"root",sha256(source.read_bytes()).hexdigest())
        files=[("root/request_tok/foo.json",b'{"A":"B"}'),("root/tables_tok/foo.json",b'{"C":"D"}'),
               ("root/request_tok/other.json",b'not parsed'),("root/alt/foo.json",b'not parsed')]
        q,t=run(files)
        self.assertEqual(t,{"foo":{"C":"D"}})
        self.assertEqual(q,{"foo":{"A":"B"}})
        with self.assertRaises(ValueError):
            run(files+files[:1])
    def test_rows(self):
        t=agent_table()
        details=table_stats(t,{"/wiki/A":"a","/wiki/B":"b"})
        self.assertTrue(details["rectangular"])
        self.assertEqual(details["n"],2)
        self.assertEqual(details["missing"],0)
        self.assertEqual(details["links"],2)
        t["data"][1]=t["data"][1][:1]
        self.assertFalse(table_stats(t,{})["rectangular"])
