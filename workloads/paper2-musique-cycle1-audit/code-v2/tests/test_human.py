import unittest
import tempfile
from pathlib import Path
from reader_tool import parse_form, form_fields, commit, page
from test_protocol import CASE, YES, ALT, row

class Human(unittest.TestCase):
    def test_round_trip_and_frozen_offsets(self):
        item=row(YES|{"contrast":ALT})
        fields=form_fields(item)
        self.assertEqual(parse_form(CASE,fields),item)
        html=page([CASE],0,fields,"a-token")
        self.assertIn("2002: 4%.",html)
        self.assertNotIn("<script",html)
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/"responses.jsonl"
            commit(path,[CASE],0,fields)
            original=path.read_text()
            self.assertIn("2003: 7%.",original)
            changed=row(YES|{"refs":[["p01","x"]],"contrast":ALT})
            with self.assertRaises(ValueError):
                commit(path,[CASE],0,form_fields(changed))
            self.assertEqual(path.read_text(),original)
            commit(path,[CASE],0,fields)
            self.assertEqual(len(path.read_text().splitlines()),1)


    def test_packet_no_unrequested_files_or_model_anchors(self):
        from reader_tool import available, selection
        self.assertEqual(available([CASE],{}),1)
        self.assertIsNone(available([CASE],{"demo":{}}))
        self.assertEqual(selection("/1",1),0)
        for path in ("/0","/-1","/../../private","/responses.jsonl","/2"):
            self.assertIsNone(selection(path,1))


