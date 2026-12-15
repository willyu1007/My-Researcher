import unittest,json
from pathlib import Path
from tempfile import TemporaryDirectory
from test_reader import C,ROW
import chain,reader

class Chain(unittest.TestCase):
    def test_return_requires_exact_inputs_and_final_checked_syntax(self):
        with TemporaryDirectory() as td:
            src=Path(td)
            (src/'cases.json').write_text(json.dumps([C]))
            (src/'work.txt').write_text(ROW)
            reader.run(src,["seal"])
            before=chain.inputs(src)
            x=chain.inspect(src,before)
            self.assertEqual(x["records"][0]["tier"],"qualified")
            self.assertEqual(x["blocked_checks"],0)
            for name in ["cases.json","return.jsonl","attempts/0001.txt","work.txt"]:
                target=src/name
                data=target.read_bytes()
                target.chmod(0o600)
                target.write_bytes(data+b" ")
                with self.assertRaises(ValueError):chain.inspect(src,before)
                target.write_bytes(data)

    def test_all_readings_are_locked_before_release(self):
        plan={"rows":{"x":{"swap":1},"y":{"swap":0}}}
        a={k:{"id":k,"example":"left"} for k in ("x","y")}
        b={k:{"id":k,"example":"right"} for k in ("x","y")}
        with self.assertRaises(ValueError):chain.disclose(plan,{"a":a,"b":b,"j":{"x":a["x"]}})
        with self.assertRaises(ValueError):chain.disclose(plan,{"a":a,"b":a,"j":b})
        # The same category at a row is allowed, exact reuse of all original text is flagged.
        j={k:dict(r,example="independent") for k,r in b.items()}
        comp=chain.disclose(plan,{"a":a,"b":b,"j":j})
        self.assertEqual(comp["x"]["A"],b["x"])
        self.assertEqual(comp["y"]["B"],b["y"])
        self.assertEqual(comp["x"]["self"],j["x"])

    def test_changed_record_is_rejected_against_independent_receipt(self):
        with TemporaryDirectory() as td:
            p=Path(td)
            (p/"a").write_bytes(b"abc")
            lock=chain.hashes(p,[p/"a"])
            chain.verify(p,lock)
            (p/"a").write_bytes(b"abcd")
            with self.assertRaises(ValueError):chain.verify(p,lock)
            chain.write(p/"x",dict(data=1))
            with self.assertRaises(FileExistsError):chain.write(p/"x",dict(data=2))
