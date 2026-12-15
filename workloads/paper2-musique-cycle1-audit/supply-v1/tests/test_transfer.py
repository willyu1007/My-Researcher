from unittest import TestCase
from copy import deepcopy
from itertools import product
import transfer as t
from test_column_pairs import toy


def entry():
    r=toy()
    r["question"]="Which Town in Blue for Cycle Nine?"
    table=r["table"]
    table["types"].append("text")
    table["header"].append("Cycle")
    for row in table["rows"]: row.append("Nine")
    table["rows"].append(["Blue","Plain","Cloud","7","Ten"])
    r["sql"]["conds"]=dict(column_index=[0,4],operator_index=[0,0],condition=["Blue","nine"])
    return r


class Transfer(TestCase):
    def test_columns(self):
        row=entry()
        self.assertEqual(t.options(row),[(0,4,1,0,2,2),(4,0,1,0,2,1)])
        for mode in range(9):
            r=deepcopy(row)
            s=r["sql"]
            a=r["table"]
            if mode==0:a["rows"][0][0]="Red"
            if mode==1:a["rows"][0][4]="No"
            if mode==2:a["rows"][2][4]="Nine"
            if mode==3:a["rows"][2].pop()
            if mode==4:a["header"][4]="province"
            if mode==5:s["sel"]=0
            if mode==6:s["conds"]["operator_index"]=[1,0]
            if mode==7:a["rows"][0][1]="nine"
            if mode==8:a["rows"][0][1]="cycle"
            self.assertEqual(t.options(r),[])
            self.assertEqual(t.sliced(r),[])
        self.assertEqual(t.options(row),t.sliced(row))

    def test_double(self):
        r=entry()
        rows=t.choose([toy(),r,entry()],["retained","program_or_row","program_or_row"])
        self.assertEqual(len(rows[0]),1)
        i,orig,z=rows[0][0]
        views=t.build(i,orig,z)
        self.assertEqual(t.error(r,z,views),0)
        views[0][1]["value"]="not correct"
        with self.assertRaises(ValueError): t.error(r,z,views)
        for way in ("question","table"):
            seen=toy()
            seen[way]=r[way]
            self.assertEqual(len(t.choose([seen,r],["withheld","program_or_row"])[0]),0)
        self.assertEqual(t.choose([r],["program_or_row"],blocked=lambda x:True)[0],[])

    def test_bounds(self):
        q=t.fixed([10655,13,911,0])
        self.assertTrue(q["prediction"])
        self.assertGreater(q["radius"],0)
        self.assertFalse(t.fixed([5,5,5,5])["prediction"])
        self.assertFalse(t.fixed([0,0,0,0])["prediction"])
        for d in [[12,1,9,14],[2,90,6,1],[170,22,8,2]]:
            m=t.fixed(d)
            if not m["radius"]: continue
            for i,j in product(range(4),repeat=2):
                p=d[:]
                p[i]-=1
                p[j]+=1
                self.assertEqual(t.fixed(p)["actual"],m["actual"])
