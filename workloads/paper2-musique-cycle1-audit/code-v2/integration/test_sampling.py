import unittest
from sample import prepare

class Split(unittest.TestCase):
    def test_all_packets_blinded_and_twins_disjoint(self):
        data, assignment, counts=prepare()
        self.assertEqual([counts[k] for k in ("question_count","seen_questions","eligible_questions")],[599,116,300])
        self.assertEqual(len(data),48)
        self.assertEqual(len(set(x["pair"] for x in assignment.values())),24)
        self.assertEqual(len(set(x["side"] for x in assignment.values())),2)
        for key,a in assignment.items():
            self.assertFalse(a["overlap"])
            twin=[v for v in assignment.values() if v["pair"]==a["pair"] and v["side"]!=a["side"]]
            self.assertEqual(len(twin),1)
            rec=data[key]
            self.assertEqual(set(rec),{"id","question","steps","pool"})
            self.assertTrue(all(set(p)=={"body","title"} for p in rec["pool"].values()))
            self.assertNotIn("__",rec["id"])
            self.assertTrue(all(isinstance(t,str) for t in rec["steps"]))
        self.assertEqual(prepare(),(data,assignment,counts))


