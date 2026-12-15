import unittest,copy
from test_reader import C,ROW
import reader, directions as d
from fixtures import build
from panel import draft

class Cross(unittest.TestCase):
    def test_tiers_and_exact_offsets(self):
        r=reader.parse([C],ROW)[0]
        a=d.sheet(r)
        self.assertEqual(a["tier"],"qualified")
        self.assertEqual(len(a["ref"]["groups"]),2)
        self.assertEqual(set(a["ref"]["groups"][1]["incompatible"][0]),{"pins","refs"})
        self.assertEqual(d.offsets(C,r),dict(steps=2,steps_ok=2,quotes=5,quotes_ok=5,pins=11,pins_ok=11))
        bad=copy.deepcopy(r)
        bad["steps"][1]["accepted"][0]["pins"]["value"][2]=3
        with self.assertRaises(ValueError):d.offsets(C,bad)

    def test_old_projection_cannot_use_a_second_literal(self):
        c,a,b,z=build(2,"year")
        response=draft(c,a["ref"])
        g=response["claims"][-1]
        p,f,i,j,t=g["refs"][-1]
        g["refs"][1:]=[[p,f,0,22,t[:22]],[p,f,22,j,t[22:]]]
        m=d.grade(c,z["ref"],response,0)
        self.assertIsNone(m["excerpt_original"])
        self.assertEqual(m["reason"],"selected_occurrence_split")
        self.assertEqual(m["binding_new"]["fidelity"],1)
        self.assertEqual(m["binding_original"]["fidelity"],.5)
        self.assertEqual(m["extent"]["fidelity"],1)

    def test_unavailable_and_original_scores_are_distinct(self):
        raw=d.sheet(reader.parse([C],ROW)[0])
        unit=d.entry(C,raw["ref"],raw["ref"],["V","V"],0)
        self.assertTrue(unit["baseline"]["binding_new"]["all"])
        self.assertEqual(unit["baseline"]["binding_new"],unit["split"]["binding_new"])
        self.assertTrue(unit["same_key_split"])
        self.assertTrue(unit["same_key_broad"])
        self.assertEqual(unit["structural_cost"]["distinct_paragraphs"],2)
        c,a,b,z=build(2,"cut")
        u=d.entry(c,a["ref"],b["ref"],["V","V"],0)
        self.assertIsNone(u["baseline"]["excerpt_original"])
        table=d.tabulate([unit,u])
        self.assertEqual(table["groups"],4)
        self.assertEqual(table["modes"]["excerpt_original"]["groups"],2)
        self.assertEqual(table["paired"]["both"],2)
        self.assertEqual(table["paired"]["unavailable"],2)
        self.assertEqual(table["all_four_groups"],2)
        self.assertEqual(d.tabulate([])["modes"]["binding_new"]["macro"],None)
