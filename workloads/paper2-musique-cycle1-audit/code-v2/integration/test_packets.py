import unittest, tempfile
from pathlib import Path

class Export(unittest.TestCase):
    def test_archives_exclude_labels_private_ids_and_saved_work(self):
        import json,zipfile
        from packet import distribute
        with tempfile.TemporaryDirectory() as folder:
            zips=distribute(Path(folder))
            self.assertEqual(len(zips),4)
            for path in zips:
                with zipfile.ZipFile(path) as z:
                    names=z.namelist()
                    self.assertEqual(len(names),30)
                    self.assertFalse(any("responses" in p or "private" in p for p in names))
                    cases=[json.loads(z.read(p)) for p in names if "/cases/" in p]
                    self.assertEqual(len(cases),24)
                    self.assertTrue(all(set(c)=={"id","question","steps","pool"} for c in cases))

