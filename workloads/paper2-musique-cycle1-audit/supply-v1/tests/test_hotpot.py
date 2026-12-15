from unittest import TestCase
from hotpot import compact, fields, data, descriptors, first_pack, cover, check
from copy import deepcopy
from random import Random


class TestHot(TestCase):
    def setUp(self):
        self.row={"id":"an ID","question":"How far?","context":{"title":["abc","second"],
            "sentences":[["1982 / ", "1985!"],["same text"]]},"supporting_facts":None,"answer":"hidden"}

    def test_passthrough(self):
        r=data(self.row)
        self.assertEqual(set(r),{"id","question","pool"})
        self.assertEqual(r["pool"][0],("abc","1982 / 1985!"))
        self.assertEqual(len(fields(r)),5)
        self.assertEqual(descriptors(r,set())["multi"],1)
        self.assertTrue(descriptors(r,{compact("title","ABC")})["overlap"])
        bad=deepcopy(self.row)
        bad["context"]["sentences"].pop()
        with self.assertRaises(ValueError):
            data(bad)

    def test_bounds(self):
        gen=Random(13)
        for _ in range(75):
            rows=[set(gen.sample(range(13),gen.randrange(1,6))) for _ in range(45)]
            lo=first_pack(rows)
            hi=cover(rows)
            self.assertTrue(check(rows,lo,hi))
            self.assertLessEqual(len(lo),len(hi))
            with self.assertRaises(ValueError):
                check(rows,[lo[0]]*2,hi)
            with self.assertRaises(ValueError):
                check(rows,lo,[])
