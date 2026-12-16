"""Unit tests for the zero-leakage, exact-rational Natural Certificate Audit (Paper 2 / P516).

Verifies:
  1. Zero leakage (blind input types, TempReason b_d direction-blindness, candidate-order
     permutation invariance, AST/source check for forbidden label identifiers and zero personal paths).
  2. Exact rational arithmetic & certificate verification (exact Fractions, breakpoints,
     non-convexity counterexample, sharp 5-doc & 3-doc & 2-doc obstruction verification,
     fail-closed rejection of tampered certificates, exactness of conflict-clause pruning).
  3. Exact Two-Budget Clean-Cover Criterion (padding_lost n=4, joint-only 2-step obstruction,
     hypergraph transversal tau>=2, span-vs-whole separation).
  4. Byte-for-byte deterministic replay.
"""
from __future__ import annotations

import ast
import json
import os
import random
import sys
import unittest
from fractions import Fraction
from hashlib import sha256
from itertools import combinations
from pathlib import Path

_READOUT_V2_DIR = str(Path(__file__).resolve().parent.parent)
if _READOUT_V2_DIR not in sys.path:
    sys.path.insert(0, _READOUT_V2_DIR)

from theory_cert import solve_coupled_prefix_feasibility  # noqa: E402

from natural_cert.cert_engine import (  # noqa: E402
    audit_musique_certificates,
    audit_tempreason_certificates,
    check_coupled_target_family,
    compute_exact_breakpoints,
    deterministic_top_k,
    find_min_irreducible_obstruction,
    has_nonconvex_pattern,
    verify_certificate_independent,
)
from natural_cert.clean_cover import (  # noqa: E402
    exact_hypergraph_transversal,
    verify_exact_two_budget_clean_cover,
    verify_span_clean_cover,
)
from natural_cert.loaders import (  # noqa: E402
    MusiqueBlindInput,
    MusiqueCase,
    MusiqueEvalSpec,
    MusiqueSentenceBlindInput,
    RegistrationRuleSpec,
    TempReasonBlindInput,
    TempReasonEvalSpec,
    TempReasonQuery,
    split_sentences_deterministic,
)
from natural_cert.run_audit import build_natural_certificate_report  # noqa: E402
from natural_cert.scorers import (  # noqa: E402
    score_musique_blind,
    score_musique_sentences_blind,
    score_tempreason_blind,
)


