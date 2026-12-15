import unittest


class Recount(unittest.TestCase):
    def test_location_display_and_alternative_are_distinct(self):
        from recount_pins import recount
        pool={"p":{"title":"Example","body":"AB A B"}}
        ref=["p","body",0,2,"AB"]
        value=["p","body",1,2,"B"]
        alt=["p","body",5,6,"B"]
        subj=["p","body",0,1,"A"]
        def entry(subject, obj, quotes):
            return dict(refs=quotes, pins=dict(subject=[subject], relation=[subj], scope=[], value=obj))
        row=entry(subj,value,[subj,value])
        exact=entry(subj,value,[ref])
        same=entry(ref,value,[ref])
        other=entry(subj,alt,[subj,alt])
        self.assertEqual(recount(pool,row,[exact]), "R")
        self.assertEqual(recount(pool,row,[same,other]), "W")
        self.assertEqual(recount(pool,row,[other]), "O")
        self.assertEqual(recount(pool,row,[]), "U")
        with self.assertRaises(ValueError):
            recount(pool,entry(subj,["p","body",0,1,"B"],[subj,value]),[exact])
