import unittest

import frames


def raw(identity="r1"):
    return {"id": identity, "question": "When did the artist tour for the prize?",
            "answer": "secret", "answerable": True, "answer_aliases": ["no"],
            "paragraphs": [{"idx": 5, "paragraph_text": "The year was clear.",
                            "title": "Tour", "is_supporting": True, "other": "hidden"}],
            "question_decomposition": [
                {"id": 17, "question": "Who won the prize?", "answer": "a", "paragraph_support_idx": 5},
                {"id": 29, "question": "When did #1 tour?", "answer": "b", "paragraph_support_idx": 5},
            ]}


class IntakeTest(unittest.TestCase):
    def test_annotations_cannot_change_blind_fields(self):
        before = raw()
        changed = raw()
        changed.update(answerable=False, answer="not_the_answer", category="na")
        changed["paragraphs"][0]["is_supporting"] = False
        changed["question_decomposition"][0].update(answer="wrong", paragraph_support_idx=None)
        self.assertEqual(frames.project(before), frames.project(changed))
        self.assertEqual(frames.project(before), {
            "id": "r1", "question": "When did the artist tour for the prize?",
            "steps": [[17, "Who won the prize?"], [29, "When did #1 tour?"]],
            "pool": [["Tour", "The year was clear."]],
        })

    def test_identity_and_dependence_are_separate_from_side_count(self):
        one = frames.project(raw())
        two = {**one, "pool": [["B", "A different article."]]}
        alt = {**one, "id": "r2", "steps": [[1, "X"], [29, "Y"]], "question": "A new question?"}
        other = {**alt, "pool": [["C", "No overlap"]]}
        smaller = {**one, "id": "r3", "steps": [[9,"W"],[8,"Z"]], "question": "Other?",
                   "pool": [["D", "Another one"]]}
        more = {**smaller, "pool": [["C", "No overlap"]]}
        pairs = list(frames.identities([one, alt, smaller, other, more, two]))
        self.assertEqual(len(pairs),3)
        self.assertEqual(frames.component_counts(pairs, "steps")["sizes"], {2: 1, 1: 1})
        self.assertEqual(frames.component_counts(pairs, "text")["sizes"], {3: 1})
        self.assertEqual(frames.component_counts(pairs, "both")["clusters"],1)
        with self.assertRaises(ValueError):
            list(frames.identities([one]))

    def test_inventory_counts_twin_ids_once_and_repeated_surface(self):
        a = frames.project(raw())
        b = {**a, "id": "r2", "question": a["question"].upper(), "steps": [[5,"X"],[6,"Y"]]}
        c = {**a, "pool":[["T","Elsewhere."]]}
        result = frames.inventory([(a,c),(b,b)])
        self.assertEqual(result["ids"], 2)
        self.assertEqual(result["question_texts"], 1)
        self.assertEqual(result["unique_steps"],4)
        self.assertEqual(result["unique_title_body"],2)
        self.assertEqual(result["components"]["both"]["largest"],2)
