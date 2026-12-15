from unittest import TestCase
from copy import deepcopy
from test_annual import tab
import annual
from year_check import parse,verify,reachable


class CheckYears(TestCase):
    def test_independent_parse(self):
        d=tab([(1989+i,"word "+str(i)) for i in (8,5,2,7,6,4,1,3)],extra="<Caption>Caption</Caption>")
        rows,_=annual.screen([d],set())
        r=rows[0]
        self.assertEqual(verify(r,d)["steps"],14)
        for part,field in (("header","raw"),(1,"start"),(0,"text"),(2,"y")):
            c=deepcopy(r)
            section=c[part] if type(part)==str else c["rows"][part]
            section[field]=None
            with self.assertRaises(ValueError):
                verify(c,d)
        with self.assertRaises(ValueError):
            verify(r,d.replace("1989","1972").replace("word 4","WOrd 5"))
        with self.assertRaises(ValueError):
            parse("<Tr><Td rowspan='1'> Missing </Td></Tr>")

    def test_direction(self):
        t={1989:"A",1990:"B",1991:"C",1992:"D"}
        self.assertEqual(reachable(t,"A"),[1989,"B"])
        self.assertEqual(reachable(t,"D"),[1992,None])
        self.assertEqual(reachable(t,"D",{1992}),[None,None])
        self.assertEqual(reachable(t,"A",{1990}),[1989,None])
        self.assertEqual(reachable(t,"B",{1990}),[None,None])
        with self.assertRaises(ValueError):
            reachable(dict(t,**{"1994":"A"}),"A")
