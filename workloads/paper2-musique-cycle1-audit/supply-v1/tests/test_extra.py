import json,io,unittest
from extra import object_items, project_iirc, index_iirc


class ExtraTest(unittest.TestCase):
    def test_stream(self):
        pairs = {"São":'{"xx":"abc"}',"7":"I\n🇬🇧","c":"stuff", "¡":""}
        for block in [1,2,4,199]:
            self.assertEqual(dict(object_items(io.StringIO(json.dumps(pairs)),block)),pairs)
        self.assertEqual(dict(object_items(io.StringIO(" {}\n"))),{})
        for raw in ('{"a":""', '{} x', '{"y":"v",}', '{"z":6}'):
            with self.assertRaises(ValueError):
                list(object_items(io.StringIO(raw)))

    def test_projection(self):
        case = {"pid":"never","title":"demo","text":"word","links":[{"target":"More","indices":[0,4]}],
                "questions":[{"qid":"secret","question":"Q?","answer":"gold","context":["private"],
                              "question_links":["hidden"]}]}
        m = project_iirc(case)
        self.assertEqual(m,dict(title="demo",text="word",links=["More"],questions=["Q?"]))
        a = index_iirc([m])
        self.assertEqual(a["questions"],1)
        self.assertEqual(a["link_targets"],1)
