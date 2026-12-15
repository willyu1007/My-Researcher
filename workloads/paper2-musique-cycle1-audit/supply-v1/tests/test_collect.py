from unittest import TestCase
from pathlib import Path
from tempfile import TemporaryDirectory
import json
from collect import audited, read


class TestArchive(TestCase):
    def test_pins_and_capture_fail_closed(self):
        with TemporaryDirectory() as d:
            p = Path(d)/'envelope.json'
            self.assertRaises(ValueError, audited, p, {"x":5}, False)
            audited(p, {"x":5}, True)
            self.assertEqual(read(p), {"x":5})
            audited(p, {"x":5}, False)
            with self.assertRaises(FileExistsError):
                audited(p, {"x":5}, True)
            with self.assertRaises(ValueError):
                audited(p, {"x":6}, False)
            self.assertEqual(json.loads(p.read_text()), {"x":5})
