from unittest import TestCase
import kits
import families
import json
from tempfile import TemporaryDirectory
from pathlib import Path
from test_families import kit


class TestKits(TestCase):
    def test_material_and_archive(self):
        with TemporaryDirectory() as d:
            root=Path(d)
            (root/"protocol").mkdir()
            for name in ("kit","fiction","transfer-lock"):
                (root/"protocol"/(name+".md")).write_text("instructions")
            (root/"checks").mkdir()
            (root/"private").mkdir()
            kits.stage(root)
            p=root/"private/fiction/f01"
            (p/"work.json").write_text(json.dumps([kit()]*6))
            import io
            from contextlib import redirect_stdout
            with redirect_stdout(io.StringIO()):
                families.run(p,"check")
                families.run(p,"seal")
            log=json.loads((root/"checks/issue-kits.json").read_bytes())
            digest=kits.sha((p/"sealed.json").read_bytes())
            records,receipt=kits.verify(p,log["inputs"]["f01"],digest,log["ready"])
            self.assertEqual(len(records),6)
            with self.assertRaises(ValueError):
                kits.verify(p,log["inputs"]["f01"],"broken",log["ready"])
