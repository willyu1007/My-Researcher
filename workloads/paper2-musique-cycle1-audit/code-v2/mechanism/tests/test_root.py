import unittest
from tempfile import TemporaryDirectory
from pathlib import Path
from hashlib import sha256
import packets

class Verify(unittest.TestCase):
    def test_prejoin_relative_names_are_rooted_at_study(self):
        with TemporaryDirectory() as d:
            root=Path(d)
            (root/"protocol").mkdir()
            p=root/"protocol/start.sha256"
            p.write_text(sha256(b"a").hexdigest()+"  scope.md\n")
            (root/"scope.md").write_bytes(b"a")
            packets.verify_manifest(p)
            (root/"scope.md").write_bytes(b"b")
            with self.assertRaises(ValueError):
                packets.verify_manifest(p)
