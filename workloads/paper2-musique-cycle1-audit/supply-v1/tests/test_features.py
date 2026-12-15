from unittest import TestCase
from test_families import kit
from worlds import build_world
from features import vector, features_for, table, restore
from copy import deepcopy
from math import isfinite


class TestFeatures(TestCase):
    def test_information_boundary(self):
        w=build_world(kit(),1)
        d=features_for(w,w["trials"][1])
        case=deepcopy(w["case"])
        case["id"]="unobservable"
        case["pool"]["hidden"]={"title":"Z","body":"positive"}
        case["answer"]="label"
        new=dict(w["trials"][1],target=False,kind="changed")
        self.assertEqual(d,features_for(dict(w,case=case),new))
        self.assertFalse(any(key in d for key in ("answer","label","kind","id")))
        self.assertTrue(all(isfinite(x) for x in d.values()))

    def test_observed_failure_modes(self):
        w=build_world(kit(),1)
        d={e["kind"]:features_for(w,e) for e in w["trials"] if e["claim"]}
        self.assertEqual(1,len({tuple(sorted(x)) for x in d.values()}))
        self.assertEqual(d["direct"]["resolved_condition"],1)
        self.assertEqual(d["same_value"]["resolved_condition"],0)
        self.assertEqual(d["partial"]["has_scope"],0)
        self.assertEqual(d["denial"]["predicate_negation"],1)
        self.assertEqual(d["occurrence"]["different_clause"],1)

    def test_no_hidden_repair(self):
        w=build_world(kit(),5)
        e=w["trials"][1]
        d=vector(w["case"],1,e["claim"],[None])
        self.assertEqual(d["missing_prior"],1)
        self.assertEqual(restore("What about #1 and #2",["x",None]),"What about x and ")
        with self.assertRaises(ValueError):
            table([{"a":1},{"b":1}])
