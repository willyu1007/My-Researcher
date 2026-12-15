import unittest
from passage_frame import remaining
from hotpot import compact


def pair(i,title,body,q="",step="Who won?"):
    r=dict(question=q or "Whose name is "+str(i),steps=[[i,step]],pool=[[title,body]])
    return r,{**r,"pool":[[title,body+" amended"]]}


class Selection(unittest.TestCase):
    def test_holdout(self):
        rows=[pair(0,"Du","one"),pair(1,"D u","one"),pair(2,"B","two"),
              pair(3,"B","OnE   "),pair(4," D.u","three",step="Which year?"),
              pair(5,"Ee","four"),pair(6,"Z","five",q="Whose name is 4?"),
              pair(7,"Ne","six",step="guns"),pair(8,"Ne","seven",q="WHOSE NAME IS 4 ")]
        prior={compact("body","two"),compact("title","Ee")}
        result,counts=remaining(rows,range(9),{0},prior)
        self.assertEqual(result["selected"],[1,4,5,6])
        self.assertEqual(result["novel_title"],[1,6])
        self.assertEqual(result["labels"],["other","cue","other","other"])
        self.assertEqual(counts["stages"]["overlap"],1)
        self.assertEqual(counts["stages"]["withheld"],1)

class Allocation(unittest.TestCase):
    def test_subpopulations(self):
        from passage_seal import plan
        pop=dict(selected=[2,4,5,6],labels=["cue","other","other","cue"],novel_title=[4,6],overlap_title=[2])
        self.assertEqual(plan(pop,"all")["strata"]["cue"]["n"],2)
        self.assertEqual(len(plan(pop,"unused")["ordered_draw"]),3)
        self.assertEqual(plan(pop,"strict")["ordered_draw"],[(4,"other"),(6,"cue")])
        with self.assertRaises(ValueError):
            plan(pop,"other")
