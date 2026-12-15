from itertools import combinations,product
from fractions import Fraction as F
from unittest import TestCase

from review_budget import partitions,allocate,estimate,empirical,masks,precision,report


class TestBudget(TestCase):
    def setUp(self):
        self.y={k:list(v) for k,v in enumerate([(True,True),(True,None),(True,False),(False,False),
                                                (False,False),(None,None),(True,True)])}
        self.z={k:list(v) for k,v in enumerate([(True,None),(True,True),(False,False),(False,False),
                                                (True,True),(None,False),(True,False)])}

    def test_masks(self):
        p={k:dict(binding=v,choice={"W&":[True,True],"H&":[True,k!=4]}) for k,v in self.y.items()}
        self.assertEqual(set(partitions(p,"risk")["high"]),{1,4,5})
        self.assertEqual(allocate({"high":3,"low":4},2),{"high":2,"low":2})
        self.assertEqual(allocate({"high":1,"low":99},1),{"high":1,"low":24})
        self.assertEqual(allocate({"high":8},1),{"high":2})
        self.assertEqual(allocate({"high":1,"low":1},1),{"high":1,"low":1})
        for d in ("uniform","risk"):
            last=set()
            for i in range(1,5):
                groups,taken=masks(p,d,i)
                current=set().union(*taken.values())
                self.assertTrue(last<=current)
                last=current
            self.assertEqual(last,set(p))

    def test_full_enumeration(self):
        g={"high":[0,2,3,4],"low":[1,5,6]}
        total=empirical(self.z)
        for n,m in ((1,1),(2,2),(3,2),(4,3)):
            estimates=[]
            for a,b in product(combinations(g["high"],n),combinations(g["low"],m)):
                h={"high":a,"low":b}
                masked={i:self.z[i] for i in a+b}
                estimates.append(estimate(self.y,masked,g,h))
            for t in total:
                for j,y in enumerate(total[t]):
                    values=[z[t][j] for z in estimates]
                    self.assertEqual(sum(v["estimate"] for v in values)/len(values),y)
                    self.assertEqual(sum(v["direct"] for v in values)/len(values),y)
                    for rule,attr in (("difference","estimate"),("direct","direct")):
                        var=precision(self.y,self.z,g,h,t,j,rule)
                        self.assertEqual(sum((v[attr]-y)**2 for v in values)/len(values),var)
                    for v in values:
                        self.assertTrue(v["lo"]<=y<=v["hi"])
                        if m+n==7:
                            self.assertEqual(v["hi"],v["lo"])
            bad=dict(masked); bad.pop(a[0])
            with self.assertRaises(ValueError):
                estimate(self.y,bad,g,h)
