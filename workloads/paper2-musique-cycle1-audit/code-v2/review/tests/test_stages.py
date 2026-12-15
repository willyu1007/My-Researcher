import json
import tempfile
import unittest
from pathlib import Path

from test_returns import ROW, CASES, wire
from locked import HERE, sources
from intake import fingerprint
from stages import check_input


class Stages(unittest.TestCase):
    def test_no_aggregates_or_labels_when_returns_are_missing(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            data, _, packets = sources()
            observe = check_input(root, data, packets, set())
            self.assertEqual(len(observe["missing"]),4)
            self.assertFalse(observe["ready_for_comparison"])
            self.assertNotIn("statistics",observe)
            self.assertFalse(observe["human_provenance_verified"])
            self.assertEqual(list(root.iterdir()), [])

    def test_reshuffled_model_file_is_held(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            raw = wire(ROW)
            path = root/"a.jsonl"
            path.write_text(json.dumps(ROW, sort_keys=True)+"\n")
            observe = check_input(root, CASES, {"a":set(CASES)}, {fingerprint(raw)})
            self.assertFalse(observe["ready_for_comparison"])
            self.assertEqual(observe["reuse_caution"], ["a"])
            self.assertNotIn("stated", str(observe))

    def test_same_answer_sheet_needs_independence_check(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for reader in ("a","b"):
                (root/f"{reader}.jsonl").write_bytes(wire(ROW))
            observe = check_input(root, CASES, {"a":set(CASES), "b":set(CASES)}, set())
            self.assertTrue(observe["reuse_caution"])
            self.assertFalse(observe["ready_for_comparison"])
            (root/"b.jsonl").write_bytes(wire({"id":"fiction","steps":[{"s":"M","why":"not enough"}]}))
            observe = check_input(root, CASES, {"a":set(CASES), "b":set(CASES)}, set())
            self.assertTrue(observe["ready_for_comparison"])
            self.assertFalse(observe["human_provenance_verified"])

    def test_two_exports_archive_and_recheck_originals(self):
        from stages import snapshot, release, verify_snapshot
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            inbox = base/"inbox"
            inbox.mkdir()
            for name, raw in (("a",wire(ROW)), ("b",wire({"id":"fiction","steps":[{"s":"M","why":"no"}]}))):
                (inbox/(name+".jsonl")).write_bytes(raw)
            observed = check_input(inbox, CASES, {"a":set(CASES),"b":set(CASES)}, set())
            first, second = base/"one", base/"two"
            panel = wire(dict(case=CASES["fiction"], first=ROW,
                              second=json.loads((inbox/"b.jsonl").read_bytes()))).decode()
            stats = json.dumps({"commitments":{k:v["sha256"] for k,v in observed["receipts"].items()},
                                "statistics":{"Q":{"kappa":0,"raw":0}}})
            snapshot(first, CASES, inbox, observed, stats, panel)
            self.assertTrue((first/"independent.zip").exists())
            self.assertFalse((first/"final.zip").exists())
            self.assertEqual((first/"returned/a.jsonl").read_bytes(), wire(ROW))
            with self.assertRaises(FileExistsError):
                snapshot(first, CASES, inbox, observed, stats, panel)
            with self.assertRaises(ValueError):
                release(first, second, CASES, b"")
            self.assertFalse(second.exists())
            release(first, second, CASES, wire(ROW))
            self.assertTrue((second/"final.zip").exists())
            self.assertEqual((second/"initial.jsonl").read_bytes(), wire(ROW))
            verify_snapshot(second)
            (first/"comparison/review-input.jsonl").write_text("")
            with self.assertRaises(ValueError):
                release(first, base/"changed", CASES, wire(ROW))
            self.assertFalse((base/"changed").exists())

    def test_full_file_reuse_and_wrong_chain_do_not_unseal(self):
        from stages import forbid_reuse, validate_chain, record
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            first = root/"first"
            second = root/"second"
            record(first, {"returned/a.jsonl":wire(ROW)})
            record(second, {"prior.sha256":b"incorrect"})
            with self.assertRaises(ValueError):
                validate_chain(first, second)
            with self.assertRaises(ValueError):
                forbid_reuse(wire(ROW), CASES, {fingerprint(wire(ROW))})
