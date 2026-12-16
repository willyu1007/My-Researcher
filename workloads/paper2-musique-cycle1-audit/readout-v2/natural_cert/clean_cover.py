r"""Independent verifier of the Exact Two-Budget Clean-Cover Criterion (Proposition prop:granularity).

Criterion for budgets (k1, k2) = (h, h + 2) over n candidate units:
    exists P in T_min : |P| <= k1  AND  tau({R \ P : R in N}) <= n - k2
where T_min is the antichain of inclusion-minimal positive covers {A_1 U ... U A_h : A_j in A_j},
and tau(H) is the exact minimum hitting set (transversal) size of residual rivals H
(tau = +inf if empty set in H, i.e., some rival R is already a subset of P).
"""
from __future__ import annotations

from collections import Counter
from itertools import combinations, product
from typing import Any, Sequence

from .loaders import MusiqueCase, TempReasonQuery


def _antichain(sets: Sequence[frozenset[Any]]) -> list[frozenset[Any]]:
    out: list[frozenset[Any]] = []
    for s in sorted(set(sets), key=lambda x: (len(x), sorted(x))):
        if not any(prev.issubset(s) for prev in out):
            out.append(s)
    return out


def minimal_positive_covers(
    pos_groups: Sequence[Sequence[frozenset[Any]]],
) -> list[frozenset[Any]]:
    """Compute inclusion-minimal dependency-closed positive covers T_min."""
    if not pos_groups:
        return []
    covers: list[frozenset[Any]] = [frozenset()]
    for grp in pos_groups:
        if not grp:
            return []
        expanded = [c | frozenset(opt) for c in covers for opt in grp]
        covers = _antichain(expanded)
    return covers


def exact_hypergraph_transversal(edges: Sequence[frozenset[Any]]) -> int | None:
    """Compute exact minimum hitting set size tau(edges), or None if empty edge exists."""
    if not edges:
        return 0
    reduced = _antichain(edges)
    smallest = reduced[0]
    if not smallest:
        return None
    best: int | None = None
    for elem in sorted(smallest):
        sub_edges = [e for e in reduced if elem not in e]
        sub_tau = exact_hypergraph_transversal(sub_edges)
        assert sub_tau is not None
        cand = 1 + sub_tau
        if best is None or cand < best:
            best = cand
            if best == 1:
                break
    return best


