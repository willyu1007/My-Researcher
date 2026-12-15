import unittest


class Materials(unittest.TestCase):
    def test_fictional_scenarios_and_label_barrier(self):
        from fact_cases import scenarios
        from verify_claims import anonymous
        cases, trials = scenarios()
        self.assertEqual((len(cases), len(trials)), (6, 24))
        for k, c in cases.items():
            items = [t for t in trials.values() if t['case'] == k]
            self.assertEqual(len(items), 4)
            self.assertEqual(len(c['steps']), 2)
            self.assertEqual(set(c), {"id", "question", "steps", "pool"})
            for it in items:
                visible = anonymous(c, it['raw'])
                self.assertEqual(set(visible), {"id", "claims"})
                self.assertIn(it['intent'], ('yes','no','missing','ambiguous'))
                self.assertTrue(all(b is None or set(b) == {"pins","refs"} for b in visible['claims']))
        self.assertEqual({t['intent'] for t in trials.values()}, {'yes','no','missing','ambiguous'})

    @unittest.skipUnless(__import__('os').getenv('P516_AGENT_STUDY'), "local receipts required")
    def test_keepers_receive_source_only_and_no_label_driven_additions(self):
        from intake import sources
        from collections import Counter
        cases, links, item = sources()
        self.assertEqual(len(cases), 35)
        self.assertEqual(Counter(item.values()), {"Q":2,"C":17,"E":5,"H":5,"F":6})
        for k, c in cases.items():
            self.assertEqual(k, c["id"])
            self.assertEqual(set(c), {"id","pool","question","steps"})
            self.assertEqual(set(links[k]), {"links"})
            self.assertEqual(sorted(c["pool"]), [f"p{i:02d}" for i in range(1,len(c["pool"])+1)])

    @unittest.skipUnless(__import__('os').getenv('P516_AGENT_STUDY'), "local receipts required")
    def test_anonymous_source_packets_only(self):
        from intake import sources, issue_keepers, validate_forms
        from pathlib import Path
        from tempfile import TemporaryDirectory
        with TemporaryDirectory() as d:
            r = Path(d)
            for name in ("protocol", "checks"):
                (r/name).mkdir()
            (r/"protocol/keeper.md").write_text("mock instructions")
            issue_keepers(r)
            cases, meta, layers = sources()
            tasks = {k:(k,list(c["pool"])) for k,c in cases.items()}
            for stage in ("alpha","beta"):
                log = validate_forms(r,stage,cases,meta,tasks)
                self.assertEqual(len(log["index"]),len(cases))
                self.assertTrue(set(log["index"]).isdisjoint(cases))
                for inputs in log['inputs'].values():
                    self.assertEqual(set(inputs), {"reader.py","cases.json","instructions.md"})
            with self.assertRaises(FileExistsError):
                issue_keepers(r)

    @unittest.skipUnless(__import__('os').getenv('P516_AGENT_STUDY'), "local receipts required")
    def test_every_target_once_original_bundles_and_complete_readout(self):
        from pairing import tasks_from_archive
        from collections import Counter
        from intake import history, sources
        cases, meta, layers = sources()
        _,_,_,prior,_ = history()
        tasks, raw, notes = tasks_from_archive()
        self.assertEqual(tasks.keys(),raw.keys())
        self.assertEqual(tasks.keys(),notes.keys())
        self.assertEqual(sum(layers[k] in "CQ" for k,_ in tasks.values()),81)
        self.assertEqual(sum(layers[k]=="F" for k,_ in tasks.values()),24)
        seen, old = set(), Counter()
        for t,(k,pool) in tasks.items():
            if layers[k] not in "EH":
                continue
            self.assertEqual(len(pool),len(cases[k]["pool"]))
            for item in notes[t]["targets"]:
                pos=(k, item["source"], item["step"],item["option"])
                self.assertNotIn(pos,seen)
                seen.add(pos)
                old[item["prior"]] += 1
                _,who,i,j = pos
                b=prior[who][k]["steps"][i-1]["accepted"][j-1]
                self.assertEqual(raw[t]["steps"][i-1]["accepted"],[b])
        self.assertEqual((old["F"], old["L"], old["U"]), (3,3,3))
        self.assertEqual(len(seen),sum(len(s["accepted"]) for k in layers if layers[k] in "EH"
                                       for who in ("a","b") for s in prior[who][k]["steps"]))

    @unittest.skipUnless(__import__('os').getenv('P516_AGENT_STUDY'), "local receipts required")
    def test_review_waits_for_source_lock(self):
        from handoff import issue_review
        from pathlib import Path
        from tempfile import TemporaryDirectory
        with TemporaryDirectory() as d:
            with self.assertRaisesRegex(ValueError, "register"):
                issue_review(Path(d))
            self.assertEqual(list(Path(d).iterdir()), [])

    def test_early_or_leaky_claim_check_cannot_certify(self):
        from handoff import check_sequence
        keeper = dict(alpha={"time":"21"},beta={"time":"23"})
        issued = dict(gamma={"time":"30"},delta={"time":"40"})
        returned = dict(gamma={"seals":{"g01":{"first_checked":"39"}}},delta={"seals":{"d01":{"first_checked":"50"}}})
        with self.assertRaisesRegex(ValueError, "overlap"):
            check_sequence(keeper,issued,returned)
        returned["gamma"]["seals"]["g01"]["first_checked"]="49"
        check_sequence(keeper,issued,returned)
        keeper["beta"]["time"]="31"
        with self.assertRaisesRegex(ValueError, "overlap"):
            check_sequence(keeper,issued,returned)
