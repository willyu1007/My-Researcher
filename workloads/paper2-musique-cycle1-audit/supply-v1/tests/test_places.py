from unittest import TestCase
import places as p


def town(i,name,pop):
    code=f"{i:05}"
    g=dict(USPS="XX",NAME=name,GEOID="90"+code,FUNCSTAT="A")
    h=dict(STATE="90",PLACE=code,NAME=name,STNAME="Example",FUNCSTAT="A",SUMLEV="162",
           POPESTIMATE2021=str(pop),POPESTIMATE2023=str(pop+1))
    return g,h


def join(*rows):
    return p.link([a for a,b in rows],[b for a,b in rows])


class Geo(TestCase):
    def test_unique(self):
        a,b=town(1,"Pine city",50),town(2,"Hills village",60)
        self.assertEqual(len(join(a,b)[0]),1)
        self.assertFalse(join(a,b,a)[0])
        for k,v in (("FUNCSTAT","I"),("NAME","Other"),("POPESTIMATE2023","60"),("SUMLEV","157")):
            self.assertFalse(join(a,(b[0],dict(b[1],**{k:v})))[0])
        for c in (town(3,"Red Pine city",60),town(4,"Pine City",59),
                  town(5,"Hill",51),town(6,"Hill",2020),town(7,"Horse",0)):
            self.assertFalse(join(a,c)[0])

    def test_both(self):
        pairs,_=join(town(137,"Park city",153),town(631,"Creek town",277))
        s,=pairs
        deck=p.ledger(s,0,False)
        d=p.ledger(s,0,True)
        self.assertEqual([v for v in d if "year" in v],[v for v in deck if "year" in v])
        for j in range(2):
            for t in range(2):
                a,b=p.readout(deck,s[j]["name"],p.Y[t])
                root,leaf=p.readout(d,s[j]["name"],p.Y[t])
                self.assertEqual(a,root)
                self.assertNotEqual(b,leaf)
                self.assertEqual(deck[b]["population"],s[j]["n"][t])
                self.assertEqual(d[leaf]["population"],s[1-j]["n"][t])
                for bad in (a,b):
                    with self.assertRaises(ValueError):
                        p.readout(deck[:bad]+deck[bad+1:],s[j]["name"],p.Y[t])
