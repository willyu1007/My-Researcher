from itertools import product,combinations
from unittest import TestCase
from robust import retain,enumerate_retain,stable,triples,query_policy,frontier


class TestRobust(TestCase):
    def test_negative_disjointness(self):
        rows=[(i,) for i in range(5)]
        truth={i:False for i in range(5)}
        for b,cost in enumerate((3,5,None)):
            ans=retain(rows,truth,b,False)
            self.assertEqual(ans["cost"] if ans else None,cost)
            if ans:
                self.assertTrue(stable(rows,{i:truth[i] for i in ans["keys"]},b,False))
        self.assertEqual(retain(rows,truth,1,False,immutable={0})["cost"],4)
    def test_positive_disjointness(self):
        rows=[(i,) for i in range(5)]
        truth={i:i%2==0 for i in range(5)}
        for b,cost in enumerate((3,5,None)):
            ans=retain(rows,truth,b,True)
            self.assertEqual(ans["cost"] if ans else None,cost)
        self.assertIsNone(retain(rows[:-1],{i:truth[i] for i in range(4)},1,True))
    def test_unknown(self):
        rows=[("x","o"),("o","y"),("z",)]
        self.assertEqual(retain(rows,{},1,False)["cost"],0)
        self.assertIsNone(retain(rows,{},0,True))
        rows=[("x",),("o",),("z",)]
        self.assertIsNone(retain(rows,{},0,False))
        self.assertEqual(retain(rows,{"z":False},0,False,prices={"z":13})["cost"],13)
        self.assertEqual(retain(rows,{"x":False},2,False,immutable={"x"})["cost"],0)
    def test_interval(self):
        rows=[(0,1),(0,1,2),(1,3),(4,5),(4,6),(7,)]
        known={i:i<4 or i==7 for i in range(8)}
        prices={i:i%3 for i in range(8)}
        for b,v,w in product(range(3),(False,True),("+","+-","-+-","+-+-","+-+-+")):
            ans=retain(rows,known,b,v,w,prices)
            truth=enumerate_retain(rows,known,b,v,w,prices)
            self.assertEqual(None if ans is None else (ans["cost"],len(ans["keys"])),truth)
    def test_invalid(self):
        for rows,known,b,v,w in [([(0,),(1,),(0,)],{},0,True,"+"),([(0,)],{},-1,False,"+"),
                                ([(0,)],{1:True},0,False,"+"),([(0,)],{},0,True,"++"),([()],{},0,True,"+")]:
            with self.assertRaises(ValueError):
                retain(rows,known,b,v,w)
    def test_queries(self):
        rows=[("a",),("b",),("c",)]
        self.assertEqual(query_policy(rows,{})["worst"],3)
        self.assertEqual(query_policy(rows,{"a":False})["worst"],0)
        self.assertEqual(query_policy(rows,{"a":False},uncertain={"a"},b=1)["worst"],None)
        self.assertEqual(query_policy(rows,{"a":False,"b":True},uncertain={"a","b"},b=1)["worst"],0)
        alt=[("i","j"),("i","l"),("m",)]
        self.assertFalse(triples(alt,{},0))
        self.assertEqual(frontier(rows,{"a":False},set())[0][1],frozenset({"a"}))