def verify_exact_two_budget_clean_cover(
    n_units: int,
    pos_groups: Sequence[Sequence[frozenset[int]]],
    rivals: Sequence[frozenset[int]],
    h: int,
    *,
    k1: int | None = None,
    k2: int | None = None,
    brute_force_check_max_subjects: int = 12,
) -> dict[str, Any]:
    """Verify the Exact Two-Budget Clean-Cover Criterion with optional independent brute-force check."""
    b1 = h if k1 is None else k1
    b2 = h + 2 if k2 is None else k2
    cores = minimal_positive_covers(pos_groups)
    negs = _antichain([frozenset(r) for r in rivals])

    if not cores:
        return {
            "n_units": n_units,
            "h": h,
            "k1": b1,
            "k2": b2,
            "minimal_positive_count": 0,
            "positive_k1": False,
            "positive_k2": False,
            "clean_any": False,
            "clean_within_k1": False,
            "clean_within_k2": False,
            "safe_exact_k1": False,
            "safe_exact_k2": False,
            "two_budget_clean_cover": False,
            "failure_reason": "no_positive_cover",
            "clean_cores_within_k1": [],
            "min_rivals_across_cores": None,
            "max_rivals_across_cores": None,
            "brute_force_verified": False,
        }

    rival_hits = [sum(1 for r in rivals if r.issubset(p)) for p in cores]
    feasible_spans: list[tuple[int, int, frozenset[int], int]] = []
    for p in cores:
        residual = [r - p for r in negs]
        tau = exact_hypergraph_transversal(residual)
        if tau is not None:
            feasible_spans.append((len(p), n_units - tau, p, tau))

    def fits_exact(lo_cut: int, hi_cut: int) -> bool:
        return hi_cut <= n_units and any(lo <= lo_cut and hi_cut <= hi for lo, hi, _, _ in feasible_spans)

    pos_k1 = b1 <= n_units and any(len(p) <= b1 for p in cores)
    pos_k2 = b2 <= n_units and any(len(p) <= b2 for p in cores)
    clean_any = bool(feasible_spans)
    clean_within_k1 = any(lo <= b1 for lo, _, _, _ in feasible_spans)
    clean_within_k2 = any(lo <= b2 for lo, _, _, _ in feasible_spans)
    safe_k1 = fits_exact(b1, b1)
    safe_k2 = fits_exact(b2, b2)
    nested = fits_exact(b1, b2)

    if nested:
        reason = "feasible"
    elif not clean_any:
        reason = "unavoidable_cooccurrence"
    elif not clean_within_k1:
        reason = "capacity_lost_at_k1"
    elif b2 > n_units:
        reason = "pool_smaller_than_k2"
    else:
        reason = "padding_lost_at_k2"

    # Independent brute-force cross-check over all subsets of active subject units
    subjects = sorted(set().union(*negs, *(p for grp in pos_groups for p in grp)))
    brute_ok = False
    if len(subjects) <= brute_force_check_max_subjects:
        pad = n_units - len(subjects)
        bf_small: list[frozenset[int]] = []
        bf_large: list[frozenset[int]] = []
        for sz in range(len(subjects) + 1):
            for combo in combinations(subjects, sz):
                x = frozenset(combo)
                if not all(any(opt.issubset(x) for opt in grp) for grp in pos_groups):
                    continue
                if any(r.issubset(x) for r in negs):
                    continue
                if sz <= b1 <= sz + pad:
                    bf_small.append(x)
                if sz <= b2 <= sz + pad:
                    bf_large.append(x)
        bf_nested = any(
            x.issubset(y) and (b1 - len(x)) <= (b2 - len(y))
            for x in bf_small
            for y in bf_large
        )
        assert bf_nested == nested, f"Brute-force mismatch: {bf_nested} != {nested}"
        assert bool(bf_small) == safe_k1, f"Brute-force k1 mismatch: {bool(bf_small)} != {safe_k1}"
        assert bool(bf_large) == safe_k2, f"Brute-force k2 mismatch: {bool(bf_large)} != {safe_k2}"
        brute_ok = True

    return {
        "n_units": n_units,
        "h": h,
        "k1": b1,
        "k2": b2,
        "minimal_positive_count": len(cores),
        "positive_k1": pos_k1,
        "positive_k2": pos_k2,
        "clean_any": clean_any,
        "clean_within_k1": clean_within_k1,
        "clean_within_k2": clean_within_k2,
        "safe_exact_k1": safe_k1,
        "safe_exact_k2": safe_k2,
        "two_budget_clean_cover": nested,
        "failure_reason": reason,
        "clean_cores_within_k1": [
            {"core": sorted(p), "tau_residual": tau, "max_clean_budget": hi}
            for lo, hi, p, tau in feasible_spans
            if lo <= b1
        ],
        "min_rivals_across_cores": min(rival_hits),
        "max_rivals_across_cores": max(rival_hits),
        "brute_force_verified": brute_ok,
    }


def _interval_covered(
    pieces: tuple[tuple[str, str, int, int], ...],
    witness: tuple[tuple[str, str, int, int], ...],
) -> bool:
    """Check whether union of half-open character intervals in `pieces` covers every interval in `witness`."""
    for doc, field, left, right in witness:
        cursor = left
        for d, f, a, b in sorted(pieces):
            if d == doc and f == field and a <= cursor < b:
                cursor = b
        if cursor < right:
            return False
    return True


