import unittest
import json
from locked import HERE
from replay_display import replay


class Replay(unittest.TestCase):
    def test_unedited_drafts_reconstruct_the_old_cross_scores(self):
        output = replay()
        prior = json.loads((HERE/"results/cross-readers.json").read_bytes())
        expected = {(r["row"],r["direction"]):r["fidelity"] for r in prior["rows"]}
        got = {(r["row"],r["direction"]):sum(r["ok"]["original"])/len(r["ok"]["original"])
               for r in output["records"] if r["analysis"]=="cross"}
        self.assertEqual(got,expected)
        self.assertEqual(len(got),16)
        totals = output["cross"]["all"]
        self.assertEqual(totals["groups"],34)
        self.assertEqual(totals["success"]["original"],[28,11])
        self.assertEqual(totals["success"]["duplicate"],[28,11])
        self.assertEqual(output["self"]["all"]["success"]["original"],[34,16])
        self.assertEqual(output["cross"]["both_Q"]["directions"],4)
        self.assertEqual(output["cross"]["one_Q"]["directions"],2)
        for row in output["records"]:
            self.assertNotIn("refs",row)
            self.assertNotIn("value",row)
            self.assertEqual(row["ok"]["original"],row["ok"]["duplicate"])
            self.assertTrue(all(not b or a for a,b in zip(row["ok"]["original"],row["ok"]["split"])))

    def test_independent_check_on_raw_excerpts_and_altered_ledger(self):
        from check_display import verify_display
        x = replay()
        self.assertEqual(verify_display(x)["group_flags"], 34 * 2 * 11)
        x["records"][0]["ok"]["split"][0] = not x["records"][0]["ok"]["split"][0]
        with self.assertRaises(ValueError):
            verify_display(x)
