from unittest import TestCase
from test_places import join,town
from places import ledger
from place_check import verify


class Display(TestCase):
    def test_challenge(self):
        pair,=join(town(1,"Park city",100),town(9,"Hill town",378))[0]
        a,b=ledger(pair,0,False),ledger(pair,0,True)
        self.assertEqual(verify(pair,a,b),(8,16))
        with self.assertRaises(ValueError):
            verify(pair,a,a)
        bad=[dict(t) for t in b]
        next(row for row in bad if "population" in row)["population"]="42"
        with self.assertRaises(ValueError):
            verify(pair,a,bad)
        with self.assertRaises(ValueError):
            verify(pair,b,a)
