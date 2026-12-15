import unittest
import json
import registry
import reader
from test_registry import setup_book


class Blinded(unittest.TestCase):
    def test_reviewer_never_sees_reasons_and_preserves_h(self):
        import verify_claims as verify
        c,_,x,y,z,r,city=setup_book()
        s=reader.record(c,[reader.support("secret",y),reader.support("city",city)])
        a = verify.anonymous(c,s)
        self.assertEqual(a,dict(id="q",claims=[y,city]))
        rows=verify.parse([c],[a],'mark(1,"UV","Genuine unresolved reading")')
        self.assertEqual(rows[0]["votes"],"UV")
        for bad in ('mark(1,"V-","unsupported")','mark(2,"U-","duplicate")',
                    'mark(1,"VV","")','mark(1,"VV","why")\nmark(1,"VV","why")',
                    'print(1,"VV","why")','mark(1,"V","why")','mark(1,"VV",str(1))'):
            with self.assertRaises(ValueError):
                verify.parse([c],[a],bad)
        a["claims"][1]=None
        v=verify.parse([c],[a],'mark(1,"V-","no source for next")')
        self.assertEqual(v[0]["votes"],"V-")

    def test_semantic_seal_replay_rejects_modification(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from contextlib import redirect_stdout
        from io import StringIO
        import verify_claims as verify
        from chain import inputs
        c,_,x,y,z,r,city=setup_book()
        with TemporaryDirectory() as tmp,redirect_stdout(StringIO()):
            p=Path(tmp)
            (p/"cases.json").write_text(json.dumps([c]))
            (p/"claims.json").write_text(json.dumps([dict(id="q",claims=[y,None])]))
            pins=inputs(p)
            (p/"work.txt").write_text('mark(1,"VV","intent")')
            with self.assertRaises(ValueError):
                verify.run(p,["check"])
            (p/"work.txt").write_text('mark(1,"V-","complete then missing")')
            verify.run(p,["check"])
            verify.run(p,["seal"])
            with self.assertRaises(ValueError):
                verify.run(p,["seal"])
            out=verify.inspect(p,pins)
            self.assertEqual(out["blocked_checks"],1)
            self.assertEqual(out["records"][0]["votes"],"V-")
            (p/"work.txt").write_text('mark(1,"L-","changed")')
            with self.assertRaises(ValueError):
                verify.inspect(p,pins)

    def test_rerandomized_join_roundtrips_exact_coordinates(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from contextlib import redirect_stdout
        from io import StringIO
        import packets, adjudicate
        from verify_claims import run
        c=setup_book()[0]
        with TemporaryDirectory() as d,redirect_stdout(StringIO()):
            root=Path(d)
            for folder in ("protocol","checks"):
                (root/folder).mkdir()
            for stage in ("read","judge"):
                (root/f"protocol/{stage}.md").write_text("blind")
            tasks = {"t":("q",["p02","p01"])}
            meta = {"q":{"links":["src"]}}
            log=packets.issue(root,"read",{"q":c},meta,tasks,4)
            data=next(iter(log["index"].values()))
            n=list(data["to_source"].values()).index("p01")+1
            work = f'put(1,S("secret",B({n},("Ada",1),("won",1),("Ada",1),"Ada won in 2018.","2018")),D("dep"))'
            work = work.replace('D("dep")','M("absent")')
            src=root/"private/read/r01"
            (src/"work.txt").write_text(work)
            reader.run(src,["seal"])
            record,out=adjudicate.replay(root,"read",{"q":c},tasks)
            self.assertEqual(record["t"]["steps"][0]["accepted"][0]["refs"][0][0],"p01")
            adjudicate.issue_judges(root,"judge",{"q":c},meta,tasks,record,762)
            folder=root/"private/judge/j01"
            self.assertNotIn("secret",(folder/"claims.json").read_text())
            (folder/"work.txt").write_text('mark(1,"V-","2018 correct then missing")')
            run(folder,["seal"])
            result,_=adjudicate.replay(root,"judge",{"q":c},tasks,record)
            self.assertEqual(result["t"]["votes"],"V-")

    def test_match_independent_delivery_digests(self):
        from adjudicate import match
        history={"r03":dict(sha256="abc")}
        match(history,{"r03":["abc","no exception"]})
        for bad in ({"r04":["abc","none"]},{"r03":["tampered","none"]},{}):
            with self.assertRaises(ValueError):
                match(history,bad)
