from unittest import TestCase
import retest_frame as R
from queries import titles


def demo(q,stamp):
    return dict(question=q,id=stamp,pool=[("Lead "+stamp+str(i),"Role "+stamp+" "+str(i)+" She appeared in 1993 and 2001.") for i in range(10)])


class TestRetestFrame(TestCase):
    def test_layer(self):
        r=demo("Which artist appeared alongside this character in 1995?","alpha")
        self.assertEqual(R.layer(r),"specific")
        self.assertEqual(R.layer(demo("Who is governor of the province?","x")),"cue")
        self.assertEqual(R.layer(demo("Which river passes the stadium?","y")),"other")
        self.assertEqual(R.layer(dict(r,pool=[("x","title")] )),"cue")
    def test_draw(self):
        rows=[demo("Where is the capital of the city "+t+"?","city"+t) for t in ("A","B","C","D")]
        for v in rows:
            v["id"]="hidden"
        rec,log=R.proof(rows,[0,1,2,3],{1},titles("Lead-cityD0"))
        self.assertEqual(rec["selected"],[0,2])
        self.assertEqual(log["stages"],{"packed_before":4,"old_study":1,"overlap":1,"kept":2})
        self.assertEqual(log["upper"],2)
        with self.assertRaises(ValueError):
            R.proof(rows,[0,0,1,3],{1},set())
