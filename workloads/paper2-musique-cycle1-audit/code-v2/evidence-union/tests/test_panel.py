import unittest
from test_bridge import annotated
from test_grading import C
from panel import audit


class Panel(unittest.TestCase):
    def test_cannot_promote_an_absent_or_incomplete_reading(self):
        page=dict(id='A',tier='qualified',ref=annotated())
        absent=dict(id='A',tier='missing',ref=None)
        with self.assertRaises(ValueError):
            audit([C],[page],[])
        with self.assertRaises(ValueError):
            audit([C],[page],[page],review=[])
        with self.assertRaises(ValueError):
            audit([C],[page],[dict(page,tier='supported_only')])
        with self.assertRaises(ValueError):
            audit([C],[page],[page,page])
        result=audit([C],[page],[absent],review=[page])
        self.assertEqual(result['coverage'],{'left_only':1})
        self.assertEqual(result['scored'],{})
        self.assertEqual(result['pre_tiers']['qualified / missing'],1)
        self.assertFalse(result['human_provenance_verified'])

    def test_same_assessment_twice_does_not_supply_a_review(self):
        page=dict(id='A',tier='qualified',ref=annotated())
        result=audit([C],[page],[page])
        self.assertFalse(result['has_review'])
        self.assertEqual(len(result['scored']),2)
        for row in result['scored'].values():
            self.assertEqual(row['groups'],2)
            self.assertEqual(row['old_by_new'],{'both':2})
