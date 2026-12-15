from unittest import TestCase
from worlds import expand, build_world, selection, validate_event
from test_families import kit
from measures import verify_locations
from copy import deepcopy


class WorldTest(TestCase):
    def test_consistency(self):
        cases=list(expand(kit()))
        self.assertEqual(len(cases),24)
        self.assertEqual(len({x["id"] for x in cases}),24)
        for w in cases:
            self.assertEqual(sum(z["target"]==True for z in w["trials"]),3)
            self.assertEqual(sum(z["target"]==False for z in w["trials"]),9)
            for e in w["trials"]:
                validate_event(w["case"],e)
                if e["claim"]:
                    self.assertGreater(verify_locations(w["case"],dict(steps=[e["claim"]]))[0],0)
            by={z["kind"]:z for z in w["trials"]}
            self.assertEqual(by["direct"]["claim"]["pins"]["value"][4],
                             by["same_value"]["claim"]["pins"]["value"][4])
            self.assertNotEqual(by["direct"]["claim"]["pins"]["scope"][0][4],
                                by["same_value"]["claim"]["pins"]["scope"][0][4])
            self.assertNotEqual(by["direct"]["claim"]["pins"]["value"],
                                by["occurrence"]["claim"]["pins"]["value"])

    def test_drift_detected_and_selection_stable(self):
        world=build_world(kit(),3)
        event=deepcopy(world["trials"][0])
        event["claim"]["pins"]["value"][4]="altered"
        with self.assertRaises(ValueError):
            validate_event(world["case"],event)
        self.assertEqual(selection("f01.1"),selection("f01.1"))
