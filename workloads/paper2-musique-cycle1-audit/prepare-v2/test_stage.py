"""Check the opt-in local archive without reading source text or labels."""
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import stage


class StageTest(unittest.TestCase):
    def test_unpinned_input_is_refused_before_extraction(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "P516-fact-checks.zip").write_bytes(b"invalid")
            with self.assertRaisesRegex(ValueError, "digest"):
                stage.prepare(root, root / "out")
            self.assertFalse((root / "out").exists())

    @unittest.skipUnless(os.getenv("P516_FACT"), "local audit archive unavailable")
    def test_only_pinned_files_and_no_overwrite(self):
        with TemporaryDirectory() as temp:
            root, target = Path(os.environ["P516_FACT"]), Path(temp) / "stage"
            stage.prepare(root, target)
            self.assertEqual({p.name for p in target.iterdir()}, {"code", "corpus", "protocol"})
            self.assertEqual({p.name for p in (target / "corpus").iterdir()}, {"anonymous.json"})
            self.assertEqual({p.name for p in (target / "protocol").iterdir()}, {
                "summary.json", "locations.json", "prospective.json", "numeric.json", "costs.json",
                "precision.json", "assessment.json", "blocks.json", "exhaustive.json",
            })
            self.assertEqual(len(list((target / "code").glob("*.py"))), 8)
            stage.prepare(root, target)
            altered = target / "corpus" / "anonymous.json"
            altered.write_text("changed", encoding="utf-8")
            with self.assertRaises(FileExistsError):
                stage.prepare(root, target)
            self.assertEqual(altered.read_text(), "changed")
