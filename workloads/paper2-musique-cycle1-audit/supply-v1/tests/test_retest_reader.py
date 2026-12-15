from unittest import TestCase
from retest_reader import plan,closed,roles_for
from swap_rules import LOCAL
import span_audit


class TestRetestReading(TestCase):
    def test_choice_invariant(self):
        item=dict(id="a",question="What year is associated with a rare object?",
                  steps=["Name rare object?", "Year of #1?"],
                  pool={str(i):dict(title=str(i),body="rare object" if i==8 else "nothing") for i in range(10)})
        queue=plan({"a":item})["a"]
        self.assertEqual((len(queue),queue[0]),(4,"8"))
        item["pool"]=dict(reversed(list(item["pool"].items())))
        self.assertEqual(plan({"a":item})["a"],queue)
        item["pool"].pop("3")
        with self.assertRaises(ValueError):
            plan({"a":item})

    def test_missing_kept_and_year_excluded(self):
        c=dict(pool={},steps=["First?","Next #1?"],question="What?")
        src=[dict(steps=[{},{}])]*2
        out=closed("t",c,[dict(type="absent"),dict(type="blocked")],src,{})
        self.assertEqual(set(out["choice"]),set(LOCAL)|{k+"&" for k in LOCAL})
        self.assertNotIn("link",out)
        self.assertTrue(all(v==[False,False] for v in out["choice"].values()))
        self.assertEqual(out["status"],["absent","blocked"])
        self.assertEqual(roles_for("second"),{"elm":51616116,"fern":51616117})
        self.assertEqual(set(roles_for("first").values()),{51616114,51616115})
        self.assertNotIn("retest",span_audit.SEED)
