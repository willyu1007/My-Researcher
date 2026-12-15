from fractions import Fraction as F
import unittest


class Trace(unittest.TestCase):
    def test_singleton_tie_vs_strict_margin(self):
        from trace_bounds import near_list
        # constant zero is optimal only at t=2. The fourth line never wins.
        x = {(0,): (-1, 2), (1,): (1, -2), (2,): (0, 0), (3,): (0, -1)}
        z = near_list(x, (1, 4), 0, 0)
        self.assertEqual(z[(2,)], (2, 2, True, True))
        self.assertNotIn((3,), z)
        z = near_list(x, (1, 4), 0, 1)
        self.assertEqual(z[(2,)], (1, 3, False, False))
        self.assertNotIn((3,), z)
        z = near_list(x, (1, 4), F(1, 2), 0)
        self.assertEqual(z[(3,)], (2, 2, True, True))


    def test_adaptive_additive_matches_all_opponent_halfspaces(self):
        from trace_bounds import near_additive, near_list
        from itertools import combinations, product
        y = [(0, -2), (1, -5), (-1, 2), (F(-1, 3), 0), (2, -4)]
        for domain, r, eta, m in product([(1, 4), (2, 2), (F(1, 2), 1)], (1, 2, 4, 5),
                                          (0, F(1, 3)), (0, F(3, 4))):
            entries = {s: tuple(map(sum, zip(*(y[i] for i in s))))
                       for s in combinations(range(len(y)), r)}
            self.assertEqual(near_additive(y, r, domain, eta, m),
                             near_list(entries, domain, eta, m))


    def test_unknown_labels_never_certify_a_favorable_result(self):
        from trace_bounds import trace, locate
        x = {(0,): (-1, 2), (1,): (1, -2), (2,): (0, 0), (3,): (0, -3)}
        rows = trace(x, {(0,): True, (1,): False}, (1, 4), 0, 1)
        self.assertEqual(locate(rows, 1)["all_good"], (True, True))
        self.assertEqual(locate(rows, 4)["all_bad"], (True, True))
        self.assertEqual(locate(rows, F(5, 4))["all_good"], (False, True))
        self.assertEqual(locate(rows, 2)["all_good"], (False, False))
        self.assertEqual(locate(rows, 2)["some_bad"], (False, False))
        self.assertEqual(locate(rows, 3)["some_bad"], (True, True))
        self.assertEqual(locate(rows, 3)["all_bad"], (True, True))


    def test_additive_trace_and_tie_convention(self):
        from trace_bounds import trace_additive, near_additive, locate
        items = [(0, 0), (1, -2), (0, -10)]
        labels = {(0,): True, (1,): False}
        for m in (0, 1):
            rows = trace_additive(items, 1, labels, (1, 3), 0, m, with_adverse=True)
            self.assertEqual(locate(rows, 2)['some_bad'], (not m, not m))
            self.assertEqual(locate(rows, 2)['all_good'], (False, False))
            self.assertEqual(locate(rows, 2)['all_bad'], (False, False))
        self.assertIsNone(locate(trace_additive(items, 1, {}, (1, 3), 0, 1), 1)['some_bad'])
        self.assertEqual(len(near_additive([(0, 0)]*5, 2, (1, 2), 0, 0)), 10)

    def test_rejects_malformed_or_changing_inputs(self):
        from trace_bounds import near_list, near_additive, trace_additive
        for data in [{}, {(0, 0): (1, 0)}, {(1,): (0.5, 2)}, {(1, 0): (1, 1)}]:
            with self.assertRaises(ValueError):
                near_list(data, (1, 3), 0, 0)
        with self.assertRaises(ValueError):
            near_additive([(1, 2)], 0, (1, 2), 1, 1)
        with self.assertRaises(ValueError):
            trace_additive([(1, 2)], 1, {(3,): True}, (1, 2), 1, 1)


    def test_compare_full_error_cube_with_pruned_partition(self):
        from verify_trace import validate
        sets = {(0,): (0, 0), (1,): (1, -2), (2,): (0, -10), (3,): (-1, 2)}
        q = validate(sets, {(0,): True, (1,): False}, (1, 4), F(1, 3), F(1, 2))
        self.assertGreater(q["corner_points"], 0)
        self.assertEqual(q["retained"], 3)


    def test_fixed_witness_needs_more_references_than_response(self):
        from trace_bounds import reference_cores
        from itertools import combinations
        groups = list(combinations(range(4), 2))
        e = {s: (0, 3*int(3 in s)) for s in groups}
        good = frozenset(s for s in e if 3 in s)
        q = reference_cores(e, (1, 1), 1, 1)
        self.assertEqual(q["response"], good)
        self.assertEqual(q["fixed"], frozenset(groups))
        at = q["segments"][0]["minimal"]
        self.assertEqual(len(at), 3)
        self.assertFalse(any(clause <= good for clause in at))
        self.assertEqual(set.union(*(set(clause) for clause in at)), set(groups))

    def test_all_binary_relabelings_at_isolated_ties(self):
        from verify_cores import validate_cores
        lists = {(0,): (-1, 2), (1,): (1, -2), (2,): (0, 0), (3,): (0, -1)}
        record = validate_cores(lists, (1, 4), 0, 0)
        self.assertEqual(record["relabelings"], 16)
        self.assertEqual(record["fixed_needed"], 3)
        self.assertEqual(record["response_needed"], 3)
        self.assertGreaterEqual(record["atoms"], 5)

    def test_nonadditive_trace_screen_with_explicit_cost(self):
        from trace_bounds import screen_cost, near_list
        x = {(0, 1): (-1, 2), (2, 3): (1, -2), (0, 2): (0, 0),
             (1, 2): (0, -1), (1, 3): (0, -100), (0, 3): (0, -50)}
        result = screen_cost(x, (1, 4), F(1, 4), 0, max_pairs=0)
        self.assertIsNone(result["bands"])
        self.assertEqual(result["nominal_count"], 3)
        self.assertEqual(result["possible_count"], 4)
        self.assertEqual(result["pair_bound"], 16)
        result = screen_cost(x, (1, 4), F(1, 4), 0, max_pairs=16)
        self.assertEqual(result["bands"], near_list(x, (1, 4), F(1, 4), 0))
        # A full tie is costly to label but easy to screen.
        flat = {s: (0, 0) for s in x}
        result = screen_cost(flat, (1, 4), 1, 0, max_pairs=0)
        self.assertEqual(result["pair_bound"], 0)
        self.assertEqual(len(result["bands"]), 6)

    def test_bounded_trace_cannot_report_uncomputed_flags(self):
        from trace_bounds import trace_bounded, trace
        x = {(0,): (-1, 2), (1,): (1, -2), (2,): (0, 0), (3,): (0, -10)}
        lab = {(0,): True, (1,): False}
        part = trace_bounded(x, lab, (1, 4), 0, 1, max_pairs=0, with_adverse=True)
        self.assertIsNone(part["rows"])
        self.assertEqual(part["status"], "screen_capped")
        part = trace_bounded(x, lab, (1, 4), 0, 1, max_pairs=9, with_adverse=True)
        self.assertEqual(part["status"], "adverse_capped")
        self.assertIsNone(part["rows"][0]["some_bad"])
        all_rows = trace_bounded(x, lab, (1, 4), 0, 1, max_pairs=100, with_adverse=True)
        self.assertEqual(all_rows["status"], "complete")
        self.assertEqual(all_rows["rows"], trace(x, lab, (1, 4), 0, 1))
