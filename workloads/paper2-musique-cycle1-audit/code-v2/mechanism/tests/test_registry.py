import unittest
from copy import deepcopy
import registry as reg
import reader

def setup_book():
    c = dict(id="q", steps=["Who won in 2018?", "Where was #1 born?"],
             question="Where was the 2018 winner born?",
             pool={"p01":dict(title="Meet",body="Ada won in 2018. Ada won in 2019. Eve won in 2020."),
                   "p02":dict(title="Bio",body="Ada was born in Lima.")})
    b = lambda *a:reader.assertion(c,*a)
    x = b(1,("Ada",1),("won",1),("Ada",1),"Ada won in 2018.","2018")
    y = b(1,("Ada",1),"won in 2018",("Ada",1),"Ada won in 2018.","in 2018")
    z = b(1,("Ada",2),"won in 2019",("Ada",2),"Ada won in 2019.","2019")
    r = b(1,"Eve","won in 2020","Eve","Eve won in 2020.","2020")
    city = b(2,"Ada","was born in","Lima","Ada was born in Lima.")
    base = dict(id="q",groups=[dict(step=1,accepted=[x],incompatible=[r]),
                                dict(step=2,accepted=[city],incompatible=[])])
    return c, base, x, y, z, r, city


class Whole(unittest.TestCase):
    def test_only_adjudicated_observed_whole_bundles(self):
        c, base, x, y, z, r, city = setup_book()
        no_scope=deepcopy(y)
        no_scope["pins"]["scope"]=[]
        extra = [(1,"V",x),(1,"V",y),(1,"V",z),(1,"V",no_scope),(1,"F",r),(1,"U",y)]
        new,log = reg.extend(c,base,extra)
        self.assertEqual(log,["already","added","other_occurrence","invalid","F","U"])
        self.assertEqual(base["groups"][0]["accepted"],[x])
        self.assertEqual(new["groups"][0]["accepted"],[x,y])
        self.assertEqual(new["groups"][0]["incompatible"],[r])

    def test_fixed_denominator_without_giving_credit_for_wrong_binding(self):
        c,base,x,y,z,r,city = setup_book()
        book,_=reg.extend(c,base,[(1,"V",y)])
        splice=deepcopy(x)
        splice["pins"]["scope"]=y["pins"]["scope"]
        misbound=deepcopy(z)
        misbound["pins"]["value"]=x["pins"]["value"]
        misbound["refs"]+=x["refs"]
        broken=deepcopy(x)
        broken["pins"]["subject"][0][2]=99
        scope=deepcopy(x)
        scope["pins"]["scope"]=[]
        def score(bundle, votes="VV", repeat=1):
            claims = [dict(bundle,step=1)]*repeat if bundle else []
            selected = list(c["pool"])
            out = dict(id="q", selected=selected, inspected=selected,
                       claims=claims+[dict(city,step=2)])
            return reg.evaluate(c,book,out,2,votes)
        for b in (x,y):
            self.assertIs(score(b)["exact"],True)
        for b in (splice,misbound,r,broken,scope):
            self.assertIs(score(b)["exact"],False)
        self.assertIs(score(splice)["semantic"],True)
        self.assertIs(score(broken)["semantic"],False)
        self.assertIs(score(scope)["semantic"],False)
        self.assertIs(score(misbound,"XV")["semantic"],False)
        self.assertEqual(score(r,"XV")["marks"][0],["incompatible"])
        self.assertIsNone(score(y,"VU")["semantic"])
        self.assertIs(score(x,"LU")["semantic"],False)
        self.assertEqual(score(None,"-V")["fraction"],0.5)
        self.assertEqual(score(x,repeat=2)["fraction"],1)
        self.assertEqual(score(x,repeat=4)["fraction"],0)
        self.assertFalse(reg.material(book,["p01"]))
        self.assertTrue(reg.material(book,["p01","p02"]))

    def test_blinding_is_reversible_and_isolates_shared_sources(self):
        import packets
        c,base,x,y,z,r,city=setup_book()
        other=dict(c,id="j",question="Other",pool={"a":c["pool"]["p01"]})
        cases={"q":c,"j":other}
        meta={"q":dict(links=["src"]), "j":dict(links=["src"])}
        tasks={"q1":("q",["p02","p01"]),"q2":("q",["p02"]),"j1":("j",["a"])}
        groups,views,index=packets.blind(cases,meta,tasks,2026)
        self.assertEqual(len(groups),3)
        self.assertEqual(set(index),set(views))
        self.assertTrue(all(k not in tasks for k in views))
        for k,d in index.items():
            source,ids=tasks[d["task"]]
            self.assertEqual(set(views[k]),{"id","question","steps","pool"})
            self.assertEqual(set(views[k]["pool"]),set(d["to_source"]))
            restored=packets.remap(views[k],source,d["to_source"])
            self.assertEqual(restored,dict(cases[source],pool={s:cases[source]["pool"][s] for s in ids}))
        original=reader.record(c,[reader.support("direct",x),reader.support("direct",city)])
        converted=packets.remap(original,"blind",{"p01":"p02","p02":"p01"})
        self.assertEqual(converted["steps"][0]["accepted"][0]["pins"]["value"][0],"p02")
        self.assertEqual(packets.remap(converted,"q",{"p01":"p02","p02":"p01"}),original)

    def test_old_order_and_total_set_read_requests(self):
        import packets
        c,base,x,y,z,r,city=setup_book()
        mk=lambda item:reader.record(c,[reader.support("a",item),reader.support("b",city)])
        raw={"a":{"q":mk(z)},"b":{"q":mk(y)},
             "f":{"q":{"record":mk(x),"verdict":"VVFV"}}}
        meta={"q":{"swap":True}}
        book=packets.build_books({"q":c},meta,raw)
        self.assertEqual(book["q"]["book"]["groups"][0]["accepted"],[x,y])
        self.assertEqual(book["q"]["log"][0]["state"],"F")
        plans={"q":{"budgets":{"2":{"request":["p01,p02"]}}}}
        self.assertEqual(list(packets.requests(book,plans).values()),[("q",["p01","p02"])])

    def test_issued_view_commit_includes_exact_input_and_attested_source(self):
        import packets, json
        from tempfile import TemporaryDirectory
        from pathlib import Path
        from chain import inputs
        c=setup_book()[0]
        with TemporaryDirectory() as d:
            ext=Path(d)
            (ext/"protocol").mkdir()
            (ext/"checks").mkdir()
            (ext/"protocol/read.md").write_text("bounded")
            tasks = {"t":("q",["p02","p01"])}
            p = packets.issue(ext,"read",{"q":c},{"q":{"links":["x"]}},tasks,381)
            root = ext/"private"/"read"/"r01"
            self.assertEqual(inputs(root),p["inputs"]["r01"])
            self.assertEqual(set(inputs(root)),{"reader.py","cases.json","instructions.md"})
            self.assertNotIn("id=q",(root/"cases.json").read_text())
            self.assertEqual(json.loads((ext/"checks/issued-read.json").read_bytes()),p)
            with self.assertRaises(FileExistsError):
                packets.issue(ext,"read",{"q":c},{"q":{"links":["x"]}},tasks,381)