class TestZeroLeakageAndHygiene(unittest.TestCase):
    def test_no_personal_paths_in_natural_cert_package(self) -> None:
        pkg_dir = Path(__file__).resolve().parent
        forbidden = "/" + "Users" + "/"
        py_files = sorted(pkg_dir.glob("*.py"))
        self.assertGreaterEqual(len(py_files), 6)
        for path in py_files:
            content = path.read_text(encoding="utf-8")
            self.assertNotIn(
                forbidden,
                content,
                f"Personal path fragment found in committed file {path.name}",
            )

    def test_scorers_source_never_references_gold_labels(self) -> None:
        scorers_src = (Path(__file__).resolve().parent / "scorers.py").read_text(encoding="utf-8")
        tree = ast.parse(scorers_src)
        forbidden = {
            "accepted",
            "incompatible",
            "text_answers",
            "neg_answers",
            "kb_answers",
            "register-copper",
            "register-jade",
            "eval_spec",
            "pivot_idx",
            "target_idx",
            "opposite_idx",
        }
        # Inspect all AST identifiers, attribute accesses, imports, and dict subscript keys
        for node in ast.walk(tree):
            if isinstance(node, ast.Name):
                self.assertNotIn(node.id, forbidden)
            elif isinstance(node, ast.Attribute):
                self.assertNotIn(node.attr, forbidden)
            elif isinstance(node, ast.alias):
                self.assertNotIn(node.name, forbidden)
            elif isinstance(node, ast.Subscript) and isinstance(node.slice, ast.Constant):
                self.assertNotIn(str(node.slice.value), forbidden)

    def test_tempreason_b_strictly_direction_blind_and_permutation_invariant(self) -> None:
        facts = (
            "alice worked at alpha lab from jan, 1990 to dec, 1992.",
            "alice worked at beta corp from jan, 1994 to dec, 1996.",
            "alice worked at gamma inc from jan, 1998 to dec, 2000.",
            "alice worked at delta org from jan, 2002 to dec, 2004.",
            "alice worked at epsilon ltd from jan, 2006 to dec, 2008.",
        )
        inp_before = TempReasonBlindInput(
            query_id="T0.before",
            context_idx=0,
            direction="before",
            question="which employer did alice work for before gamma inc?",
            facts=facts,
        )
        inp_after = TempReasonBlindInput(
            query_id="T0.after",
            context_idx=0,
            direction="after",
            question="which employer did alice work for after gamma inc?",
            facts=facts,
        )
        b_bef, c_bef = score_tempreason_blind(inp_before)
        b_aft, c_aft = score_tempreason_blind(inp_after)

        # Exact Fraction types
        self.assertTrue(all(isinstance(x, Fraction) for x in b_bef + c_bef + b_aft + c_aft))
        # Provable direction-blindness of b_d
        self.assertEqual(b_bef, b_aft)
        # Directional reversal of c_d on non-anchor facts: anchor stays +1, sides flip signs!
        self.assertEqual(c_bef[2], Fraction(1))
        self.assertEqual(c_aft[2], Fraction(1))
        self.assertEqual(c_bef[1], -c_aft[1])
        self.assertEqual(c_bef[3], -c_aft[3])
        self.assertGreater(c_bef[1], c_bef[0])  # closer predecessor beats earlier predecessor
        self.assertLess(c_bef[3], c_bef[4])  # closer opposite rival pushed lowest

        # Permutation invariance
        perm = [3, 0, 4, 2, 1]
        inp_perm = TempReasonBlindInput(
            query_id="T0.before.perm",
            context_idx=0,
            direction="before",
            question=inp_before.question,
            facts=tuple(facts[i] for i in perm),
        )
        b_p, c_p = score_tempreason_blind(inp_perm)
        self.assertEqual(b_p, [b_bef[i] for i in perm])
        self.assertEqual(c_p, [c_bef[i] for i in perm])

    def test_musique_scorer_exact_fraction_and_permutation_invariant(self) -> None:
        docs = (
            ("d01", "City Alpha", "The current mayor of Alpha is John Smith as of 2020."),
            ("d02", "City Alpha History", "The former mayor of Alpha in 1995 was Jane Doe."),
            ("d03", "River Beta", "River Beta flows near City Alpha in the north."),
            ("d04", "Unrelated Topic", "Mount Example is a mountain measured in 1980."),
        )
        inp = MusiqueBlindInput(
            case_id="M0",
            question="Who is the current mayor of the city near River Beta in 2020?",
            steps=("River Beta >> city", "who is the current mayor of #1 in 2020"),
            doc_ids=tuple(d[0] for d in docs),
            docs=docs,
        )
        b, c = score_musique_blind(inp)
        self.assertTrue(all(isinstance(x, Fraction) for x in b + c))
        # Year match + "current" should give d01 higher c than d02 (year mismatch 1995 != 2020)
        self.assertGreater(c[0], c[1])

        perm = [2, 0, 3, 1]
        inp_p = MusiqueBlindInput(
            case_id="M0.perm",
            question=inp.question,
            steps=inp.steps,
            doc_ids=tuple(docs[i][0] for i in perm),
            docs=tuple(docs[i] for i in perm),
        )
        bp, cp = score_musique_blind(inp_p)
        self.assertEqual(bp, [b[i] for i in perm])
        self.assertEqual(cp, [c[i] for i in perm])


