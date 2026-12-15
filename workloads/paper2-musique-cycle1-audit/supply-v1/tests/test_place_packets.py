import json
from unittest import TestCase
import place_form as f
import place_packets as p


def samples(t):
    def clause(r):
        a,b=r["places"]
        c,d=r["years"]
        name,year=r["want"]
        return f"Choose {a} or {b}, in {c} or {d}. Please get my population estimate {r['places'].index(name)*'now '}for sure {r['years'].index(year)*'please '}then."
    return [clause(q) for q in t["tasks"]]


class Tests(TestCase):
    def test_arms(self):
        p1,ids=p.writers()
        self.assertEqual(len(p1),96)
        for task in p1.values():
            self.assertEqual(sorted(p.indices(t) for t in task["tasks"]),[(0,0),(0,1),(1,0),(1,1)])
            rows=samples(task)
            self.assertEqual(f.parse(task,json.dumps(rows).encode()),rows)
            with self.assertRaises(ValueError):
                f.parse(task,json.dumps([s.replace(task["tasks"][0]["places"][0],"") for s in rows]).encode())

    def test_orientations(self):
        task=p.writers()[0]["w01"]
        for row,q in zip(task["tasks"],samples(task),strict=True):
            pair=[dict(name="South City"),dict(name="North Valley")]
            words=set()
            for z in range(4):
                a=p.render(q,row,pair,z)
                self.assertIn(pair[z//2]["name"],a)
                words.add(a)
            self.assertEqual(len(words),4)

    def test_copy(self):
        r={"records":{"e":dict(key="A"),"v":dict(population="208"),"w":dict(population="323")}}
        task=dict(kind="read",cases=[r])
        f.parse(task,b'[["e","w","323","v","208"]]')
        with self.assertRaises(ValueError):
            f.parse(task,b'[["e","w","208","v","208"]]')
