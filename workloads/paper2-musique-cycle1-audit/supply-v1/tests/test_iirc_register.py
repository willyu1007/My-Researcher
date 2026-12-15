from unittest import TestCase
from iirc_register import assess


class RegisterTests(TestCase):
    def test_counts_map_losses_separately(self):
        data={f"a{i}":dict(stratum=("cue" if i<3 else "other")) for i in range(5)}
        qs={"tier":"qualified","steps":[dict(accepted=[],incompatible=[])]}
        u={"tier":"ambiguous","steps":[dict(accepted=[],incompatible=[])]}
        pop={"cue":{"N":6,"n":3},"other":{"N":7,"n":2}}
        metrics=assess(data,pop,{"a1":qs,"a3":u},{"a1":qs,"a3":qs})
        self.assertEqual(metrics["screened"],2)
        self.assertEqual(metrics["attempted"],5)
        self.assertEqual(metrics["strata"]["cue"]["failed_map"],2)
        self.assertEqual(metrics["strata"]["other"]["Q_possible"],1)
        self.assertEqual(metrics["strata"]["cue"]["Q_both"],1)
        self.assertAlmostEqual(metrics["screen_rates"]["Q_both"],2/13)