class TestExactCleanCoverCriterion(unittest.TestCase):
    def test_padding_lost_n4_k2_l4_obstruction(self) -> None:
        # Exact example from location.tex: n=4, P={0,1}, rival={2}, filler={3}
        # Clean at k1=2 ({0,1}), impossible at k2=4 because all 4 docs must be shown!
        res = verify_exact_two_budget_clean_cover(
            n_units=4,
            pos_groups=[[frozenset([0])], [frozenset([1])]],
            rivals=[frozenset([2])],
            h=2,
            k1=2,
            k2=4,
        )
        self.assertTrue(res["safe_exact_k1"])
        self.assertFalse(res["safe_exact_k2"])
        self.assertFalse(res["two_budget_clean_cover"])
        self.assertEqual(res["failure_reason"], "padding_lost_at_k2")
        self.assertTrue(res["brute_force_verified"])

        # With n=5 (adding one inert filler), becomes feasible (n - k2 = 1 >= tau = 1)
        res5 = verify_exact_two_budget_clean_cover(
            n_units=5,
            pos_groups=[[frozenset([0])], [frozenset([1])]],
            rivals=[frozenset([2])],
            h=2,
            k1=2,
            k2=4,
        )
        self.assertTrue(res5["two_budget_clean_cover"])
        self.assertEqual(res5["failure_reason"], "feasible")
        self.assertTrue(res5["brute_force_verified"])

    def test_joint_only_obstruction_and_hypergraph_transversal(self) -> None:
        # Step 1 needs {0}, Step 2 needs {1}, rival needs BOTH {0, 1}.
        step1 = verify_exact_two_budget_clean_cover(
            n_units=6, pos_groups=[[frozenset([0])]], rivals=[frozenset([0, 1])], h=1
        )
        step2 = verify_exact_two_budget_clean_cover(
            n_units=6, pos_groups=[[frozenset([1])]], rivals=[frozenset([0, 1])], h=1
        )
        joint = verify_exact_two_budget_clean_cover(
            n_units=6,
            pos_groups=[[frozenset([0])], [frozenset([1])]],
            rivals=[frozenset([0, 1])],
            h=2,
        )
        self.assertTrue(step1["two_budget_clean_cover"])
        self.assertTrue(step2["two_budget_clean_cover"])
        self.assertFalse(joint["two_budget_clean_cover"])
        self.assertEqual(joint["failure_reason"], "unavoidable_cooccurrence")

        # Transversal of disjoint edges {2,3} and {4,5} is 2
        self.assertEqual(
            exact_hypergraph_transversal([frozenset([2, 3]), frozenset([4, 5])]),
            2,
        )

    def test_span_vs_whole_separation(self) -> None:
        # Positive step 2 and rival share doc d01 but occupy disjoint character intervals
        pos_spans = [
            [(("d00", "body", 0, 10),)],
            [(("d01", "body", 0, 20),)],
        ]
        neg_spans = [(("d01", "body", 25, 45),)]
        whole = verify_exact_two_budget_clean_cover(
            n_units=6,
            pos_groups=[[frozenset([0])], [frozenset([1])]],
            rivals=[frozenset([1])],
            h=2,
        )
        span = verify_span_clean_cover(pos_spans, neg_spans, h=2)
        self.assertFalse(whole["two_budget_clean_cover"])
        self.assertTrue(span["span_clean_within_h"])
        self.assertTrue(span["span_clean_within_h_plus_2"])


