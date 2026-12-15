from unittest import TestCase
from query_review import draws, select, compare, outcomes
from queries import article,key
from tests.test_queries import fixture
from queries import project


def pair(step):
    return {"tier":"qualified","steps":[dict(accepted=[{"pins":{"value":[step]}}],
                  incompatible=[{"pins":{"value":[-1]}}]) for _ in range(2)]}


class TestDraw(TestCase):
    def test_draw(self):
        ids=list(range(800))
        r=dict(selected=ids,stratum=["rest"]*510+["link"]*290,deck=[str(x) for x in ids])
        plans,register=draws(r)
        x,p=plans["first"]
        duplicate,pr=plans["replicate"]
        self.assertEqual((len(x),len(duplicate)),(624,192))
        self.assertTrue(set(duplicate)<set(x))
        self.assertEqual((p["link"]["N"],pr["link"]["N"],pr["link"]["n"]),(290,290,96))
        self.assertEqual(register[42],"42")
        sample=draws(r)
        self.assertEqual(sample[0],plans)
        with self.assertRaises(ValueError):
            draws(dict(r,selected=ids[:-1]+[0]))
    def test_select(self):
        rows=[project(fixture(a,t,[a*7,t*61])) for a,t in
              [("who won the prize after he left","Outside"),("what is a festival for","Garden")]]
        r=dict(selected=[11,21],stratum=["link","rest"],deck=[key(article(*row)) for row in rows])
        plans,reg=draws(r)
        draw,displays=select(rows,plans["first"][0],reg,set())
        self.assertEqual(draw[1]["title"],"")
        self.assertEqual(draw[1]["i"],21)
        self.assertEqual(displays["p0011"]["a01"]["title"],"Outside")
        with self.assertRaises(ValueError):
            select(rows[::-1],plans["first"][0],reg,set())
    def test_decisions(self):
        accepted={"x":{},"y":{}}
        maps={**accepted,"z":{"skip":"reason"}}
        a={"x":pair(2),"y":pair(5)}
        b={"x":pair(1),"y":pair(5)}
        result=outcomes(maps,accepted,(a,b))
        self.assertFalse(result["x"]["strict"])
        self.assertTrue(result["x"]["Q"])
        self.assertTrue(result["y"]["strict"])
        self.assertFalse(any(result["z"].values()))
        other={**result,"x":result["z"]}
        draw={"x":{"stratum":"link"},"y":{"stratum":"rest"},"z":{"stratum":"rest"}}
        c=compare(result,other,draw,{"link":{"N":3,"n":1},"rest":{"N":4,"n":2}})
        self.assertAlmostEqual(c["Q"]["adjusted"]["agreement"],4/7)
        self.assertAlmostEqual(c["proposed"]["raw"]["agreement"],2/3)
        self.assertAlmostEqual(c["strict"]["adjusted"]["agreement"],1)
