import unittest
from fractions import Fraction as Q
import path_scan as path


class PathScan(unittest.TestCase):
    def test_features_preserve_fields_and_ignore_placeholders(self):
        case = dict(id="q", question="What is the red cedar?", steps=["#1 red sky"],
                    pool={"a":dict(title="red", body="cedar red sky"),
                          "b":dict(title="red cedar", body="red")})
        # Both texts have both words. Only b has red-cedar and only a has red-sky.
        self.assertEqual(path.lines(case), {"a":(1, Q(1, 2)), "b":(1, Q(1, 2))})
        case["pool"]["b"]["title"] = "RED"
        self.assertEqual(path.lines(case)["b"], (Q(1, 3), 0))
        with self.assertRaises(ValueError):
            path.lines(dict(case, answer="cedar"))

    def test_unseen_winners_include_singletons_and_boundary(self):
        v = {"a":(0, 2), "b":(1, 1), "c":(2, 0), "d":(3, -2), "e":(0, 0)}
        data = list(path.enumerate_sets(v, 1))
        self.assertEqual(data, [(("a",),0,2,(Q(1,2),1)), (("b",),1,1,(1,1)),
                                (("c",),2,0,(1,2)), (("d",),3,-2,(2,2)),
                                (("e",),0,0,None)])
        v.update(z=(0, 9))
        paid = [x for x in path.enumerate_sets(v, 2) if x[-1]]
        self.assertEqual(len(paid), 4)
        self.assertEqual(paid[1], (("b","z"),1,10,(1,1)))
        with self.assertRaises(ValueError):
            list(path.enumerate_sets(v, 0))

    def test_atoms_and_outcome_free_reading(self):
        bands = {"b": (1, 1), "a": (Q(1,2), 1), "c": (1, 2), "d": (2, 2)}
        atoms = path.atoms(bands)
        self.assertEqual([list(x[2]) for x in atoms],
                         [list(a) for a in ["a","a","abc","c","cd"]])
        self.assertEqual(atoms[1][:2], (Q(1,2), 1))
        self.assertEqual(path.select(atoms), ["a","c","b","d"])
        self.assertEqual(path.select([(0,0,[x]) for x in "abcdef"]), list("abdf"))
        self.assertEqual(path.select([(0,0,["b","d"]), (0,1,["a","d"])]), list("dab"))
        with self.assertRaises(ValueError):
            path.atoms({"z": (1, 1)})

    def test_checker_extreme_ties_and_fixed_seed_grids(self):
        from audit_scan import crosscheck
        from random import Random
        rng = Random(516)
        ties = {str(i):(1,1) for i in range(6)}
        for scores in [ties]+[{str(i):(rng.randrange(5),rng.randrange(-3,3))
                                    for i in range(6)} for _ in range(35)]:
            for r in (1, 3, 5, 6):
                bands = {x:t for x, _, _, t in path.enumerate_sets(scores, r) if t}
                self.assertGreaterEqual(crosscheck(scores, r, bands), 3)
        with self.assertRaises(ValueError):
            crosscheck(ties, 1, {("0",): path.DOMAIN})

    def test_data_provenance_and_reproducible_archive(self):
        from tempfile import TemporaryDirectory
        from pathlib import Path
        import hashlib, json, gzip
        from collect import archive
        with TemporaryDirectory() as d:
            base = Path(d)
            c = dict(id="q", question="Three colors?", steps=["R","B"],
                     pool={f"p{i}":dict(title="R", body="B") for i in range(5)})
            raw = json.dumps({"q":c}).encode()
            with self.assertRaises(ValueError):
                archive(raw, "unverified", base/"x")
            def run(dest):
                archive(raw, hashlib.sha256(raw).hexdigest(), dest)
                return {f.name:f.read_bytes() for f in dest.iterdir()}
            a = run(base/"a")
            self.assertEqual(a,run(base/"b"))
            self.assertEqual(len(gzip.decompress(a["sets.tsv.gz"]).splitlines()),16)
            rows = json.loads(a["paths.json"])["q"]["budgets"]
            self.assertEqual(len(rows["2"]["bands"]), 10)
            self.assertEqual(len(rows["4"]["request"]), 4)
            self.assertEqual(len(rows["2"]["atoms"][0][2]), 10)
            with self.assertRaises(FileExistsError):
                run(base/"a")
