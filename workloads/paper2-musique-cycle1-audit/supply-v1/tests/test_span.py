from unittest import TestCase
from span import candidates, choose, query, replay_row, audit_pick


class TestSpan(TestCase):
    def test_earliest_offset_and_null(self):
        body="Some bright red fox."
        coords=[[0,4],[5,11],[12,15],[16,19],[19,20]]
        self.assertEqual(list(candidates(body,coords,[1,1,-1,1,1],[1,1,-1,1,1],0))[0][-1],4)
        best=choose([dict(pid="d02",number=0,window=0,margin=1.1,begin=5,end=11),
                     dict(pid="d03",number=1,window=0,margin=1.1,begin=0,end=4)])
        self.assertEqual(best["pid"],"d02")
        self.assertIsNone(choose([dict(pid="p",number=0,window=0,margin=0.,begin=0,end=4)]))
        self.assertIsNone(choose([]))

    def test_word_boundaries(self):
        self.assertEqual(list(candidates("Owl!",[[1,3],[3,4]],[9,99],[7,16],1)),[])
        self.assertEqual(list(candidates("Year 2010.",[[5,7],[7,9]],[9,0],[9,0],3)),[(6,5,9)])

    def test_upstream(self):
        self.assertIsNone(query("Who led #1?",[None]))
        self.assertEqual(query("Who led #1?",["Hall"]),"Who led Hall?")
        self.assertIsNone(query("What #3?",[]))

    def test_pins_must_be_from_declared_passage(self):
        c=dict(pool={"d01":dict(body="Société",title="Title")})
        pick=dict(pid="d01",number=0,window=0,margin=1.0,begin=0,end=7)
        self.assertEqual(audit_pick(c,["d01"],pick),["d01","body",0,7,"Société"])
        with self.assertRaises(ValueError):
            audit_pick(c,["d01"],dict(pick,number=1))
        with self.assertRaises(ValueError):
            audit_pick(c,["d01"],dict(pick,begin=1))
