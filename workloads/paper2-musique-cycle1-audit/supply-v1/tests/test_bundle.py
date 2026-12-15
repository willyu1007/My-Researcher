from unittest import TestCase
from bundle import compress
from granularity import compare


def witness(location,quotes):
    return dict(pins={"value":location},refs=quotes)


class NumericReconstruction(TestCase):
    def test_incidence(self):
        v=witness(["SECRET",0,8,9],[["SECRET","body",5,10," abc "],["SECRET","body",10,13,"xyz"]])
        h=witness(["SECRET",0,2,6],[["SECRET","body",7,12,"cb xy"]])
        a=dict(s="S",accepted=[v],incompatible=[h])
        b=dict(s="S",accepted=[v],incompatible=[h])
        source=["SECRET","B","C"]
        packed=compress(source,[a],[b])
        self.assertNotIn("SECRET",str(packed))
        self.assertNotIn("abc",str(packed))
        self.assertEqual(compare(source,[a],[b]),compare(range(3),packed["a"],packed["b"]))
        self.assertNotIn("body",str(packed))
