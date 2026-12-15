import copy,re,unittest
import remaining as r
from hotpot import compact

def toy(i,steps,name=None,body=None):
    row=dict(question=f"q{i}",steps=[[s,f"step {s}"] for s in steps],pool=[(name or f"a{i}",body or f"p{i}")])
    return row,dict(row,pool=[(f"b{i}",f"z{i}")])

class Remaining(unittest.TestCase):
    def test_repack_and_empty(self):
        p=[toy(0,[1]),toy(1,[2,3]),toy(2,[2,4]),toy(3,[3,5])]
        x=r.frames_after(p,{0},set(),re.compile("skip"))
        for pool,fs in x.items():
            self.assertEqual(list(fs),[1,2,3])
            proof=r.propose(fs)
            self.assertEqual(r.verify(fs,proof),(2,2))
            altered=copy.deepcopy(proof)
            altered["weights"]={}
            with self.assertRaises(ValueError): r.verify(fs,altered)
        self.assertEqual(r.verify({},r.propose({})),(0,0))

    def test_overlap(self):
        p=[toy(0,[0]),toy(1,[0]),toy(2,[2],"b0","z0"),toy(3,[3],body=" Z0 "),
           toy(4,[4],"A 0"),toy(5,[5]),toy(6,[6]),toy(7,[7],"skip"),
           toy(8,[8],body="  P6 "),toy(9,[9]),toy(10,[10],"A 9")]
        x=r.frames_after(p,{0},{compact("body","p5")},re.compile("skip"))
        self.assertEqual(list(x["exact"]),[3,4,5,6,7,8,9,10])
        self.assertEqual(list(x["normalized"]),[4,6,8,9,10])
        self.assertEqual(list(x["titles"]),[6,8,9,10])
        self.assertEqual(r.verify(x["titles"],r.propose(x["titles"])),(2,2))
        self.assertEqual(r.verify(x["normalized"],r.propose(x["normalized"])),(4,4))
        with self.assertRaises(ValueError): r.frames_after(p,{11},set())
