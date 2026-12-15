from unittest import TestCase
from linked import plain, choose_passages, candidates


class TestLinked(TestCase):
    def test_visible_only(self):
        row='On   <a href="no">Lake &amp; Hill</a> at <i>night</i>.<script>unknown()</script>'
        self.assertEqual(plain(row),"On Lake & Hill at night.")

    def test_no_external_queries(self):
        todo={"q":dict(i=0,title="Canal",question="What vessel is involved?",steps=["Where?","When #1?"])}
        mains=[dict(title="Canal",text="A small fleet.",links=["Vessel","dock"],questions=["What vessel is involved?"])]
        pages={"vessel":["Vessel","\\n".join(["A ship with a long enough title and context. " * 2]*3)],
               "dock":["Dock","The pier on the canal and quay have long been active in the settlement."]}
        c,meta=candidates(todo,mains,pages)
        self.assertEqual(c["q"]["pool"]["d01"]["body"],"A small fleet.")
        self.assertLessEqual(len(c["q"]["pool"]),20)
        self.assertEqual(meta["q"]["scanned_pages"],2)
        self.assertEqual(len(set(v["body"] for v in c["q"]["pool"].values())),3)
        self.assertNotIn("links",c["q"])

    def test_caps_and_replay(self):
        rows=[dict(body=f"quoted text {k}",title=str(k%5),score=k,index=k) for k in range(55)]
        a=choose_passages(rows)
        self.assertEqual(len(a),19)
        self.assertEqual(a[0]["score"],54)
        self.assertEqual(a,choose_passages(list(reversed(rows))))
