from unittest import TestCase
from hotset import choose, release
from hotpot import fields


class TestHotSet(TestCase):
    def test_choice_and_release(self):
        rows=[{"question":f"What season {i}?", "id":f"t{i}", "pool":[(f"x{i}-{j}",f"v{i}-{j}") for j in range(10)]}
              for i in range(11)]
        rows[-1]["question"]="What prize was it?"
        out,pop=choose(rows,list(range(11)),set(),{"cue":3,"other":1})
        self.assertEqual(len(out),4)
        self.assertEqual(pop["cue"]["N"],10)
        self.assertEqual(out[-1]["title"],"")
        self.assertEqual(set(out[-1]),{"i","question","stratum","title"})
        kept={f"p{t['i']:04d}":dict(t,steps=["A?","B #1?"]) for t in out}
        cases=release(rows,kept)
        self.assertEqual(len(cases),4)
        self.assertEqual(len(cases["p0010"]["pool"]),10)
        rows[3]["pool"][0]=rows[1]["pool"][1]
        with self.assertRaises(ValueError):
            choose(rows,list(range(11)),set(),{"cue":3,"other":1})
