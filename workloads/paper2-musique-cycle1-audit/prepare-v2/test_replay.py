"""The fixtures here never call a provider or read the project database."""
import importlib.util
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import stage

spec = importlib.util.spec_from_file_location("replay", stage.WORKLOAD / "replay-v2" / "entrypoint.py")
replay = importlib.util.module_from_spec(spec)
spec.loader.exec_module(replay)


class ScoreTest(unittest.TestCase):
    def test_missing_and_open_steps_keep_the_fixed_denominator(self):
        batch = [{"id": "Q01", "h": 3, "r": 3, "observed": {
            "k1": {"guards": "1?0", "exact": "000", "steps": [
                {"votes": "VV"}, {"votes": "VU"}, {"votes": "--"},
            ]},
        }}]
        counts = replay.recount(batch)
        self.assertEqual(counts["steps"], 3)
        self.assertEqual(counts["missing"], 1)
        self.assertEqual(counts["guarded"], {"pass": 1, "open": 1, "whole_pass": 0, "whole_open": 0})
        self.assertEqual(counts["exact"]["pass"], 0)
        self.assertEqual(counts["paired_exact_guarded"], {"01": 1, "0?": 1, "00": 1})
        self.assertEqual(counts["kappa"], 0.0)

    @unittest.skipUnless(os.getenv("P516_FACT"), "local audit archive unavailable")
    def test_budget_and_stratum_counts_reconcile_and_reject_drift(self):
        with TemporaryDirectory() as temp:
            target = Path(temp) / "replay"
            stage.prepare(Path(os.environ["P516_FACT"]), target)
            pins = json.loads(stage.PINS.read_bytes())
            paths = replay.read_inputs(pins, "corpus", target / "corpus")["anonymous"]
            reference = replay.read_inputs(pins, "protocol", target / "protocol")
            tables = replay.measurement(paths, reference["summary"])
            self.assertEqual(set(tables), set(reference["summary"]["main"]))
            for key, total, old, new in [
                ("Q.h", 8, 2, 4), ("Q.h+2", 10, 4, 8), ("Q.both", 18, 6, 12),
                ("C.both", 163, 29, 76), ("QC.both", 181, 35, 88),
            ]:
                row = tables[key]
                self.assertEqual((row["steps"], row["exact"]["pass"], row["guarded"]["pass"]),
                                 (total, old, new))
                self.assertIsNone(row["kappa"])
            self.assertEqual(tables["QC.both"]["missing"], 93)
            self.assertEqual(tables["Q.both"]["contexts"], 2)
            reference["summary"]["main"]["Q.h"]["exact"]["steps"] += 1
            with self.assertRaises(ValueError):
                replay.measurement(paths, reference["summary"])
            (target / "corpus" / "anonymous.json").write_text("[]")
            with self.assertRaisesRegex(ValueError, "digest"):
                replay.read_inputs(pins, "corpus", target / "corpus")
