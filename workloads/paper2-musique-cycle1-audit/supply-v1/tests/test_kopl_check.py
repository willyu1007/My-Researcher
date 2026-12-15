from unittest import TestCase
from copy import deepcopy
import kopl as k
import kopl_check as c
from test_kopl import data,ask


class Check(TestCase):
    def test_independent_facts(self):
        for mode in (True,False):
            kb=data()
            items=[ask(mode)]
            row=k.Index(kb).resolve(0,items[0])
            verifier=c.Manual(kb)
            self.assertTrue(verifier.prove(row,items[0]))
            with self.assertRaises(ValueError):
                verifier.prove(dict(row,record=2),items[0])
            bogus=deepcopy(row)
            bogus["target"]["result"]["value"]=2001
            with self.assertRaises(ValueError):
                verifier.prove(bogus,items[0])
            with self.assertRaises(ValueError):
                verifier.prove(dict(row,against=[row["target"]]),items[0])
            with self.assertRaises(ValueError):
                verifier.prove(dict(row,visible=True),items[0])
            with self.assertRaises(ValueError):
                verifier.prove(dict(row,question="Other"),items[0])