def verify_span_clean_cover(
    pos_span_groups: Sequence[Sequence[tuple[tuple[str, str, int, int], ...]]],
    neg_span_sets: Sequence[tuple[tuple[str, str, int, int], ...]],
    h: int,
) -> dict[str, Any]:
    """Independent exact span-level clean-cover verification (half-open character intervals)."""
    if not pos_span_groups or any(not grp for grp in pos_span_groups):
        return {
            "minimal_span_covers": 0,
            "span_clean_any": False,
            "span_clean_within_h": False,
            "span_clean_within_h_plus_2": False,
            "smallest_clean_docs": None,
        }

    # Deduplicate equivalent rival display unions
    unique_negs: list[tuple[tuple[str, str, int, int], ...]] = []
    for neg in neg_span_sets:
        if not any(_interval_covered(neg, prev) and _interval_covered(prev, neg) for prev in unique_negs):
            unique_negs.append(neg)

    unique_pos: dict[tuple[tuple[str, str, int, int], ...], int] = {}
    for choice in product(*pos_span_groups):
        merged = tuple(sorted({span for grp_sp in choice for span in grp_sp}))
        if any(_interval_covered(merged, prev) and _interval_covered(prev, merged) for prev in unique_pos):
            continue
        unique_pos[merged] = sum(1 for neg in unique_negs if _interval_covered(merged, neg))

    minimal_spans = {
        u: hits
        for u, hits in unique_pos.items()
        if not any(v != u and _interval_covered(u, v) for v in unique_pos)
    }
    clean_doc_counts = [
        len({d for d, _, _, _ in u}) for u, hits in minimal_spans.items() if hits == 0
    ]
    smallest = min(clean_doc_counts, default=None)
    return {
        "minimal_span_covers": len(minimal_spans),
        "span_clean_any": bool(clean_doc_counts),
        "span_clean_within_h": smallest is not None and smallest <= h,
        "span_clean_within_h_plus_2": smallest is not None and smallest <= h + 2,
        "smallest_clean_docs": smallest,
    }


