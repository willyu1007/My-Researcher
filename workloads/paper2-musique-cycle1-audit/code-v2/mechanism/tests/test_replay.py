import unittest


class Seal(unittest.TestCase):
    def test_immutable_replay_only_ignores_issuance_clock(self):
        from verify_local_mechanism import compare_log
        a={"inputs":{"p":{"material":"abc"}},"time":"first","seed":516}
        compare_log(a,dict(a,time="later"))
        for changed in [dict(a,seed=517),dict(a,inputs={}),dict(a,raw="extra")]:
            with self.assertRaises(ValueError):
                compare_log(a,changed)

    def test_receipt_checks_bound_artifact_and_absence_of_signoff_at_capture(self):
        from verify_local_mechanism import owner
        from pathlib import Path
        import json,tempfile,hashlib
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)
            artifact=p/"ledger.md"
            artifact.write_bytes(b"x")
            val="sha256:"+hashlib.sha256(b"x").hexdigest()
            data=dict(subject_artifacts=[dict(artifact_ref_or_path=str(artifact),sha256_digest=val)],
                      checks=[dict(status="failed",blocking=False,evidence_digests=[val])],
                      checkpoint_kind="theory_proof",auditor_actor_type="llm")
            (p/"request.json").write_text(json.dumps(data))
            record=dict(data,machine_verdict="passed_with_warnings",primary_subject_digest=val,
                        signed_off_at=None,confirmation_record_id=None)
            (p/"result.json").write_text(json.dumps(dict(replayed=False,checkpoint=record)))
            owner(p)
            artifact.write_bytes(b"y")
            with self.assertRaises(ValueError):
                owner(p)
