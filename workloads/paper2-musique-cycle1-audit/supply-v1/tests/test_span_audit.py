from unittest import TestCase
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import json
from unittest.mock import patch
from contextlib import redirect_stdout
from io import StringIO

import singletons
from span_audit import exposed, point, entered, opinion, forecasts
import pointer
from public_sample import sha


class TestLocked(TestCase):
    def setUp(self):
        self.c={"u.0":dict(id="u.0",question="Find the winner",steps=["Prize?","Who won #1?"],
                  pool={"x":dict(title="Prize",body="M won prize in 2020."),"h":dict(title="No",body="Discard")})}
        self.c["v.0"]=dict(self.c["u.0"],id="v.0")
        self.sel={"u.0":["x"],"v.0":["h"]}
        self.answers={"u.0":[dict(type="span",pin=["x","body",6,11,"prize"]),dict(type="null",pin=None)],
                      "v.0":[dict(type="null",pin=None),dict(type="blocked",pin=None)]}
        self.seen,self.raw=exposed(self.c,self.sel,self.answers)

    def test_no_activation_or_excess_sources(self):
        self.assertEqual(set(self.seen),{"u.0"})
        self.assertEqual(set(self.seen["u.0"]["pool"]),{"x"})
        self.assertEqual(list(self.raw["u.0"][0]["claim"]["pins"]),["value"])
        self.assertFalse(self.raw["u.0"][1])
        self.sel["u.0"]=["h"]
        with self.assertRaises(ValueError):
            exposed(self.c,self.sel,self.answers)

    def test_vote_types(self):
        for vs,y in (("VV",True),("XX",False),("XF",False),("VX",None),("XU",None)):
            self.assertIs(opinion(vs),y)
        with self.assertRaises(ValueError):
            opinion("LV")

    def test_pointer_receipts_remain_frozen(self):
        with TemporaryDirectory() as f:
            root=Path(f)
            for folder in ("private","protocol","checks"):
                (root/folder).mkdir()
            (root/"protocol/point.md").write_text("This is a test.")
            point(root,"human",self.seen,self.raw,"issue")
            folder=root/"private/point-human/t01"
            (folder/"work.json").write_text(json.dumps([[{"s":["M"],"r":["won"],"c":["2020"]},None]]))
            with redirect_stdout(StringIO()):
                pointer.run(folder,["show","1"])
                pointer.run(folder,["check"])
                pointer.run(folder,["seal"])
            inbox=root/"checks/point-human-delivery.json"
            inbox.write_text(json.dumps({"t01":sha((folder/"sealed.json").read_bytes())}))
            rows=point(root,"human",self.seen,self.raw,"receive")
            self.assertEqual(rows,point(root,"human",self.seen,self.raw,"check"))
            kept,roles=entered(self.seen,self.raw,rows)
            self.assertEqual(kept,self.seen)
            self.assertEqual(roles["u.0"][0]["type"],"claim")
            self.assertEqual(roles["u.0"][0]["claim"]["pins"]["value"],self.answers["u.0"][0]["pin"])
            changed=deepcopy(rows)
            changed["u.0"][0]["claim"]["pins"]["value"][-1]="Prize"
            with self.assertRaises(ValueError):
                entered(self.seen,self.raw,changed)
            inbox.write_text('{"t01":"forgery"}')
            with self.assertRaises(ValueError):
                point(root,"human",self.seen,self.raw,"check")

    def test_no_judgment_from_failed_attribution(self):
        rows={"u.0":[dict(type="unattributed",pin=self.answers["u.0"][0]["pin"],why="broken"),dict(type="absent")]}
        self.assertEqual(entered(self.seen,self.raw,rows),({},{}))