def verify_musique_clean_cover_suite(
    cases: Sequence[MusiqueCase],
    archived_passage_coverage: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Independently verify Exact Two-Budget Clean-Cover across all 28 MuSiQue contexts.

    Cross-checks all 5 registration rules (A, B, dual, same, strict) at both whole-passage
    and span levels against checks/passage-coverage.json, plus gold-free sentence units.
    """
    rule_names = ("A", "B", "dual", "same", "strict")
    by_rule: dict[str, Any] = {}

    for rname in rule_names:
        whole_counts: Counter[str] = Counter()
        span_counts: Counter[str] = Counter()
        sent_counts: Counter[str] = Counter()
        whole_clean_ids: list[str] = []
        sent_clean_ids: list[str] = []
        whole_reasons: Counter[str] = Counter()
        per_case_whole: dict[str, dict[str, Any]] = {}

        for case in cases:
            ev = case.eval_spec
            rspec = ev.rules[rname]
            wres = verify_exact_two_budget_clean_cover(
                ev.n_docs, rspec.pos_doc_groups, rspec.neg_doc_sets, ev.h
            )
            sres = verify_span_clean_cover(rspec.pos_span_groups, rspec.neg_span_sets, ev.h)
            sent_res = verify_exact_two_budget_clean_cover(
                ev.n_sent_units,
                rspec.pos_sent_groups,
                rspec.neg_sent_sets,
                ev.h,
                brute_force_check_max_subjects=10,
            )

            whole_counts["n"] += 1
            whole_counts["positive_h"] += int(wres["positive_k1"])
            whole_counts["positive_h_plus_2"] += int(wres["positive_k2"])
            whole_counts["safe_h"] += int(wres["safe_exact_k1"])
            whole_counts["safe_h_plus_2"] += int(wres["safe_exact_k2"])
            whole_counts["two_budget_clean_cover"] += int(wres["two_budget_clean_cover"])
            whole_counts["clean_any"] += int(wres["clean_any"])
            whole_counts["brute_force_verified"] += int(wres["brute_force_verified"])
            whole_reasons[wres["failure_reason"]] += 1
            if wres["two_budget_clean_cover"]:
                whole_clean_ids.append(ev.case_id)

            span_counts["span_clean_any"] += int(sres["span_clean_any"])
            span_counts["span_clean_within_h"] += int(sres["span_clean_within_h"])
            span_counts["span_clean_within_h_plus_2"] += int(sres["span_clean_within_h_plus_2"])

            sent_counts["positive_h"] += int(sent_res["positive_k1"])
            sent_counts["positive_h_plus_2"] += int(sent_res["positive_k2"])
            sent_counts["clean_any"] += int(sent_res["clean_any"])
            sent_counts["clean_within_h"] += int(sent_res["clean_within_k1"])
            sent_counts["clean_within_h_plus_2"] += int(sent_res["clean_within_k2"])
            sent_counts["two_budget_clean_cover"] += int(sent_res["two_budget_clean_cover"])
            if sent_res["two_budget_clean_cover"]:
                sent_clean_ids.append(ev.case_id)

            per_case_whole[ev.case_id] = {
                "h": ev.h,
                "n_docs": ev.n_docs,
                "whole_two_budget_clean_cover": wres["two_budget_clean_cover"],
                "whole_failure_reason": wres["failure_reason"],
                "whole_positive_h": wres["positive_k1"],
                "whole_positive_h_plus_2": wres["positive_k2"],
                "span_clean_within_h": sres["span_clean_within_h"],
                "span_clean_within_h_plus_2": sres["span_clean_within_h_plus_2"],
                "sentence_two_budget_clean_cover": sent_res["two_budget_clean_cover"],
            }

        # Exact fail-closed cross-check against archived passage-coverage.json
        archived_match = False
        if archived_passage_coverage is not None:
            ref = archived_passage_coverage["by_group"]["all/q"]["answers"][rname]["full"]
            assert whole_counts["n"] == ref["n"] == 28
            assert whole_counts["positive_h"] == ref["positive1"]
            assert whole_counts["positive_h_plus_2"] == ref["positive2"]
            assert whole_counts["safe_h"] == ref["safe1"]
            assert whole_counts["safe_h_plus_2"] == ref["safe2"]
            assert whole_counts["two_budget_clean_cover"] == ref["nested"]
            assert whole_counts["clean_any"] == ref["any"]
            assert span_counts["span_clean_any"] == ref["spans_any"]
            assert span_counts["span_clean_within_h"] == ref["spans_within1"]
            assert span_counts["span_clean_within_h_plus_2"] == ref["spans_within2"]
            archived_match = True

        by_rule[rname] = {
            "whole_passage": dict(sorted(whole_counts.items())),
            "whole_failure_reasons": dict(sorted(whole_reasons.items())),
            "whole_clean_cover_case_ids": whole_clean_ids,
            "registered_spans": dict(sorted(span_counts.items())),
            "title_attached_sentences": dict(sorted(sent_counts.items())),
            "sentence_clean_cover_case_ids": sent_clean_ids,
            "archived_passage_coverage_exact_match": archived_match,
            "per_case": per_case_whole,
        }

    return {
        "n_contexts": len(cases),
        "by_registration_rule": by_rule,
    }


def verify_tempreason_clean_cover_suite(queries: Sequence[TempReasonQuery]) -> dict[str, Any]:
    """Independently verify Exact Two-Budget Clean-Cover across all 118 TempReason contexts (236 queries)."""
    out_by_rival: dict[str, Any] = {}
    for rival_mode in ("opposite_twin", "all_other_facts"):
        counts: Counter[str] = Counter()
        reasons: Counter[str] = Counter()
        by_bank_size: dict[int, Counter[str]] = {}
        feasible_query_ids: list[str] = []

        for q in queries:
            ev = q.eval_spec
            pos_groups = [[frozenset([ev.pivot_idx])], [frozenset([ev.target_idx])]]
            if rival_mode == "opposite_twin":
                rivals = [frozenset([ev.opposite_idx])]
            else:
                rivals = [frozenset([ev.opposite_idx])] + [
                    frozenset([i]) for i in ev.other_indices
                ]
            res = verify_exact_two_budget_clean_cover(
                ev.n_facts, pos_groups, rivals, ev.h, k1=2, k2=4
            )
            counts["queries"] += 1
            counts["safe_h_2"] += int(res["safe_exact_k1"])
            counts["safe_h_plus_2_4"] += int(res["safe_exact_k2"])
            counts["two_budget_clean_cover_2_4"] += int(res["two_budget_clean_cover"])
            counts["brute_force_verified"] += int(res["brute_force_verified"])
            reasons[res["failure_reason"]] += 1
            if res["two_budget_clean_cover"]:
                feasible_query_ids.append(ev.query_id)

            bs = by_bank_size.setdefault(ev.n_facts, Counter())
            bs["queries"] += 1
            bs["safe_h_2"] += int(res["safe_exact_k1"])
            bs["two_budget_clean_cover_2_4"] += int(res["two_budget_clean_cover"])

        out_by_rival[rival_mode] = {
            "summary": dict(sorted(counts.items())),
            "contexts_two_budget_clean_cover": len(feasible_query_ids) // 2,
            "failure_reasons": dict(sorted(reasons.items())),
            "by_bank_size": {
                str(k): dict(sorted(v.items())) for k, v in sorted(by_bank_size.items())
            },
            "feasible_query_count": len(feasible_query_ids),
        }

    return {
        "n_contexts": len(queries) // 2,
        "n_directional_queries": len(queries),
        "h": 2,
        "budgets": [2, 4],
        "by_rival_definition": out_by_rival,
    }
