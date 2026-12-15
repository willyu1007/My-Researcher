import unittest
from fractions import Fraction as F


class Independent(unittest.TestCase):
    def test_closed_geometry_vs_all_triples(self):
        from recount import geometry
        cover = {"a":("1/2","1"),"b":("1","2")}
        gap = {"a":("1/2","2/3"), "b":("2/3","3/2"),"c":("3/2","2")}
        p = geometry(cover)
        self.assertFalse(p["free"])
        self.assertEqual(p["tie_edges"],["1","1"])
        q = geometry(gap,{"a":False})
        self.assertTrue(q["free"])
        self.assertFalse(q["possible"])
        self.assertEqual(q["blockers"],["a"])
        # Two left atoms (endpoint, gap), one middle and two right.
        self.assertEqual(geometry(gap)["free_triples"],4)
        self.assertTrue(geometry(gap,{"a":True,"b":False,"c":True})["necessary"])
        with self.assertRaises(ValueError):
            geometry({"a":("1/2","2/3"),"b":("5/3","2")})

    def test_atom_replay_checks_set_coefficients_and_whole_alternatives(self):
        from recount import contrast, inspect_archived
        from test_registry import setup_book
        c,book,x,y,z,r,city=setup_book()
        self.assertEqual(contrast(y,book["groups"][0])["diff"],["relation","scope"])
        self.assertEqual(contrast(z,book["groups"][0])["occurrence"],"other_same_text")
        self.assertEqual(contrast(r,book["groups"][0])["match"],"incompatible")
        scores={"a":(F(1,2),F(1)),"b":(F(2),F(1))}
        plan={"bands":{"a,b":["1/2","2"]}}
        inspect_archived(scores,plan,2,["a","b"],["5/2","2","1/2","2"])
        with self.assertRaises(ValueError):
            inspect_archived(scores,plan,2,["a","b"],["3","2","1/2","2"])

    def test_independent_role_replay_and_budgeted_charges(self):
        import recount
        from test_registry import setup_book
        c,book,x,y,z,r,city=setup_book()
        self.assertEqual(recount.local_lines(
            dict(question="What is red cedar?",steps=["#1 red sky"],pool={
                "A":dict(title="red",body="cedar red sky"),
                "B":dict(title="RED",body="red")})),{"A":(1,F(2,5)), "B":(F(1,3),0)})
        result=recount.rejudge(c,book,["p01","p02"],[x,city],"VV")
        self.assertTrue(result["exact"])
        self.assertTrue(result["semantic"])
        self.assertTrue(result["available"])
        self.assertEqual(result["pins"],7)
        self.assertFalse(recount.rejudge(c,book,["p01"],[x,None],"V-")["semantic"])
        with self.assertRaises(ValueError):
            recount.rejudge(c,book,["p01"],[x,city],"VV")

    def test_traces_cannot_erase_physical_ties(self):
        from recount import sweep
        bands={"a":["1/2","1"],"b":["1","1"],"c":["1","2"]}
        atoms=[["1/2","1/2",["a"]],["1/2","1",["a"]],["1","1",["a","b","c"]],
               ["1","2",["c"]],["2","2",["c"]]]
        self.assertEqual(sweep(bands,atoms,["a","c","b"]),5)
        with self.assertRaises(ValueError):
            sweep(bands,atoms,["a","b","c"])
        atoms[2][-1]=["a","c"]
        with self.assertRaises(ValueError):
            sweep(bands,atoms,["a","c","b"])
