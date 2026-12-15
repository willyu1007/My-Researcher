import unittest
from frame import components, classify, describe


class Frame(unittest.TestCase):
    def test_merge_and_count_repeated_sources_within_question_once(self):
        edges = {"a": {0, 1}, "b": {1, 2}, "c": {2, 4}, "d": {5}, "e": {6, 7}}
        s = components(edges, {0, 4, 6})
        self.assertEqual(s["component_sizes"], {1: 2, 3: 1})
        self.assertEqual(s["shared_features"], 2)
        self.assertEqual(s["sharing_questions"], 3)
        self.assertEqual(s["touch_prior"], 3)
        self.assertEqual(s["features"], 7)

    def test_cue_is_a_sampling_stratum_only(self):
        self.assertEqual(classify("Which?", ["What country?", "When?"]), "other")
        self.assertEqual(classify("Former mayor?", ["Who?"]), "cue")
        self.assertEqual(classify("Which?", ["From 1897?", "How?"]), "cue")
        self.assertEqual(classify("Wherever?", ["Was it stated?"]), "other")

    def test_frame_is_aggregated_and_answer_free(self):
        rows = {}
        for i in range(4):
            q = "q"+str(i)
            pair = [{"steps": (("A"+str(i),"step"), ("B"+str(i),"step2")),
                     "sources": (("title", "one two"), ("title","three four"))}
                    for _ in range(2)]
            rows[q] = pair
        stats = describe(rows, {"q0"}, {"q1"})
        self.assertEqual(stats["pairs"], 2)
        self.assertEqual(stats["strata"], {"other": 2})
        self.assertEqual(stats["source"]["touch_prior"], 2)
        self.assertNotIn("title", str(stats))
        self.assertNotIn("q0", str(stats))
        rows["q3"][0]["steps"] = (("A1","step"), ("B1","step2"))
        with self.assertRaises(ValueError):
            describe(rows, {"q0"}, {"q1"})


    def test_disjoint_coloring_and_forest_detection(self):
        from frame import overlap_bound
        rows = {0: {"A", "B"}, 1: {"B", "C"}, 2: {"C", "D"}, 3: {"D", "E"}}
        result = overlap_bound(rows)
        self.assertEqual(result["max_occurrence"], 2)
        self.assertEqual(result["color_count"], 2)
        self.assertEqual(result["edges"], 3)
        self.assertEqual(result["cycle_rank"], 0)
        rows[3].add("A")
        self.assertEqual(overlap_bound(rows)["cycle_rank"], 1)