class TestExactCertificatesAndObstructions(unittest.TestCase):
    def test_sharp_5doc_witness_verified_as_irreducible_5(self) -> None:
        b = [Fraction(x) for x in (10, 21, 10, 13, -100)]
        c = [Fraction(x) for x in (-110, 79, 92, 37, 155)]
        w0_h, w0_h2 = {0}, {0, 1, 2}
        w1_h, w1_h2 = {1}, {1, 2, 3}
        cert = solve_coupled_prefix_feasibility(
            b, c, lam=Fraction(1), eps=Fraction(10), w0_h=w0_h, w0_h2=w0_h2, w1_h=w1_h, w1_h2=w1_h2
        )
        self.assertFalse(cert["feasible"])
        self.assertEqual(cert["obstruction_doc_count"], 5)
        verify_certificate_independent(
            b, c, Fraction(1), Fraction(10), w0_h, w0_h2, w1_h, w1_h2, cert
        )
        irred = find_min_irreducible_obstruction(
            b, c, Fraction(1), Fraction(10), w0_h, w0_h2, w1_h, w1_h2
        )
        self.assertIsNotNone(irred)
        assert irred is not None
        self.assertEqual(irred["min_irreducible_doc_count"], 5)

    def test_sharp_3doc_coupled_obstruction_irreducible_3(self) -> None:
        # Cycle: ZERO -> D0 -> T0_h -> D1 -> T1_h -> D2 -> ZERO (every 2-doc subset feasible!)
        # eps=1, lam=1:
        #   d0 (in w0_h, out w1_h): b=0, c=-50 -> s0=0, s1=-50
        #   d1 (out w0_h, in w1_h): b=1, c=0   -> s0=1, s1=1
        #   d2 (out w0_h, out w1_h): b=-50, c=53 -> s0=-50, s1=3
        # Check:
        #   d0 vs d1 in Arm 0: s0(0)=0 vs s0(1)=1 -> gap=1 <= 2*eps=2 (2-doc feasible!)
        #   d1 vs d2 in Arm 1: s1(1)=1 vs s1(2)=3 -> gap=2 <= 2*eps=2 (2-doc feasible!)
        #   3-doc cycle sum: eps + s0(0) - s0(1) + s1(1) - s1(2) + eps = 1 + 0 - 1 + 1 - 3 + 1 = -1 < 0!
        b = [Fraction(0), Fraction(1), Fraction(-50)]
        c = [Fraction(-50), Fraction(0), Fraction(53)]
        w0_h = w0_h2 = {0}
        w1_h = w1_h2 = {1}
        cert = solve_coupled_prefix_feasibility(
            b, c, Fraction(1), Fraction(1), w0_h, w0_h2, w1_h, w1_h2
        )
        self.assertFalse(cert["feasible"])
        self.assertEqual(cert["obstruction_doc_count"], 3)
        verify_certificate_independent(
            b, c, Fraction(1), Fraction(1), w0_h, w0_h2, w1_h, w1_h2, cert
        )
        irred = find_min_irreducible_obstruction(
            b, c, Fraction(1), Fraction(1), w0_h, w0_h2, w1_h, w1_h2
        )
        self.assertIsNotNone(irred)
        assert irred is not None
        self.assertEqual(irred["min_irreducible_doc_count"], 3)
        self.assertEqual(irred["mechanism"], "box_coupled_cross_arm")

    def test_tampered_certificate_fails_closed(self) -> None:
        b = [Fraction(1), Fraction(0)]
        c = [Fraction(0), Fraction(1)]
        w0_h = w0_h2 = {0}
        w1_h = w1_h2 = {1}
        cert = solve_coupled_prefix_feasibility(
            b, c, Fraction(2), Fraction(0), w0_h, w0_h2, w1_h, w1_h2
        )
        self.assertTrue(cert["feasible"])
        verify_certificate_independent(
            b, c, Fraction(2), Fraction(0), w0_h, w0_h2, w1_h, w1_h2, cert
        )
        tampered = dict(cert)
        tampered["witness_e"] = ["1", "0"]  # Violates eps=0 box!
        with self.assertRaises(AssertionError):
            verify_certificate_independent(
                b, c, Fraction(2), Fraction(0), w0_h, w0_h2, w1_h, w1_h2, tampered
            )

    def test_existential_nonconvexity_detection_via_exact_breakpoints(self) -> None:
        # Matches theory_cert.py 4-doc counterexample: p=0 in top-3 on [0, 1/2) U (3/2, inf)
        b = [Fraction(0), Fraction(-1), Fraction(3), Fraction(10)]
        c = [Fraction(0), Fraction(2), Fraction(-2), Fraction(0)]
        bps, probes = compute_exact_breakpoints(b, c)
        self.assertIn(Fraction(1, 2), bps)
        self.assertIn(Fraction(3, 2), bps)
        flags = []
        for lam in probes:
            scores = [b[i] + lam * c[i] for i in range(4)]
            strictly_above = sum(1 for i in range(1, 4) if scores[i] > scores[0])
            flags.append(strictly_above <= 2)
        self.assertTrue(has_nonconvex_pattern(flags))

    def test_conflict_clause_pruning_matches_exhaustive_bruteforce(self) -> None:
        rng = random.Random(20261216)
        for _ in range(30):
            n = 7
            b = [Fraction(rng.randint(0, 20), 10) for _ in range(n)]
            c = [Fraction(rng.randint(-10, 10), 10) for _ in range(n)]
            lam = Fraction(rng.choice([0, 1, 2, 4]), 2)
            eps = Fraction(rng.choice([0, 1, 2, 5]), 20)
            w0_h = deterministic_top_k(b, 2)
            w0_h2 = deterministic_top_k(b, 4)
            cores = [frozenset([0, 1]), frozenset([0, 2])]
            rivals = [frozenset([3])]

            pruned = check_coupled_target_family(b, c, lam, eps, w0_h, w0_h2, cores, rivals, 2, 4)

            # Unpruned brute-force reference across all valid clean nested pairs
            bf_feas = False
            for core in cores:
                avail = [i for i in range(n) if i not in core and i != 3]
                for extra in combinations(avail, 2):
                    res = solve_coupled_prefix_feasibility(
                        b, c, lam, eps, w0_h, w0_h2, set(core), set(core) | set(extra)
                    )
                    if res["feasible"]:
                        bf_feas = True
                        break
                if bf_feas:
                    break
            self.assertEqual(pruned["feasible"], bf_feas)


