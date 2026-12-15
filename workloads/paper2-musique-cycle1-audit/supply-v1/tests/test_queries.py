from unittest import TestCase
from pathlib import Path
from tempfile import TemporaryDirectory
import gzip, hashlib, json
from queries import project, title, prose, stratum, article, intake, archive, key_set, titles


def fixture(q,t="Arco , West",items=None):
    if items is None:
        items=["An Arco part. "*7,"Two specific years. "*6]
    return {"question_text":q,"document_text":t+" - Wikipedia <H1> "+t+" </H1> "+
            " ".join("<P> "+s+" </P>" for s in items),"annotations":{"answer":"ignore"},
            "long_answer_candidates":["never read"]}


class TestQueries(TestCase):
    def test_gold_independent_projection(self):
        r=fixture("who led the office when the arch was built")
        self.assertEqual(project(r),project(dict(r,annotations=None,long_answer_candidates=[])))
        self.assertEqual(title(r["document_text"]),"Arco , West")
        self.assertFalse(title("no header"))
        self.assertFalse(title("<H1> Arco </H1>"))
        self.assertTrue(titles("Arco , West") & titles("Arco, west"))
    def test_prose(self):
        s="XyLo "*20
        r=prose(f"<P> {s}</P> <P> {s.upper()}</P> <P> {s} <Table> </P> <P> tiny </P>")
        self.assertEqual(r,[s.strip()])
        parts=["alpha in the first sheet "+str(i)+"z"*95 for i in range(9)]+["omega alpha "*10]
        t=article(*project(fixture("who wrote omega alpha",items=parts)))
        self.assertEqual(len(t["pool"]),8)
        self.assertEqual(t["pool"][0][1],parts[-1].strip())
        self.assertEqual(t["pool"][-1][1],parts[6])
    def test_initial_interrogative_removed(self):
        self.assertEqual(stratum("when did the orbit begin"),"rest")
        self.assertEqual(stratum("in which month did he tour"),"rest")
        self.assertEqual(stratum("in which month did he tour after he won"),"link")
        self.assertEqual(stratum("who worked at the show whose host moved"),"link")
        self.assertIsNone(stratum("how many books about math"))
    def test_inventory(self):
        q="who led the office when it opened"
        a=fixture(q)
        b=fixture("where is it")
        c=fixture("who led it","B",["Ocean "*20,"Light "*20])
        d=fixture("who led it","C",["Peace "*20,"Door "*20])
        e=fixture("which book","D",["Chapter "*17,"Door "*20])
        rows=list(map(project,(a,b,c,d,e)))
        r,stat=intake(rows,titles("D"))
        self.assertEqual(stat["reasons"],{"kept":4,"overlap":1})
        self.assertEqual(len(r["selected"]),2)
        self.assertEqual(stat["upper"],2)
        self.assertEqual(stat["titles"],4)
        self.assertEqual(stat["questions"],4)
        self.assertEqual(len(key_set(article(*rows[0]))),5)
        self.assertRaises(ValueError,intake,rows,set(),[3,1])
    def test_archive(self):
        r=fixture("who wrote that book")
        with TemporaryDirectory() as temp:
            p=Path(temp)/"train.jsonl.gz"
            p.write_bytes(gzip.compress(json.dumps(r).encode()+b"\n"))
            digest=hashlib.sha256(p.read_bytes()).hexdigest()
            self.assertEqual(list(archive(p,digest)),[project(r)])
            with self.assertRaises(ValueError):
                list(archive(p,digest[::-1]))
    def test_spawn_and_parent_agree(self):
        rows=[project(fixture("who went to the festival",t)) for t in ("A", "B")]
        self.assertEqual(intake(rows,set(),workers=2),intake(rows,set()))
