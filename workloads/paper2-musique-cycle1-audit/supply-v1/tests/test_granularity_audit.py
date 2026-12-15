from unittest import TestCase
import granularity_audit as a


class Appraisal(TestCase):
    def test_overlap(self):
        self.assertTrue(a.covered([('a','body',0,7),('a','body',6,10)],[('a','body',1,10)]))
        self.assertFalse(a.covered([('a','body',0,7),('a','body',8,10)],[('a','body',1,10)]))
        self.assertFalse(a.covered([('a','body',0,7)],[('a','title',1,5)]))

    def test_trials(self):
        z=a.random_trials(110)
        self.assertEqual(z["trials"],110)
        self.assertGreater(z["examined"],110)

    def test_positive(self):
        def packet(val,rival):
            return {"pins":{"value":["i","body",val,val+1,"v"]},
                    "refs":[["i","body",val,val+1,"v"]]}
        bundle=dict(s="S",accepted=[packet(0,False)],incompatible=[packet(1,True)])
        letter=dict(tier="qualified",steps=[bundle,bundle])
        result=a.one_case(["i","j","k","l"],letter,letter,a.Counter())
        self.assertTrue(result["shared"])
        self.assertFalse(result["full"]["dual"]["whole"]["any"])
        self.assertTrue(result["full"]["dual"]["displays"]["within1"])
        self.assertEqual(len(result["steps"]),2)
        self.assertEqual(a.sum_rows([result])["dual"]["full"]["span_only"],1)
