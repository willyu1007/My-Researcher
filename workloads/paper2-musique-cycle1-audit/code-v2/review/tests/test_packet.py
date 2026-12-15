import json
import tempfile
import unittest
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile
from test_returns import CASE, ROW, CASES, wire
from handoff import blind_packet


class Adjudication(unittest.TestCase):
    def test_initial_read_has_only_source_and_original_software(self):
        raw = blind_packet(CASES)
        with ZipFile(BytesIO(raw)) as z:
            names = {x.removeprefix("independent/") for x in z.namelist()}
            self.assertEqual(names, {"cases/01.json","reader_tool.py","check.py","measurement.py",
                                     "reader.md","integrity.sha256","start-here.txt"})
            self.assertEqual(json.loads(z.read("independent/cases/01.json")), CASE)
            self.assertIn(b"Source credit", z.read("independent/start-here.txt"))
            self.assertIsNone(z.testzip())
        with self.assertRaises(ValueError):
            blind_packet({"fiction":CASE | {"first":ROW}})
        with self.assertRaises(ValueError):
            blind_packet({"fiction":CASE | {"pool":{"p01":CASE["pool"]["p01"] | {"hidden": True}}}})

    def test_release_rejects_incomplete_independent_pass_or_altered_input(self):
        from handoff import final_packet
        from locked import digest
        panels = wire({"case":CASE,"first":ROW,"second":ROW})
        for initial, before in ((b"",panels), (wire(ROW,ROW),panels), (wire(ROW),panels+b" ")):
            with self.assertRaises(ValueError):
                final_packet(CASES, initial, before, digest(panels))
        answers = wire(ROW)
        raw = final_packet(CASES, answers, panels, digest(panels))
        self.assertEqual(raw, final_packet(CASES, answers, panels, digest(panels)))
        with ZipFile(BytesIO(raw)) as z:
            self.assertEqual(z.read("final/responses.jsonl"), answers)
            self.assertEqual(z.read("final/reasons/01.txt"), b"")
            self.assertIn(b"stated", z.read("final/comparisons/01.txt"))
            self.assertFalse(any("private" in s or "pre-review" in s for s in z.namelist()))

    def test_final_export_demands_a_separate_reason_per_item_and_no_overwrite(self):
        from handoff import final_packet
        from locked import digest
        import subprocess, sys
        panels = wire({"case":CASE,"first":ROW,"second":ROW})
        with tempfile.TemporaryDirectory() as tmp:
            with ZipFile(BytesIO(final_packet(CASES, wire(ROW), panels, digest(panels)))) as z:
                z.extractall(tmp)
            root = Path(tmp)/"final"
            def submit():
                return subprocess.run([sys.executable, "-B", "conclude.py"],cwd=root,capture_output=True)
            self.assertNotEqual(submit().returncode,0)
            self.assertFalse((root/"decisions.jsonl").exists())
            (root/"reasons/01.txt").write_text("Confirmed on original sources.")
            r = submit()
            self.assertEqual(r.returncode,0,r.stderr)
            result = json.loads((root/"decisions.jsonl").read_bytes())
            self.assertEqual(result,{"record":ROW,"rationale":"Confirmed on original sources."})
            self.assertNotEqual(submit().returncode,0)
