import unittest
import reader as r
C=dict(id="id",question="Where in 2002?",steps=["Who travelled?","Where was #1 in 2002?"],
       pool={"p01":dict(title="File",body="The passenger was Zoë."),
             "p02":dict(title="Zoë",body="Was in A in 2002. Was in B in 1999. Was in A in 2003.")})
ROW="""put(1,S("Named passenger", B(1,"passenger","was","Zoë","The passenger was Zoë.")),
S("Named in title with correct year",B(2,T,("Was in",1),("A",1),[T,"Was in A in 2002."],"2002"),
against=[X("2002","2002","1999","Same person at another time",B(2,T,("Was in",2),"B",[T,"Was in B in 1999."],"1999"))]))"""

class Location(unittest.TestCase):
    def test_resolve_only_the_requested_occurrence(self):
        loc=r.locate(C,2,("A",2))
        self.assertEqual(loc,["p02","body",43,44,"A"])
        self.assertEqual(r.locate(C,2,r.T),["p02","title",0,3,"Zoë"])
        self.assertEqual(r.locate(C,2,(1,"body","Zoë")),["p01","body",18,21,"Zoë"])
        for t in ["A",("A",3),"aAa","",("Was",0)]:
            with self.assertRaises(ValueError):
                r.locate(C,2,t)

    def test_valid_and_invalid_semantic_envelopes(self):
        row=r.parse([C],ROW)[0]
        self.assertEqual(row["tier"],"qualified")
        self.assertEqual(row["steps"][1]["accepted"][0]["pins"]["scope"][0][4],"2002")
        self.assertEqual(row["steps"][1]["incompatible"][0]["pins"]["value"][2],25)
        for bad in [ROW.replace('"2002"],','"2002"],').replace('],"2002")','])'),
                    ROW.replace('T,"Was in A','"Was in A'), ROW.replace('"2002","2002"','"y2002","2002"'),
                    ROW.replace('("A",1)','("A",2)'),ROW.replace("The passenger was Zoë.","The passenger was"),
                    ROW.replace("1999\",\"Same","2002\",\"Same"),ROW+ROW, "put(1,M('absent'),I('inapplicable',2,'1999'))",
                    "put(1,D('blocked'),D('blocked'))", "put(1, M('x'), __import__('sys'))"]:
            with self.assertRaises(ValueError,msg=bad): r.parse([C],bad)
        self.assertEqual(r.parse([C],"put(1, M('absent'), D('blocked'))")[0]["tier"],"missing")
        self.assertEqual(r.parse([C],"put(1, I('wrong',1,'was'),D('blocked'))")[0]["tier"],"inapplicable_only")
        self.assertEqual(r.parse([C],"put(1, A('two live readings'),D('blocked'))")[0]["tier"],"ambiguous")
        self.assertEqual(r.parse([C],"put(1, U('cannot judge'),D('blocked'))")[0]["tier"],"unresolved")

    def test_judge_must_review_every_bundle_even_if_retaining_first_view(self):
        a=r.parse([C],ROW)[0]
        d=r.parse([C],"put(1, M('absent'), D('blocked'))")[0]
        lists=[{"id":"id","self":d,"A":d,"B":a}]
        why="An explicit location and name resolve the previous gap"
        for source in ["decide(1,'x','V')","decide(1,'x','VVVZ')","decide(1,'','VVX')", ROW]:
            with self.assertRaises(ValueError):r.parse([C],source,comparison=lists)
        old=r.parse([C],f"decide(1,'{why}','VVX')",comparison=lists)[0]
        self.assertEqual(old["record"],d)
        new=r.parse([C],ROW.replace("put(1,",f"decide(1,'{why}','VVX',"),comparison=lists)[0]
        self.assertEqual(new,dict(id="id",record=a,verdict="VVX",why=why))

    def test_snapshot_every_checked_edit_and_refuse_reseal(self):
        from tempfile import TemporaryDirectory
        from pathlib import Path
        import json
        with TemporaryDirectory() as td:
            p=Path(td)
            p.joinpath("cases.json").write_text(json.dumps([C]))
            p.joinpath("work.txt").write_text(ROW.replace("Zoë","Mary"))
            with self.assertRaises(ValueError):r.run(p,["seal"])
            p.joinpath("work.txt").write_text(ROW)
            r.run(p,["seal"])
            with self.assertRaises(ValueError):r.run(p,["seal"])
            self.assertEqual(json.loads((p/"return.jsonl").read_text())["tier"],"qualified")
            self.assertEqual(len(list((p/"attempts").glob("*.txt"))),2)
