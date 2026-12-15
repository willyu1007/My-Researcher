import json
from unittest import TestCase
import handset as h
import column_pairs
from test_bound_pair import demo
from test_column_pairs import toy


class Handset(TestCase):
    def test_schedules(self):
        views=[column_pairs.worlds(toy(),i,(0,1,0),(2,1)) for i in (2,3,8)]
        for name,data,p,q in (("places",demo(),8,1),
                              ("one",[item for row in views for item in row],4,3)):
            x,k=map(list,zip(*data,strict=True))
            rows=h.order(name,k)
            self.assertEqual(len(rows),p)
            self.assertEqual(len(set(z for r in rows for z in r)),p*q)
            self.assertEqual(rows,h.order(name,list(reversed(k))))
            for group in rows:
                self.assertEqual(len(group),q)
                self.assertEqual(len({v.get("source",v.get("display")) for v in k if v["id"] in group}),q)
            with self.assertRaises(ValueError):h.order(name,k[:-1])
            with self.assertRaises(ValueError):h.order(name,k+k)
            form=h.form(x[0])
            self.assertEqual(set(form),{"input","answer_schema"})
            self.assertEqual(form["input"],x[0]["input"])
            self.assertNotIn(x[0]["id"],json.dumps(form))
            other=dict(x[0],id="abc",expected="no")
            self.assertEqual(form,h.form(other))
            self.assertEqual(form["answer_schema"]["oneOf"][1]["items"]["enum"],
                             ["r1","r2","r3","r4","r5","r6"])
            self.assertEqual(h.route(rows,[]),{})
            first=dict(panel=0,slot=0,choice=["r5","r1"])
            self.assertEqual(h.route(rows,[json.dumps(first)]),{rows[0][0]:first["choice"]})
            for invalid in [[dict(first,x=4)],[{}],[dict(first,panel=-1)],[dict(first,slot=q)],
                            [dict(first,panel=0.)],[dict(first,slot=True)],[first,first]]:
                with self.assertRaises(ValueError): h.route(rows,list(map(json.dumps,invalid)))

    def test_bad_axis(self):
        row=demo()[0][0]
        row["input"]["records"].pop("r5")
        with self.assertRaises(ValueError): h.form(row)

    def test_offsets(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from unittest.mock import patch
        import handset_check as chk
        from hashlib import sha256
        with TemporaryDirectory() as name,patch.dict(h.SETS,{"places":("paired-ledgers",8,1,57)}):
            root=Path(name)
            d=root/"private/paired-ledgers"
            d.mkdir(parents=True)
            files={}
            (root/"checks").mkdir()
            for group,file in zip(zip(*demo(),strict=True),("requests.jsonl","private-references.jsonl"),strict=True):
                raw=b"".join(json.dumps(a).encode()+b"\n" for a in group)
                (d/file).write_bytes(raw)
                files[file]=sha256(raw).hexdigest()
            (d/"manifest.json").write_text(json.dumps(dict(files=files,cases=8)))
            s,report=chk.audit(root,"places")
            directory=root/"private/handset"
            directory.mkdir()
            (directory/"places.bin").write_bytes(s)
            (root/"checks/handset.json").write_text(json.dumps({"places":report}))
            self.assertEqual({item["input"]["question"] for item,k in demo()},
                             {h.read_at(root,"places",i,0)["input"]["question"] for i in range(8)})
            (directory/"places.bin").write_bytes(s[1:])
            with self.assertRaises(ValueError): h.read_at(root,"places",0,0)
