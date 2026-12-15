import unittest
import granularity as g


def shown(d,a,b,l=5):
    return {"pins":{"value":[d,"body",l,l+1,"a"]},"refs":[[d,"body",a,b,"x"*(b-a)]]}


def row(pos,neg):
    return dict(s="S",accepted=pos,incompatible=neg)


class Location(unittest.TestCase):
    def test_padding(self):
        z=g.test(["a","b","c"],[[{"a"}]],[{"b","c"}],1)
        self.assertEqual((z["safe1"],z["safe2"],z["nested"],z["any"]),(True,False,False,True))
        self.assertEqual(z["size"],1)
        self.assertEqual(z["largest"],2)

    def test_all_choices(self):
        z=g.test(["a","b","c","d","e"],[[{"b"},{"c"}],[{"a"}]],[{"a","b"}],2)
        self.assertTrue(z["nested"])
        self.assertEqual(z["minimal"],2)
        self.assertEqual(z["max_rivals"],1)
        self.assertEqual(z["min_rivals"],0)
        self.assertEqual(g.minimal([[set("ac"),set("b")],[set("ab")]]),{frozenset("ab")})

    def test_joint(self):
        docs=list("abcd")
        pos=[[set("a")],[set("b")]]
        neg=[set("ab")]
        self.assertFalse(g.test(docs,pos,neg,2)["any"])
        self.assertTrue(all(g.test(docs,[x],neg,1)["any"] for x in pos))
        self.assertFalse(g.test(docs,[[]],neg,1)["positive1"])

    def test_two_readings(self):
        p=shown("a",1,6)
        x=shown("a",6,10,7)
        m=row([p],[x])
        case=g.compare(list("abc"),[m],[m])
        for t in ("A","B","dual","same","strict"):
            self.assertFalse(case[t]["whole"]["any"])
            self.assertTrue(case[t]["displays"]["any"])
        v=shown("a",4,12,5)
        case=g.compare(list("abc"),[m],[row([v],[])])
        self.assertFalse(case["same"]["displays"]["any"])
        self.assertTrue(case["strict"]["displays"]["any"])
        self.assertTrue(case["dual"]["whole"]["positive1"])
        case=g.compare(list("abc"),[m],[row([shown("b",1,6)],[])])
        self.assertFalse(case["same"]["whole"]["positive1"])
        self.assertTrue(case["dual"]["whole"]["positive2"])

    def test_touching(self):
        r=[shown("u",4,6,4),shown("u",6,12,9),shown("u",4,11)]
        a,b,c=map(g.atoms,r)
        self.assertTrue(c<=(a|b))
        self.assertFalse(c<=b)

    def test_two_alternatives(self):
        q=shown("a",1,8)
        v=shown("a",6,8,7)
        w=shown("a",5,11,7)
        case=g.compare(list("abc"),[row([q],[v])],[row([q],[w])])
        self.assertFalse(case["strict"]["displays"]["any"])