class TestDeterministicReplay(unittest.TestCase):
    def test_synthetic_end_to_end_deterministic_replay(self) -> None:
        facts = (
            "ada worked at alpha from jan, 1980 to dec, 1982.",
            "ada worked at beta from jan, 1984 to dec, 1986.",
            "ada worked at gamma from jan, 1988 to dec, 1990.",
            "ada worked at delta from jan, 1992 to dec, 1994.",
            "ada worked at epsilon from jan, 1996 to dec, 1998.",
        )
        queries = [
            TempReasonQuery(
                blind=TempReasonBlindInput(
                    query_id="TR000.before",
                    context_idx=0,
                    direction="before",
                    question="which employer did ada work for before gamma?",
                    facts=facts,
                ),
                eval_spec=TempReasonEvalSpec(
                    query_id="TR000.before",
                    context_idx=0,
                    direction="before",
                    h=2,
                    n_facts=5,
                    pivot_idx=2,
                    target_idx=1,
                    opposite_idx=3,
                    other_indices=(0, 4),
                ),
            ),
            TempReasonQuery(
                blind=TempReasonBlindInput(
                    query_id="TR000.after",
                    context_idx=0,
                    direction="after",
                    question="which employer did ada work for after gamma?",
                    facts=facts,
                ),
                eval_spec=TempReasonEvalSpec(
                    query_id="TR000.after",
                    context_idx=0,
                    direction="after",
                    h=2,
                    n_facts=5,
                    pivot_idx=2,
                    target_idx=3,
                    opposite_idx=1,
                    other_indices=(0, 4),
                ),
            ),
        ]
        run1 = json.dumps(audit_tempreason_certificates(queries), sort_keys=True)
        run2 = json.dumps(audit_tempreason_certificates(queries), sort_keys=True)
        self.assertEqual(sha256(run1.encode()).hexdigest(), sha256(run2.encode()).hexdigest())

        # Synthetic MuSiQue case replay
        docs = (
            ("d01", "Alpha", "Alpha is in Country Z. Country Z held the 1990 tournament."),
            ("d02", "Country Z", "The current leader of Country Z is Pat Lee."),
            ("d03", "Country Z Old", "The former leader of Country Z in 1970 was Sam Kim."),
            ("d04", "Filler One", "Unrelated geography note about an island."),
            ("d05", "Filler Two", "Unrelated astronomy note about a comet."),
            ("d06", "Filler Three", "Unrelated botany note about a fern."),
        )
        blind = MusiqueBlindInput(
            case_id="M001",
            question="Who is the current leader of the country where Alpha is located?",
            steps=("Alpha >> country", "who is the current leader of #1"),
            doc_ids=tuple(d[0] for d in docs),
            docs=docs,
        )
        unit_ids = []
        units = []
        for did, title, body in docs:
            for sidx, (lo, hi) in enumerate(split_sentences_deterministic(body)):
                unit_ids.append((did, sidx))
                units.append((did, sidx, title, body[lo:hi]))
        sent_blind = MusiqueSentenceBlindInput(
            case_id="M001",
            question=blind.question,
            steps=blind.steps,
            unit_ids=tuple(unit_ids),
            units=tuple(units),
        )
        rspec = RegistrationRuleSpec(
            rule_name="A",
            pos_doc_groups=((frozenset([0]),), (frozenset([1]),)),
            neg_doc_sets=(frozenset([2]),),
            pos_span_groups=(((("d01", "body", 0, 22),),), ((("d02", "body", 0, 44),),)),
            neg_span_sets=((("d03", "body", 0, 52),),),
            pos_sent_groups=((frozenset([0]),), (frozenset([2]),)),
            neg_sent_sets=(frozenset([3]),),
        )
        rules = {k: rspec for k in ("A", "B", "dual", "same", "strict")}
        mcase = MusiqueCase(
            blind=blind,
            sentence_blind=sent_blind,
            eval_spec=MusiqueEvalSpec(
                case_id="M001",
                h=2,
                n_docs=len(docs),
                n_sent_units=len(units),
                doc_ids=blind.doc_ids,
                sent_unit_ids=sent_blind.unit_ids,
                rules=rules,
            ),
        )
        m1 = json.dumps(audit_musique_certificates([mcase]), sort_keys=True)
        m2 = json.dumps(audit_musique_certificates([mcase]), sort_keys=True)
        self.assertEqual(sha256(m1.encode()).hexdigest(), sha256(m2.encode()).hexdigest())
        # Verify sentence scorer exact Fractions too
        bs, cs = score_musique_sentences_blind(sent_blind)
        self.assertTrue(all(isinstance(x, Fraction) for x in bs + cs))

    @unittest.skipUnless(os.environ.get("P516_SUPPLY"), "Set P516_SUPPLY to run full corpus replay check")
    def test_optional_full_corpus_deterministic_replay(self) -> None:
        supply_root = Path(os.environ["P516_SUPPLY"])
        rep1 = json.dumps(build_natural_certificate_report(supply_root), sort_keys=True)
        rep2 = json.dumps(build_natural_certificate_report(supply_root), sort_keys=True)
        self.assertEqual(sha256(rep1.encode()).hexdigest(), sha256(rep2.encode()).hexdigest())


if __name__ == "__main__":
    unittest.main()
