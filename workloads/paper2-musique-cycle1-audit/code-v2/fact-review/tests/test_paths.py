import unittest


class Stability(unittest.TestCase):
    def test_all_ties_and_immutable_failure(self):
        from stability import least_changes
        table=[["a","b"],["b","c"],["c"]]
        self.assertIsNone(least_changes(table,{},set()))
        bands=[["a"],["a","b"],["b"],["b","c"],["c"]]
        self.assertEqual(least_changes(bands,{},set())["cost"],0)
        known={"a":False,"b":True,"c":False}
        self.assertEqual(least_changes(bands,known,set()),
                         dict(cost=3,triple=[0,2,4],change=["a","b","c"]))
        self.assertIsNone(least_changes(bands,known,{"c"}))
        self.assertEqual(least_changes(bands,{"b":False},{"b"})["cost"],0)
        with self.assertRaises(ValueError):
            least_changes(bands,{"c":True},{"c"})

    def test_unknown_candidate_reappears_everywhere_it_is_active(self):
        from stability import analyze
        rows = [["a"],["a","b"],["b"],["b","c"],["c"]]
        def status(value,hard=False,dispute=False):
            return dict(guarded=value,semantic=value,exact=value,forced=hard,disputed=dispute)
        seen={"a":status(True),"b":status(True,dispute=True),"c":status(True)}
        report=analyze(rows,seen)
        self.assertFalse(report["guarded"]["possible"])
        self.assertEqual(report["distance"]["cost"],1)
        self.assertTrue(report["free_disputes"]["possible"])
        seen["c"]=status(False,hard=True)
        report=analyze(rows,seen)
        self.assertIsNone(report["distance"])
        self.assertFalse(report["mechanical"]["possible"])
        self.assertTrue(report["unconstrained"]["possible"])
