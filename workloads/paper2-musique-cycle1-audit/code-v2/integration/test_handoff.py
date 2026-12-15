import json,unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from human_round import compare_round, collect_review
from sample import prepare,READERS
from analysis_q2 import HERE


class Coordination(unittest.TestCase):
    def test_no_pilot_reuse_or_automatic_human_acceptance(self):
        with TemporaryDirectory() as tmp:
            t=Path(tmp)
            out=t/"comparison"
            for reader in READERS:
                (t/(reader+".jsonl")).write_bytes((HERE/"private/pilot"/reader/"responses.jsonl").read_bytes())
            with self.assertRaisesRegex(ValueError,"pilot"):
                compare_round(t,out)
            self.assertFalse(out.exists())

    def test_synthetic_form_records_both_rounds_and_keeps_references_private(self):
        data,key,_=prepare()
        with TemporaryDirectory() as tmp:
            t=Path(tmp)
            out=t/"comparison"
            for reader,side in READERS.items():
                with (t/(reader+".jsonl")).open("w") as f:
                    for u in key:
                        if key[u]["side"]!=side:
                            continue
                        steps=[{"s":"D" if "#" in q else "M","why":"FORM TEST "+reader} for q in data[u]["steps"]]
                        print(json.dumps({"id":u,"steps":steps}),file=f)
            compare_round(t,out)
            stats=json.loads((out/"pre-review.json").read_text())
            self.assertFalse(stats["human_provenance_verified"])
            self.assertIsNone(stats["statistics"]["Q"]["kappa"])
            lines=(out/"review-input.jsonl").read_text().splitlines()
            self.assertEqual(len(lines),48)
            for line in lines:
                self.assertNotIn("musique_answerable",line)
                self.assertNotIn("__ans",line)
            with self.assertRaises(ValueError):
                collect_review(t,out,out/"review-input.jsonl",t/"final")
            final=t/"returned.jsonl"
            with final.open("w") as f:
                for line in lines:
                    x=json.loads(line)
                    print(json.dumps({"record":x["first"],"rationale":"test only"}),file=f)
            collect_review(t,out,final,t/"final")
            self.assertEqual(len((t/"final/resolved.jsonl").read_text().splitlines()),48)
            self.assertNotIn("approved",(t/"final/summary.json").read_text())

