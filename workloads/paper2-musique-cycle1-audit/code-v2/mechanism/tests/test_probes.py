import unittest
import registry
import reader


class Contrast(unittest.TestCase):
    def test_held_display_and_value_do_not_determine_applicability(self):
        import controls
        c,book,samples=controls.award()
        self.assertEqual(len(c["steps"]),2)
        first=samples["registered"][0]
        wrong=samples["scope_swap"][0]
        splice=samples["splice"][0]
        self.assertEqual(first["pins"]["value"],wrong["pins"]["value"])
        self.assertEqual(first["refs"],wrong["refs"])
        self.assertNotEqual(first["pins"]["scope"],wrong["pins"]["scope"])
        self.assertEqual(splice["pins"]["relation"],first["pins"]["relation"])
        self.assertNotEqual(splice["pins"]["scope"],first["pins"]["scope"])
        self.assertEqual(samples["occurrence"][0]["pins"]["value"][-1],first["pins"]["value"][-1])
        for name,(a,b) in samples.items():
            draft=controls.out(c,[a,b])
            res=registry.evaluate(c,book,draft,2,"VV")
            self.assertEqual(res["exact"],name in {"registered","boundary"},name)

    def test_open_occurrences_and_reversed_roles_stay_separate(self):
        import controls
        c,book,s=controls.transit()
        def exact(pair):
            return registry.evaluate(c,book,controls.out(c,pair),2,"VV")["exact"]
        self.assertTrue(exact(s["registered"]))
        self.assertTrue(exact(s["split"]))
        for name in ["repeat_valid","owner_swap","same_name","missing"]:
            self.assertFalse(exact(s[name]),name)
        c,book,s=controls.office()
        self.assertTrue(exact(s["registered"]))
        self.assertTrue(exact(s["relation_parts"]))
        self.assertFalse(exact(s["reversed"]))
        self.assertFalse(exact(s["other_person"]))

    def test_constructed_registry_precedes_isolated_checks(self):
        import controls
        cases,meta,tasks,raw,keys,probes=controls.construct()
        self.assertEqual(len(cases),3)
        self.assertEqual(len(raw),len(tasks))
        self.assertEqual(sum(1 for y in probes.values() if y["intent"] is True),8)
        self.assertEqual(set(keys),set(cases))
        for t,(k,ids) in tasks.items():
            self.assertEqual([s["s"] for s in raw[t]["steps"]],["S","M" if t.endswith("/missing") else "S"])
            self.assertEqual(set(ids),set(cases[k]["pool"]))
