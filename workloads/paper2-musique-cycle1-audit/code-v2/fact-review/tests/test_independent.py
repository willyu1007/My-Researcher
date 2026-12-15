import unittest


class Replay(unittest.TestCase):
    def test_singleton_ties_and_varying_assignment(self):
        from verify_numeric import sweep
        atoms=[["0","0",["k1"]],["0","1",["k1"]],["1","1",["k1","k2"]],
               ["1","2",["k2"]],["2","2",["k2","k3"]],["2","3",["k3"]],["3","3",["k3"]]]
        item = lambda x:dict(guarded=x,semantic=x,exact=x,forced=False,disputed=False)
        visible = {"k1":item(True),"k2":item(True),"k3":item(True)}
        results=sweep(atoms,visible)
        self.assertEqual(results["assignments"],8)
        self.assertEqual(results["returns"],1)
        self.assertEqual(results["distance"],1)
        self.assertFalse(results["statuses"]["guarded"]["possible"])
        visible["k2"]=item(False)
        self.assertTrue(sweep(atoms,visible)["statuses"]["guarded"]["unavoidable"])
        visible["k3"]=dict(item(False),forced=True)
        self.assertIsNone(sweep(atoms,visible)["distance"])
        atoms[1][0]="1/2"
        with self.assertRaises(ValueError):
            sweep(atoms,visible)

    def test_independent_local_state_and_predecessor_ledger(self):
        from verify_numeric import regrade
        ledger=[dict(status="valid", votes="VV", levels="UW", dependencies=[]),
                dict(status="valid", votes="VV", levels="RR", dependencies=[1])]
        self.assertEqual(regrade(ledger), ("??","11"))
        ledger[0]["votes"]="XF"
        self.assertEqual(regrade(ledger), ("00","00"))
        ledger[0].update(votes="LL",levels="RR")
        self.assertEqual(regrade(ledger), ("??","00"))
        ledger[1]["dependencies"]=[2]
        with self.assertRaises(ValueError):
            regrade(ledger)
