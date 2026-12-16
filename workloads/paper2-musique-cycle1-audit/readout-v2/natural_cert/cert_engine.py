"""Exact-rational breakpoint, clean-cover metric, and coupled 5-doc obstruction engine.

Reuses readout-v2/theory_cert.py (solve_coupled_prefix_feasibility) strictly read-only.
All scores, breakpoints, deltas, witnesses, and obstruction cycles are verified in exact
fractions.Fraction arithmetic.
"""
from __future__ import annotations

import sys
from collections import Counter, defaultdict
from fractions import Fraction
from itertools import combinations, permutations
from pathlib import Path
from typing import Any, Sequence

# Resolve sibling readout-v2/theory_cert.py cleanly without hardcoded user paths
_READOUT_V2_DIR = str(Path(__file__).resolve().parent.parent)
if _READOUT_V2_DIR not in sys.path:
    sys.path.insert(0, _READOUT_V2_DIR)

from theory_cert import solve_coupled_prefix_feasibility  # noqa: E402

from .clean_cover import exact_hypergraph_transversal, minimal_positive_covers  # noqa: E402
from .loaders import MusiqueCase, TempReasonQuery  # noqa: E402
from .scorers import (  # noqa: E402
    score_musique_blind,
    score_musique_sentences_blind,
    score_tempreason_blind,
)

LAM_GRID: tuple[Fraction, ...] = (
    Fraction(0),
    Fraction(1, 10),
    Fraction(1, 4),
    Fraction(1, 2),
    Fraction(1),
    Fraction(2),
    Fraction(4),
    Fraction(8),
    Fraction(16),
)

EPS_GRID: tuple[Fraction, ...] = (
    Fraction(0),
    Fraction(1, 20),
    Fraction(1, 10),
    Fraction(1, 4),
)

STRICT_GAP_EPS = Fraction(1, 10000)


def _frac_summary(val: Fraction) -> dict[str, Any]:
    return {"exact": str(val), "decimal": round(float(val), 6)}


def deterministic_top_k(scores: Sequence[Fraction], k: int) -> set[int]:
    """Deterministic top-k indices breaking exact Fraction ties by canonical doc index."""
    assert 0 <= k <= len(scores)
    return set(sorted(range(len(scores)), key=lambda i: (-scores[i], i))[:k])


def compute_exact_breakpoints(
    b: Sequence[Fraction],
    c: Sequence[Fraction],
) -> tuple[list[Fraction], list[Fraction]]:
    """Return (sorted_positive_breakpoints, exhaustive_probe_points) in exact Fraction arithmetic.

    Between consecutive positive breakpoints 0 = beta_0 < beta_1 < ... < beta_m, the strict
    score ordering of b_i + lam * c_i is invariant. Probing 0, every midpoint (beta_t + beta_{t+1})/2,
    every breakpoint beta_t, and beta_m + 1 exhaustively covers all achievable orderings on [0, inf).
    """
    n = len(b)
    bps: set[Fraction] = set()
    for i in range(n):
        for j in range(i + 1, n):
            dc = c[i] - c[j]
            if dc != 0:
                lam = (b[j] - b[i]) / dc
                if lam > 0:
                    bps.add(lam)
    sorted_bps = sorted(bps)
    probes: list[Fraction] = [Fraction(0)]
    prev = Fraction(0)
    for bp in sorted_bps:
        probes.append((prev + bp) / 2)
        probes.append(bp)
        prev = bp
    probes.append(prev + Fraction(1))
    return sorted_bps, probes


def has_nonconvex_pattern(flags: Sequence[bool]) -> bool:
    """Return True iff sequence exhibits a True -> ... -> False -> ... -> True return."""
    seen_true = False
    seen_false_after_true = False
    for val in flags:
        if val and not seen_true:
            seen_true = True
        elif not val and seen_true:
            seen_false_after_true = True
        elif val and seen_false_after_true:
            return True
    return False


def verify_certificate_independent(
    b: Sequence[Fraction],
    c: Sequence[Fraction],
    lam: Fraction,
    eps: Fraction,
    w0_h: set[int],
    w0_h2: set[int],
    w1_h: set[int],
    w1_h2: set[int],
    cert: dict[str, Any],
    *,
    strict_gap: Fraction = Fraction(0),
) -> None:
    """Fail-closed independent verifier for every feasible witness or negative-cycle obstruction."""
    n = len(b)
    if cert["feasible"]:
        e_vec = [Fraction(x) for x in cert["witness_e"]]
        assert len(e_vec) == n
        th = {k: Fraction(v) for k, v in cert["witness_thresholds"].items()}
        for i in range(n):
            assert -eps <= e_vec[i] <= eps, f"Box violated for doc {i}"
            s0 = b[i] + e_vec[i]
            s1 = b[i] + lam * c[i] + e_vec[i]
            for wset, tkey, sc in (
                (w0_h, "T0_h", s0),
                (w0_h2, "T0_h2", s0),
                (w1_h, "T1_h", s1),
                (w1_h2, "T1_h2", s1),
            ):
                if i in wset:
                    assert sc >= th[tkey], f"In-cut violated {tkey} doc {i}"
                else:
                    assert sc <= th[tkey] - strict_gap, f"Out-cut violated {tkey} doc {i}"
        return

    edges = cert["cycle_edges"]
    assert len(edges) >= 2
    assert edges[0]["from"] == edges[-1]["to"], "Obstruction cycle does not close"
    visited: set[str] = set()
    total_w = Fraction(0)
    docs_used: set[int] = set()
    for idx, edge in enumerate(edges):
        u = edge["from"]
        v = edge["to"]
        w = Fraction(edge["weight"])
        assert u not in visited, "Obstruction cycle is not simple"
        visited.add(u)
        if idx + 1 < len(edges):
            assert v == edges[idx + 1]["from"], "Broken cycle edge chain"
        # Independently verify edge weight matches the exact linear system
        doc_i = edge["doc"]
        assert doc_i is not None and 0 <= doc_i < n
        docs_used.add(doc_i)
        s0 = b[doc_i]
        s1 = b[doc_i] + lam * c[doc_i]
        lbl = edge["label"]
        if lbl.startswith("e_") and lbl.endswith("<=eps"):
            assert u == "ZERO" and v == f"D_{doc_i}" and w == eps
        elif lbl.startswith("e_") and lbl.endswith(">=-eps"):
            assert u == f"D_{doc_i}" and v == "ZERO" and w == eps
        elif lbl.startswith("in:arm0_h:"):
            assert u == f"D_{doc_i}" and v == "T0_h" and doc_i in w0_h and w == s0
        elif lbl.startswith("out:arm0_h:"):
            assert u == "T0_h" and v == f"D_{doc_i}" and doc_i not in w0_h and w == -s0 - strict_gap
        elif lbl.startswith("in:arm0_h2:"):
            assert u == f"D_{doc_i}" and v == "T0_h2" and doc_i in w0_h2 and w == s0
        elif lbl.startswith("out:arm0_h2:"):
            assert u == "T0_h2" and v == f"D_{doc_i}" and doc_i not in w0_h2 and w == -s0 - strict_gap
        elif lbl.startswith("in:arm1_h:"):
            assert u == f"D_{doc_i}" and v == "T1_h" and doc_i in w1_h and w == s1
        elif lbl.startswith("out:arm1_h:"):
            assert u == "T1_h" and v == f"D_{doc_i}" and doc_i not in w1_h and w == -s1 - strict_gap
        elif lbl.startswith("in:arm1_h2:"):
            assert u == f"D_{doc_i}" and v == "T1_h2" and doc_i in w1_h2 and w == s1
        elif lbl.startswith("out:arm1_h2:"):
            assert u == "T1_h2" and v == f"D_{doc_i}" and doc_i not in w1_h2 and w == -s1 - strict_gap
        else:
            raise AssertionError(f"Unrecognized edge label: {lbl}")
        total_w += w

    assert total_w == Fraction(cert["cycle_weight"])
    assert total_w < 0, f"Extracted cycle weight not strictly negative: {total_w}"
    assert sorted(docs_used) == cert["obstruction_docs"]
    assert len(docs_used) == cert["obstruction_doc_count"]
    assert 2 <= len(docs_used) <= 5, f"Theorem violation: {len(docs_used)} docs in obstruction cycle"


L_NODES: tuple[str, ...] = ("ZERO", "T0_h", "T0_h2", "T1_h", "T1_h2")


def _classify_non_doc_nodes(non_doc_nodes: Sequence[str]) -> str:
    uses_zero = "ZERO" in non_doc_nodes
    arm0_nodes = [x for x in non_doc_nodes if x.startswith("T0_")]
    arm1_nodes = [x for x in non_doc_nodes if x.startswith("T1_")]
    if not uses_zero:
        return "eps_independent_cross_arm"
    if arm0_nodes and arm1_nodes:
        return "box_coupled_cross_arm"
    if len(arm1_nodes) == 2 or len(arm0_nodes) == 2:
        return "box_coupled_two_budget"
    return "box_single_cut"


def find_min_irreducible_obstruction(
    b: Sequence[Fraction],
    c: Sequence[Fraction],
    lam: Fraction,
    eps: Fraction,
    w0_h: set[int],
    w0_h2: set[int],
    w1_h: set[int],
    w1_h2: set[int],
    *,
    strict_gap: Fraction = Fraction(0),
) -> dict[str, Any] | None:
    """Find the exact minimum number of distinct documents k_min in {2, 3, 4, 5} forming a negative cycle.

    Reduces the bipartite difference-constraint graph to the 5-vertex supergraph on
    L = {ZERO, T0_h, T0_h2, T1_h, T1_h2} and exhaustively checks directed cycles of length
    2, 3, 4, 5 in increasing order using exact Fraction arithmetic.
    """
    n = len(b)
    pair_top: dict[tuple[str, str], list[tuple[Fraction, int]]] = {}
    for u in L_NODES:
        for v in L_NODES:
            if u == v:
                continue
            cands: list[tuple[Fraction, int]] = []
            for i in range(n):
                s0 = b[i]
                s1 = b[i] + lam * c[i]
                if u == "ZERO":
                    w1 = eps
                elif u == "T0_h":
                    if i in w0_h:
                        continue
                    w1 = -s0 - strict_gap
                elif u == "T0_h2":
                    if i in w0_h2:
                        continue
                    w1 = -s0 - strict_gap
                elif u == "T1_h":
                    if i in w1_h:
                        continue
                    w1 = -s1 - strict_gap
                else:  # T1_h2
                    if i in w1_h2:
                        continue
                    w1 = -s1 - strict_gap

                if v == "ZERO":
                    w2 = eps
                elif v == "T0_h":
                    if i not in w0_h:
                        continue
                    w2 = s0
                elif v == "T0_h2":
                    if i not in w0_h2:
                        continue
                    w2 = s0
                elif v == "T1_h":
                    if i not in w1_h:
                        continue
                    w2 = s1
                else:  # T1_h2
                    if i not in w1_h2:
                        continue
                    w2 = s1
                cands.append((w1 + w2, i))
            if cands:
                cands.sort(key=lambda x: (x[0], x[1]))
                pair_top[(u, v)] = cands[:5]

    for length in (2, 3, 4, 5):
        for start_idx in range(len(L_NODES)):
            rest = L_NODES[start_idx + 1 :]
            for perm in permutations(rest, length - 1):
                cyc = (L_NODES[start_idx],) + perm
                edges_uv = [(cyc[k], cyc[(k + 1) % length]) for k in range(length)]
                if any(uv not in pair_top for uv in edges_uv):
                    continue
                chosen_docs: list[int] = []
                best_weight: list[Fraction] = []

                def _search(step: int, used: set[int], acc: Fraction) -> bool:
                    if step == length:
                        if acc < 0:
                            best_weight.append(acc)
                            return True
                        return False
                    for w, d in pair_top[edges_uv[step]]:
                        if d not in used:
                            used.add(d)
                            chosen_docs.append(d)
                            if _search(step + 1, used, acc + w):
                                return True
                            chosen_docs.pop()
                            used.remove(d)
                    return False

                if _search(0, set(), Fraction(0)):
                    nodes_sorted = sorted(cyc)
                    return {
                        "min_irreducible_doc_count": length,
                        "non_doc_nodes": nodes_sorted,
                        "mechanism": _classify_non_doc_nodes(nodes_sorted),
                        "docs": sorted(chosen_docs),
                        "cycle_weight": str(best_weight[0]),
                    }
    return None


def classify_obstruction_cycle(cert: dict[str, Any]) -> dict[str, Any]:
    """Classify a verified negative-cycle obstruction by doc count and threshold topology."""
    non_doc_nodes = sorted(
        {e["from"] for e in cert["cycle_edges"] if not e["from"].startswith("D_")}
        | {e["to"] for e in cert["cycle_edges"] if not e["to"].startswith("D_")}
    )
    return {
        "doc_count": int(cert["obstruction_doc_count"]),
        "non_doc_nodes": non_doc_nodes,
        "uses_zero": "ZERO" in non_doc_nodes,
        "mechanism": _classify_non_doc_nodes(non_doc_nodes),
        "cycle_weight": cert["cycle_weight"],
    }


def _extract_conflict_clause(
    cert: dict[str, Any],
) -> tuple[frozenset[int], frozenset[int], frozenset[int], frozenset[int]]:
    """Extract exact conflict clause (in_h, out_h, in_h2, out_h2) from a verified negative cycle.

    Any nested target (w1_h, w1_h2) satisfying:
        in_h <= w1_h  AND  out_h.isdisjoint(w1_h)  AND  in_h2 <= w1_h2  AND  out_h2.isdisjoint(w1_h2)
    contains the exact same directed edges and is guaranteed infeasible with the exact same negative cycle.
    """
    in_h: set[int] = set()
    out_h: set[int] = set()
    in_h2: set[int] = set()
    out_h2: set[int] = set()
    for edge in cert["cycle_edges"]:
        lbl = edge["label"]
        doc_i = edge["doc"]
        if doc_i is None:
            continue
        if lbl.startswith("in:arm1_h:"):
            in_h.add(doc_i)
        elif lbl.startswith("out:arm1_h:"):
            out_h.add(doc_i)
        elif lbl.startswith("in:arm1_h2:"):
            in_h2.add(doc_i)
        elif lbl.startswith("out:arm1_h2:"):
            out_h2.add(doc_i)
    return (frozenset(in_h), frozenset(out_h), frozenset(in_h2), frozenset(out_h2))


def _clause_falsifies(
    clause: tuple[frozenset[int], frozenset[int], frozenset[int], frozenset[int]],
    w1_h: set[int],
    w1_h2: set[int],
) -> bool:
    in_h, out_h, in_h2, out_h2 = clause
    return (
        in_h.issubset(w1_h)
        and out_h.isdisjoint(w1_h)
        and in_h2.issubset(w1_h2)
        and out_h2.isdisjoint(w1_h2)
    )


def check_coupled_target_family(
    b: Sequence[Fraction],
    c: Sequence[Fraction],
    lam: Fraction,
    eps: Fraction,
    w0_h: set[int],
    w0_h2: set[int],
    cores: Sequence[frozenset[int]],
    rivals: Sequence[frozenset[int]],
    k1: int,
    k2: int,
    *,
    strict_gap: Fraction = Fraction(0),
    max_bf_calls_per_core: int = 128,
) -> dict[str, Any]:
    """Check whether ANY valid nested target (w1_h, w1_h2) extending a core in `cores` (and avoiding `rivals`)
    is coupled-feasible with (w0_h, w0_h2) under (b, c, lam, eps).

    Uses exact conflict-clause pruning: every verified negative cycle yields a sound conflict
    clause (in_h, out_h, in_h2, out_h2) that skips all subsequent targets exhibiting the exact
    same negative cycle without re-running Bellman-Ford.
    """
    n = len(b)
    s1 = [b[i] + lam * c[i] for i in range(n)]
    first_fail: tuple[dict[str, Any], set[int], set[int]] | None = None
    all_exhaustive = True
    calls_made = 0
    # Shared sound conflict clauses across all cores (depends only on fixed w0_h, w0_h2, b, c, lam, eps)
    clauses: list[tuple[frozenset[int], frozenset[int], frozenset[int], frozenset[int]]] = []

    for core in cores:
        if len(core) > k1:
            continue
        if any(r.issubset(core) for r in rivals):
            continue
        residual = [r - core for r in rivals]
        tau = exact_hypergraph_transversal(residual)
        if tau is None or tau > n - k2:
            continue

        singleton_forb = frozenset(next(iter(r)) for r in residual if len(r) == 1)
        multi_rivals = [r for r in residual if len(r) >= 2]
        avail = sorted(
            [i for i in range(n) if i not in core and i not in singleton_forb],
            key=lambda i: (-s1[i], i),
        )
        need_h = k1 - len(core)
        need_extra = k2 - k1

        # Branch-and-bound / conflict-pruned search over valid (w1_h, w1_h2) extending `core`
        core_calls = 0

        def _try_pair(w1_h: set[int], w1_h2: set[int]) -> dict[str, Any] | None:
            nonlocal first_fail, calls_made, core_calls
            for cl in clauses:
                if _clause_falsifies(cl, w1_h, w1_h2):
                    return None
            cert = solve_coupled_prefix_feasibility(
                b, c, lam, eps, w0_h, w0_h2, w1_h, w1_h2, strict_gap=strict_gap
            )
            verify_certificate_independent(
                b, c, lam, eps, w0_h, w0_h2, w1_h, w1_h2, cert, strict_gap=strict_gap
            )
            calls_made += 1
            core_calls += 1
            if cert["feasible"]:
                return {
                    "feasible": True,
                    "exhaustive": True,
                    "calls": calls_made,
                    "w1_h": sorted(w1_h),
                    "w1_h2": sorted(w1_h2),
                    "certificate": cert,
                }
            if first_fail is None:
                first_fail = (cert, set(w1_h), set(w1_h2))
            clauses.append(_extract_conflict_clause(cert))
            return None

        # Quick check: does any existing clause already rule out ALL extensions of this core?
        core_dead = False
        for in_h, out_h, in_h2, out_h2 in clauses:
            if (
                in_h.issubset(core)
                and (out_h.isdisjoint(core) if need_h == 0 else out_h.issubset(singleton_forb))
                and in_h2.issubset(core)
                and out_h2.issubset(singleton_forb)
            ):
                core_dead = True
                break
        if core_dead:
            continue

        if need_h == 0:
            w1_h = set(core)
            # Only enumerate extensions NOT ruled out by a single-core-invariant clause
            for extra in combinations(avail, need_extra):
                w1_h2 = w1_h | set(extra)
                if multi_rivals and any(r.issubset(w1_h2) for r in multi_rivals):
                    continue
                hit = _try_pair(w1_h, w1_h2)
                if hit is not None:
                    return hit
                # Early exit if the newly learned clause kills ALL extensions of `core`
                in_h, out_h, in_h2, out_h2 = clauses[-1]
                if (
                    in_h.issubset(core)
                    and out_h.isdisjoint(core)
                    and in_h2.issubset(core)
                    and out_h2.issubset(singleton_forb)
                ):
                    break
                if core_calls >= max_bf_calls_per_core:
                    all_exhaustive = False
                    break
        else:
            for h_fill in combinations(avail, need_h):
                w1_h = set(core) | set(h_fill)
                if multi_rivals and any(r.issubset(w1_h) for r in multi_rivals):
                    continue
                rem_avail = [i for i in avail if i not in w1_h]
                for extra in combinations(rem_avail, need_extra):
                    w1_h2 = w1_h | set(extra)
                    if multi_rivals and any(r.issubset(w1_h2) for r in multi_rivals):
                        continue
                    hit = _try_pair(w1_h, w1_h2)
                    if hit is not None:
                        return hit
                    in_h, out_h, in_h2, out_h2 = clauses[-1]
                    if (
                        in_h.issubset(core)
                        and out_h.issubset(singleton_forb)
                        and in_h2.issubset(core)
                        and out_h2.issubset(singleton_forb)
                    ):
                        core_dead = True
                        break
                    if core_calls >= max_bf_calls_per_core:
                        all_exhaustive = False
                        break
                if core_dead or core_calls >= max_bf_calls_per_core:
                    break

    assert first_fail is not None, "Expected at least one valid core target to be evaluated"
    fail_cert, fail_w1_h, fail_w1_h2 = first_fail
    min_irred = find_min_irreducible_obstruction(
        b, c, lam, eps, w0_h, w0_h2, fail_w1_h, fail_w1_h2, strict_gap=strict_gap
    )
    assert min_irred is not None
    assert 2 <= min_irred["min_irreducible_doc_count"] <= fail_cert["obstruction_doc_count"] <= 5
    return {
        "feasible": False,
        "exhaustive": all_exhaustive,
        "calls": calls_made,
        "certificate": fail_cert,
        "classification": classify_obstruction_cycle(fail_cert),
        "min_irreducible": min_irred,
    }


def _paired_delta_stats(arm0_vals: Sequence[int], arm1_vals: Sequence[int]) -> dict[str, Any]:
    n = len(arm0_vals)
    assert len(arm1_vals) == n and n > 0
    s0 = sum(arm0_vals)
    s1 = sum(arm1_vals)
    wins = sum(1 for a, b in zip(arm0_vals, arm1_vals) if b > a)
    losses = sum(1 for a, b in zip(arm0_vals, arm1_vals) if b < a)
    ties = n - wins - losses
    r0 = Fraction(s0, n)
    r1 = Fraction(s1, n)
    delta = Fraction(s1 - s0, n)
    return {
        "n": n,
        "arm0_count": s0,
        "arm0_rate": _frac_summary(r0),
        "arm1_count": s1,
        "arm1_rate": _frac_summary(r1),
        "delta": _frac_summary(delta),
        "paired_wins": wins,
        "paired_losses": losses,
        "paired_ties": ties,
    }


def audit_tempreason_certificates(queries: Sequence[TempReasonQuery]) -> dict[str, Any]:
    """Run full zero-leakage exact-rational evaluation and coupled certificate audit on TempReason 118."""
    # Precompute strictly blind (b, c) scores and verify direction-blindness of b
    scored: list[tuple[TempReasonQuery, list[Fraction], list[Fraction]]] = []
    by_ctx: dict[int, dict[str, tuple[TempReasonQuery, list[Fraction], list[Fraction]]]] = defaultdict(dict)
    for q in queries:
        b, c = score_tempreason_blind(q.blind)
        scored.append((q, b, c))
        by_ctx[q.blind.context_idx][q.blind.direction] = (q, b, c)

    # Assert exact twin direction-blindness of b_d across all 118 contexts
    for ctx_idx, pair in by_ctx.items():
        assert pair["before"][1] == pair["after"][1], f"b_d leaked direction on ctx {ctx_idx}"

    # 1. Exact rational grid metrics: Arm 0 (lam=0) vs Arm 1 (lam>0)
    def eval_at_lam(lam: Fraction) -> dict[str, Any]:
        c_h_all: list[int] = []
        cl_h_all: list[int] = []
        c_h2_n4: list[int] = []
        cl_h2_n4: list[int] = []
        c_h2_n5: list[int] = []
        cl_h2_n5: list[int] = []
        both_cl_n5: list[int] = []
        twin_both_cl_h: list[int] = []

        per_ctx_h: dict[int, list[int]] = defaultdict(list)
        for q, b, c in scored:
            ev = q.eval_spec
            s = [b[i] + lam * c[i] for i in range(ev.n_facts)]
            w2 = deterministic_top_k(s, 2)
            ok_c2 = int({ev.pivot_idx, ev.target_idx}.issubset(w2))
            ok_cl2 = int(ok_c2 == 1 and ev.opposite_idx not in w2)
            c_h_all.append(ok_c2)
            cl_h_all.append(ok_cl2)
            per_ctx_h[ev.context_idx].append(ok_cl2)
            if ev.n_facts >= 4:
                w4 = deterministic_top_k(s, 4)
                ok_c4 = int({ev.pivot_idx, ev.target_idx}.issubset(w4))
                ok_cl4 = int(ok_c4 == 1 and ev.opposite_idx not in w4)
                c_h2_n4.append(ok_c4)
                cl_h2_n4.append(ok_cl4)
                if ev.n_facts >= 5:
                    c_h2_n5.append(ok_c4)
                    cl_h2_n5.append(ok_cl4)
                    both_cl_n5.append(int(ok_cl2 == 1 and ok_cl4 == 1))

        for ctx_idx in sorted(per_ctx_h):
            twin_both_cl_h.append(int(all(x == 1 for x in per_ctx_h[ctx_idx])))

        return {
            "c_h_all": c_h_all,
            "cl_h_all": cl_h_all,
            "twin_both_cl_h": twin_both_cl_h,
            "c_h2_n4": c_h2_n4,
            "cl_h2_n4": cl_h2_n4,
            "c_h2_n5": c_h2_n5,
            "cl_h2_n5": cl_h2_n5,
            "both_cl_n5": both_cl_n5,
        }

    arm0 = eval_at_lam(Fraction(0))
    grid_metrics: dict[str, Any] = {}
    for lam in LAM_GRID:
        res = eval_at_lam(lam)
        grid_metrics[str(lam)] = {
            "all_236_h2_C": _paired_delta_stats(arm0["c_h_all"], res["c_h_all"]),
            "all_236_h2_Clean": _paired_delta_stats(arm0["cl_h_all"], res["cl_h_all"]),
            "twins_118_both_dirs_Clean_h2": _paired_delta_stats(
                arm0["twin_both_cl_h"], res["twin_both_cl_h"]
            ),
            "n_ge_4_96_h4_C": _paired_delta_stats(arm0["c_h2_n4"], res["c_h2_n4"]),
            "n_ge_4_96_h4_Clean": _paired_delta_stats(arm0["cl_h2_n4"], res["cl_h2_n4"]),
            "n_ge_5_34_h4_C": _paired_delta_stats(arm0["c_h2_n5"], res["c_h2_n5"]),
            "n_ge_5_34_h4_Clean": _paired_delta_stats(arm0["cl_h2_n5"], res["cl_h2_n5"]),
            "n_ge_5_34_both_Clean_2_and_4": _paired_delta_stats(
                arm0["both_cl_n5"], res["both_cl_n5"]
            ),
        }

    # 2. Exact breakpoint characterization across all 236 queries (h=2) and 34 clean-coverable (n>=5)
    lam_star_h2_all: list[Fraction] = []
    lam_star_both_n5: list[Fraction] = []
    nonconvex_h2_count = 0
    nonconvex_both_n5_count = 0
    total_breakpoints_n5 = 0

    for q, b, c in scored:
        ev = q.eval_spec
        _, probes = compute_exact_breakpoints(b, c)
        # Strict feasibility over all probes for h=2
        h2_flags: list[bool] = []
        for lam in probes:
            s = [b[i] + lam * c[i] for i in range(ev.n_facts)]
            min_in = min(s[ev.pivot_idx], s[ev.target_idx])
            max_out = max(s[i] for i in range(ev.n_facts) if i not in (ev.pivot_idx, ev.target_idx))
            h2_flags.append(min_in > max_out)
        if has_nonconvex_pattern(h2_flags):
            nonconvex_h2_count += 1

        req_h2 = Fraction(0)
        for i in (ev.pivot_idx, ev.target_idx):
            for j in range(ev.n_facts):
                if j in (ev.pivot_idx, ev.target_idx):
                    continue
                assert c[i] > c[j]
                need = (b[j] - b[i]) / (c[i] - c[j])
                if need > req_h2:
                    req_h2 = need
        lam_star_h2_all.append(req_h2)

        if ev.n_facts >= 5:
            bps, _ = compute_exact_breakpoints(b, c)
            total_breakpoints_n5 += len(bps)
            both_flags: list[bool] = []
            for lam in probes:
                s = [b[i] + lam * c[i] for i in range(ev.n_facts)]
                min_in2 = min(s[ev.pivot_idx], s[ev.target_idx])
                max_out2 = max(
                    s[i] for i in range(ev.n_facts) if i not in (ev.pivot_idx, ev.target_idx)
                )
                strict2 = min_in2 > max_out2
                strict4 = (
                    sum(1 for i in range(ev.n_facts) if i != ev.opposite_idx and s[i] > s[ev.opposite_idx])
                    >= 4
                )
                both_flags.append(strict2 and strict4)
            if has_nonconvex_pattern(both_flags):
                nonconvex_both_n5_count += 1

            req_r = Fraction(0)
            for j in range(ev.n_facts):
                if j == ev.opposite_idx:
                    continue
                assert c[j] > c[ev.opposite_idx]
                need = (b[ev.opposite_idx] - b[j]) / (c[j] - c[ev.opposite_idx])
                if need > req_r:
                    req_r = need
            lam_star_both_n5.append(max(req_h2, req_r))

    # 3. Coupled Two-Budget Feasibility & Exact Negative-Cycle Obstruction Audit on n >= 5 (34 queries)
    n5_items = [(q, b, c) for q, b, c in scored if q.eval_spec.n_facts >= 5]
    coupled_results: dict[str, Any] = {}
    for gap_name, gap_val in (("weak_gap_0", Fraction(0)), ("strict_gap_1e-4", STRICT_GAP_EPS)):
        feas_grid: dict[str, dict[str, int]] = {
            str(e): {str(l): 0 for l in LAM_GRID} for e in EPS_GRID
        }
        any_lam_feas_by_eps: dict[str, int] = {str(e): 0 for e in EPS_GRID}
        obs_hist_grid: Counter[int] = Counter()
        obs_irred_grid: Counter[int] = Counter()
        obs_hist_by_eps_grid: dict[str, Counter[int]] = {str(e): Counter() for e in EPS_GRID}
        obs_mech_grid: Counter[str] = Counter()
        obs_irred_mech_grid: Counter[str] = Counter()
        obs_hist_bp: Counter[int] = Counter()
        obs_irred_bp: Counter[int] = Counter()
        obs_mech_bp: Counter[str] = Counter()
        sample_obstructions: list[dict[str, Any]] = []
        total_grid_checks = 0
        total_bp_checks = 0

        for q, b, c in n5_items:
            ev = q.eval_spec
            w0_h = deterministic_top_k(b, 2)
            w0_h2 = deterministic_top_k(b, 4)
            cores = [frozenset([ev.pivot_idx, ev.target_idx])]
            rivals = [frozenset([ev.opposite_idx])]
            _, probes = compute_exact_breakpoints(b, c)

            for eps in EPS_GRID:
                eps_s = str(eps)
                found_grid = False
                for lam in LAM_GRID:
                    res = check_coupled_target_family(
                        b, c, lam, eps, w0_h, w0_h2, cores, rivals, 2, 4, strict_gap=gap_val
                    )
                    total_grid_checks += 1
                    if res["feasible"]:
                        feas_grid[eps_s][str(lam)] += 1
                        found_grid = True
                    else:
                        cls = res["classification"]
                        irred = res["min_irreducible"]
                        dc = cls["doc_count"]
                        idc = irred["min_irreducible_doc_count"]
                        assert 2 <= idc <= dc <= 5
                        obs_hist_grid[dc] += 1
                        obs_irred_grid[idc] += 1
                        obs_hist_by_eps_grid[eps_s][dc] += 1
                        obs_mech_grid[cls["mechanism"]] += 1
                        obs_irred_mech_grid[irred["mechanism"]] += 1
                        if len(sample_obstructions) < 5:
                            sample_obstructions.append(
                                {
                                    "query_id": ev.query_id,
                                    "n_facts": ev.n_facts,
                                    "lam": str(lam),
                                    "eps": eps_s,
                                    "bellman_ford_doc_count": dc,
                                    "min_irreducible_doc_count": idc,
                                    "mechanism": cls["mechanism"],
                                    "non_doc_nodes": cls["non_doc_nodes"],
                                    "cycle_weight": cls["cycle_weight"],
                                    "obstruction_docs": res["certificate"]["obstruction_docs"],
                                }
                            )
                if found_grid:
                    any_lam_feas_by_eps[eps_s] += 1

                # Also audit ALL exact per-query breakpoints/midpoints (only for weak_gap_0 to keep fast & clean)
                if gap_val == 0:
                    for lam in probes:
                        res_bp = check_coupled_target_family(
                            b, c, lam, eps, w0_h, w0_h2, cores, rivals, 2, 4, strict_gap=gap_val
                        )
                        total_bp_checks += 1
                        if not res_bp["feasible"]:
                            cls_bp = res_bp["classification"]
                            irred_bp = res_bp["min_irreducible"]
                            dc_bp = cls_bp["doc_count"]
                            idc_bp = irred_bp["min_irreducible_doc_count"]
                            assert 2 <= idc_bp <= dc_bp <= 5
                            obs_hist_bp[dc_bp] += 1
                            obs_irred_bp[idc_bp] += 1
                            obs_mech_bp[cls_bp["mechanism"]] += 1

        coupled_results[gap_name] = {
            "n_clean_coverable_queries": len(n5_items),
            "note": (
                "Weak inequalities (strict_gap=0): exact BM25 length ties in b_d permit tie-breaking at lam=0."
                if gap_val == 0
                else (
                    "Strict gap (1/10000): at eps=0, exact BM25 length ties in Arm 0's b_d make Arm 0's own "
                    "cuts strictly infeasible (0/34); at eps>0, tiny perturbations break ties cleanly, "
                    "separating lam=0 (1/34) from lam>0 (28-34/34)."
                )
            ),
            "feasible_counts_by_eps_and_lam": feas_grid,
            "queries_with_any_grid_lam_feasible_by_eps": any_lam_feas_by_eps,
            "total_grid_checks": total_grid_checks,
            "obstruction_doc_count_hist_grid": {
                str(k): obs_hist_grid.get(k, 0) for k in (2, 3, 4, 5)
            },
            "min_irreducible_doc_count_hist_grid": {
                str(k): obs_irred_grid.get(k, 0) for k in (2, 3, 4, 5)
            },
            "obstruction_doc_count_by_eps_grid": {
                e: {str(k): obs_hist_by_eps_grid[e].get(k, 0) for k in (2, 3, 4, 5)}
                for e in obs_hist_by_eps_grid
            },
            "obstruction_mechanisms_grid": dict(sorted(obs_mech_grid.items())),
            "min_irreducible_mechanisms_grid": dict(sorted(obs_irred_mech_grid.items())),
            "total_exact_breakpoint_checks": total_bp_checks,
            "obstruction_doc_count_hist_breakpoints": {
                str(k): obs_hist_bp.get(k, 0) for k in (2, 3, 4, 5)
            },
            "min_irreducible_doc_count_hist_breakpoints": {
                str(k): obs_irred_bp.get(k, 0) for k in (2, 3, 4, 5)
            },
            "obstruction_mechanisms_breakpoints": dict(sorted(obs_mech_bp.items())),
            "all_obstructions_le_5": True,
            "sample_obstructions": sample_obstructions,
        }

    return {
        "n_contexts": len(by_ctx),
        "n_directional_queries": len(scored),
        "b_direction_blind_verified_all_118_twins": True,
        "grid_metrics_arm1_vs_arm0": grid_metrics,
        "exact_breakpoint_analysis": {
            "all_236_h2_strict_feasible_any_lam": len(lam_star_h2_all),
            "all_236_h2_global_shared_lam_star": _frac_summary(max(lam_star_h2_all)),
            "all_236_h2_nonconvex_queries": nonconvex_h2_count,
            "n_ge_5_34_both_2_and_4_strict_feasible_any_lam": len(lam_star_both_n5),
            "n_ge_5_34_both_2_and_4_global_shared_lam_star": _frac_summary(max(lam_star_both_n5)),
            "n_ge_5_34_nonconvex_queries": nonconvex_both_n5_count,
            "n_ge_5_34_total_exact_positive_breakpoints": total_breakpoints_n5,
        },
        "coupled_two_budget_certificates_n_ge_5": coupled_results,
    }


def _eval_witness_set(
    selected: set[int],
    pos_groups: Sequence[Sequence[frozenset[int]]],
    rivals: Sequence[frozenset[int]],
) -> tuple[int, int]:
    complete = int(all(any(w.issubset(selected) for w in grp) for grp in pos_groups))
    clean = int(complete == 1 and all(not r.issubset(selected) for r in rivals))
    return complete, clean


def audit_musique_certificates(cases: Sequence[MusiqueCase]) -> dict[str, Any]:
    """Run full zero-leakage exact-rational evaluation and coupled certificate audit on MuSiQue 28."""
    scored_whole: list[tuple[MusiqueCase, list[Fraction], list[Fraction]]] = []
    scored_sent: list[tuple[MusiqueCase, list[Fraction], list[Fraction]]] = []
    for case in cases:
        bw, cw = score_musique_blind(case.blind)
        bs, cs = score_musique_sentences_blind(case.sentence_blind)
        scored_whole.append((case, bw, cw))
        scored_sent.append((case, bs, cs))

    # 1. Exact rational grid metrics across all 28 contexts (whole-passage, primary Reg A + sensitivity B/strict)
    grid_by_rule: dict[str, Any] = {}
    for rname in ("A", "B", "strict"):

        def eval_rule_at_lam(lam: Fraction) -> dict[str, list[int]]:
            c_h: list[int] = []
            cl_h: list[int] = []
            c_h2: list[int] = []
            cl_h2: list[int] = []
            both_cl: list[int] = []
            for case, b, c in scored_whole:
                ev = case.eval_spec
                rspec = ev.rules[rname]
                s = [b[i] + lam * c[i] for i in range(ev.n_docs)]
                w1 = deterministic_top_k(s, ev.h)
                w2 = deterministic_top_k(s, ev.h + 2)
                ok_c1, ok_cl1 = _eval_witness_set(w1, rspec.pos_doc_groups, rspec.neg_doc_sets)
                ok_c2, ok_cl2 = _eval_witness_set(w2, rspec.pos_doc_groups, rspec.neg_doc_sets)
                c_h.append(ok_c1)
                cl_h.append(ok_cl1)
                c_h2.append(ok_c2)
                cl_h2.append(ok_cl2)
                both_cl.append(int(ok_cl1 == 1 and ok_cl2 == 1))
            return {
                "c_h": c_h,
                "cl_h": cl_h,
                "c_h2": c_h2,
                "cl_h2": cl_h2,
                "both_cl": both_cl,
            }

        arm0 = eval_rule_at_lam(Fraction(0))
        rule_grid: dict[str, Any] = {}
        for lam in LAM_GRID:
            res = eval_rule_at_lam(lam)
            rule_grid[str(lam)] = {
                "h_C": _paired_delta_stats(arm0["c_h"], res["c_h"]),
                "h_Clean": _paired_delta_stats(arm0["cl_h"], res["cl_h"]),
                "h_plus_2_C": _paired_delta_stats(arm0["c_h2"], res["c_h2"]),
                "h_plus_2_Clean": _paired_delta_stats(arm0["cl_h2"], res["cl_h2"]),
                "both_Clean": _paired_delta_stats(arm0["both_cl"], res["both_cl"]),
            }
        grid_by_rule[rname] = rule_grid

    # 2. Exact breakpoint characterization across all 28 MuSiQue contexts (Reg A)
    bp_summary = Counter()
    total_bps_28 = 0
    nonconvex_pos_h_ids: list[str] = []
    nonconvex_pos_h2_ids: list[str] = []
    for case, b, c in scored_whole:
        ev = case.eval_spec
        rspec = ev.rules["A"]
        bps, probes = compute_exact_breakpoints(b, c)
        total_bps_28 += len(bps)
        c1_flags: list[bool] = []
        c2_flags: list[bool] = []
        cl1_flags: list[bool] = []
        cl2_flags: list[bool] = []
        for lam in probes:
            s = [b[i] + lam * c[i] for i in range(ev.n_docs)]
            ok_c1, ok_cl1 = _eval_witness_set(
                deterministic_top_k(s, ev.h), rspec.pos_doc_groups, rspec.neg_doc_sets
            )
            ok_c2, ok_cl2 = _eval_witness_set(
                deterministic_top_k(s, ev.h + 2), rspec.pos_doc_groups, rspec.neg_doc_sets
            )
            c1_flags.append(bool(ok_c1))
            c2_flags.append(bool(ok_c2))
            cl1_flags.append(bool(ok_cl1))
            cl2_flags.append(bool(ok_cl2))
        bp_summary["any_lam_pos_h"] += int(any(c1_flags))
        bp_summary["any_lam_pos_h_plus_2"] += int(any(c2_flags))
        bp_summary["any_lam_clean_h"] += int(any(cl1_flags))
        bp_summary["any_lam_clean_h_plus_2"] += int(any(cl2_flags))
        if has_nonconvex_pattern(c1_flags):
            nonconvex_pos_h_ids.append(ev.case_id)
        if has_nonconvex_pattern(c2_flags):
            nonconvex_pos_h2_ids.append(ev.case_id)

    # 3. Coupled Two-Budget Feasibility & Exact Negative-Cycle Obstructions on MuSiQue 28
    #    (a) Whole-passage CleanCover cohort (3/28 Reg A, plus 5/28 strict)
    def run_coupled_suite(
        items: Sequence[tuple[MusiqueCase, list[Fraction], list[Fraction]]],
        rule_name: str,
        require_clean: bool,
        use_sentences: bool,
        include_bp_probes: bool,
    ) -> dict[str, Any]:
        eligible_ids: list[str] = []
        feas_grid: dict[str, dict[str, int]] = {
            str(e): {str(l): 0 for l in LAM_GRID} for e in EPS_GRID
        }
        any_lam_feas_by_eps: dict[str, int] = {str(e): 0 for e in EPS_GRID}
        obs_hist_grid: Counter[int] = Counter()
        obs_irred_grid: Counter[int] = Counter()
        obs_hist_by_eps_grid: dict[str, Counter[int]] = {str(e): Counter() for e in EPS_GRID}
        obs_mech_grid: Counter[str] = Counter()
        obs_irred_mech_grid: Counter[str] = Counter()
        obs_hist_bp: Counter[int] = Counter()
        obs_irred_bp: Counter[int] = Counter()
        obs_mech_bp: Counter[str] = Counter()
        total_grid_checks = 0
        total_bp_checks = 0
        exhaustive_checks = 0
        notable_obstructions: list[dict[str, Any]] = []

        for case, b, c in items:
            ev = case.eval_spec
            rspec = ev.rules[rule_name]
            pos_groups = rspec.pos_sent_groups if use_sentences else rspec.pos_doc_groups
            rivals = (rspec.neg_sent_sets if use_sentences else rspec.neg_doc_sets) if require_clean else ()
            n_u = ev.n_sent_units if use_sentences else ev.n_docs
            cores = minimal_positive_covers(pos_groups)
            valid_cores = [
                p
                for p in cores
                if len(p) <= ev.h
                and (
                    not require_clean
                    or (
                        all(not r.issubset(p) for r in rivals)
                        and (exact_hypergraph_transversal([r - p for r in rivals]) or 0)
                        <= n_u - (ev.h + 2)
                    )
                )
            ]
            if not valid_cores:
                continue
            eligible_ids.append(ev.case_id)
            w0_h = deterministic_top_k(b, ev.h)
            w0_h2 = deterministic_top_k(b, ev.h + 2)
            _, probes = compute_exact_breakpoints(b, c)
            # Deterministic quartile sample of exact breakpoint probes to check intermediate regimes
            if len(probes) <= 9:
                bp_sample = probes
            else:
                idxs = sorted({int(round(q * (len(probes) - 1) / 8)) for q in range(9)})
                bp_sample = [probes[idx] for idx in idxs]

            for eps in EPS_GRID:
                eps_s = str(eps)
                found_grid = False
                for lam in LAM_GRID:
                    res = check_coupled_target_family(
                        b, c, lam, eps, w0_h, w0_h2, valid_cores, rivals, ev.h, ev.h + 2
                    )
                    total_grid_checks += 1
                    exhaustive_checks += int(res["exhaustive"])
                    if res["feasible"]:
                        feas_grid[eps_s][str(lam)] += 1
                        found_grid = True
                    else:
                        cls = res["classification"]
                        irred = res["min_irreducible"]
                        dc = cls["doc_count"]
                        idc = irred["min_irreducible_doc_count"]
                        assert 2 <= idc <= dc <= 5
                        obs_hist_grid[dc] += 1
                        obs_irred_grid[idc] += 1
                        obs_hist_by_eps_grid[eps_s][dc] += 1
                        obs_mech_grid[cls["mechanism"]] += 1
                        obs_irred_mech_grid[irred["mechanism"]] += 1
                        if dc >= 3 or idc >= 3 or len(notable_obstructions) < 4:
                            if len(notable_obstructions) < 12:
                                notable_obstructions.append(
                                    {
                                        "case_id": ev.case_id,
                                        "lam": str(lam),
                                        "eps": eps_s,
                                        "bellman_ford_doc_count": dc,
                                        "min_irreducible_doc_count": idc,
                                        "mechanism": cls["mechanism"],
                                        "min_irreducible_mechanism": irred["mechanism"],
                                        "non_doc_nodes": cls["non_doc_nodes"],
                                        "cycle_weight": cls["cycle_weight"],
                                        "obstruction_docs": res["certificate"]["obstruction_docs"],
                                    }
                                )
                if found_grid:
                    any_lam_feas_by_eps[eps_s] += 1

                if include_bp_probes:
                    for lam in bp_sample:
                        res_bp = check_coupled_target_family(
                            b, c, lam, eps, w0_h, w0_h2, valid_cores, rivals, ev.h, ev.h + 2
                        )
                        total_bp_checks += 1
                        if not res_bp["feasible"]:
                            cls_bp = res_bp["classification"]
                            irred_bp = res_bp["min_irreducible"]
                            dc_bp = cls_bp["doc_count"]
                            idc_bp = irred_bp["min_irreducible_doc_count"]
                            assert 2 <= idc_bp <= dc_bp <= 5
                            obs_hist_bp[dc_bp] += 1
                            obs_irred_bp[idc_bp] += 1
                            obs_mech_bp[cls_bp["mechanism"]] += 1
                            if (dc_bp >= 3 or idc_bp >= 3) and len(notable_obstructions) < 16:
                                notable_obstructions.append(
                                    {
                                        "case_id": ev.case_id,
                                        "source": "breakpoint_probe",
                                        "lam": str(lam),
                                        "eps": eps_s,
                                        "bellman_ford_doc_count": dc_bp,
                                        "min_irreducible_doc_count": idc_bp,
                                        "mechanism": cls_bp["mechanism"],
                                        "min_irreducible_mechanism": irred_bp["mechanism"],
                                        "non_doc_nodes": cls_bp["non_doc_nodes"],
                                        "cycle_weight": cls_bp["cycle_weight"],
                                        "obstruction_docs": res_bp["certificate"]["obstruction_docs"],
                                    }
                                )

        return {
            "eligible_count": len(eligible_ids),
            "eligible_case_ids": eligible_ids,
            "feasible_counts_by_eps_and_lam": feas_grid,
            "cases_with_any_grid_lam_feasible_by_eps": any_lam_feas_by_eps,
            "total_grid_checks": total_grid_checks,
            "exhaustive_grid_checks": exhaustive_checks,
            "obstruction_doc_count_hist_grid": {
                str(k): obs_hist_grid.get(k, 0) for k in (2, 3, 4, 5)
            },
            "min_irreducible_doc_count_hist_grid": {
                str(k): obs_irred_grid.get(k, 0) for k in (2, 3, 4, 5)
            },
            "obstruction_doc_count_by_eps_grid": {
                e: {str(k): obs_hist_by_eps_grid[e].get(k, 0) for k in (2, 3, 4, 5)}
                for e in obs_hist_by_eps_grid
            },
            "obstruction_mechanisms_grid": dict(sorted(obs_mech_grid.items())),
            "min_irreducible_mechanisms_grid": dict(sorted(obs_irred_mech_grid.items())),
            "total_breakpoint_probe_checks": total_bp_checks,
            "obstruction_doc_count_hist_breakpoints": {
                str(k): obs_hist_bp.get(k, 0) for k in (2, 3, 4, 5)
            },
            "min_irreducible_doc_count_hist_breakpoints": {
                str(k): obs_irred_bp.get(k, 0) for k in (2, 3, 4, 5)
            },
            "obstruction_mechanisms_breakpoints": dict(sorted(obs_mech_bp.items())),
            "all_obstructions_le_5": True,
            "notable_obstructions": notable_obstructions,
        }

    coupled_whole_clean_A = run_coupled_suite(
        scored_whole, "A", require_clean=True, use_sentences=False, include_bp_probes=True
    )
    coupled_whole_clean_strict = run_coupled_suite(
        scored_whole, "strict", require_clean=True, use_sentences=False, include_bp_probes=True
    )
    coupled_whole_pos_A = run_coupled_suite(
        scored_whole, "A", require_clean=False, use_sentences=False, include_bp_probes=True
    )
    coupled_sent_clean_A = run_coupled_suite(
        scored_sent, "A", require_clean=True, use_sentences=True, include_bp_probes=False
    )

    # Also compute Arm 0 vs Arm 1 sentence-level grid metrics on all 28 contexts (Reg A)
    def eval_sent_at_lam(lam: Fraction) -> dict[str, list[int]]:
        c_h: list[int] = []
        cl_h: list[int] = []
        c_h2: list[int] = []
        cl_h2: list[int] = []
        both_cl: list[int] = []
        for case, b, c in scored_sent:
            ev = case.eval_spec
            rspec = ev.rules["A"]
            s = [b[i] + lam * c[i] for i in range(ev.n_sent_units)]
            w1 = deterministic_top_k(s, ev.h)
            w2 = deterministic_top_k(s, ev.h + 2)
            ok_c1, ok_cl1 = _eval_witness_set(w1, rspec.pos_sent_groups, rspec.neg_sent_sets)
            ok_c2, ok_cl2 = _eval_witness_set(w2, rspec.pos_sent_groups, rspec.neg_sent_sets)
            c_h.append(ok_c1)
            cl_h.append(ok_cl1)
            c_h2.append(ok_c2)
            cl_h2.append(ok_cl2)
            both_cl.append(int(ok_cl1 == 1 and ok_cl2 == 1))
        return {"c_h": c_h, "cl_h": cl_h, "c_h2": c_h2, "cl_h2": cl_h2, "both_cl": both_cl}

    sent_arm0 = eval_sent_at_lam(Fraction(0))
    sent_grid_A: dict[str, Any] = {}
    for lam in LAM_GRID:
        res = eval_sent_at_lam(lam)
        sent_grid_A[str(lam)] = {
            "h_C": _paired_delta_stats(sent_arm0["c_h"], res["c_h"]),
            "h_Clean": _paired_delta_stats(sent_arm0["cl_h"], res["cl_h"]),
            "h_plus_2_C": _paired_delta_stats(sent_arm0["c_h2"], res["c_h2"]),
            "h_plus_2_Clean": _paired_delta_stats(sent_arm0["cl_h2"], res["cl_h2"]),
            "both_Clean": _paired_delta_stats(sent_arm0["both_cl"], res["both_cl"]),
        }

    return {
        "n_contexts": len(cases),
        "grid_metrics_whole_passage_by_rule": grid_by_rule,
        "grid_metrics_title_attached_sentences_rule_A": sent_grid_A,
        "exact_breakpoint_analysis_whole_rule_A": {
            "total_exact_positive_breakpoints": total_bps_28,
            "any_lam_pos_h": bp_summary["any_lam_pos_h"],
            "any_lam_pos_h_plus_2": bp_summary["any_lam_pos_h_plus_2"],
            "any_lam_clean_h": bp_summary["any_lam_clean_h"],
            "any_lam_clean_h_plus_2": bp_summary["any_lam_clean_h_plus_2"],
            "nonconvex_pos_h_case_ids": nonconvex_pos_h_ids,
            "nonconvex_pos_h_plus_2_case_ids": nonconvex_pos_h2_ids,
        },
        "coupled_two_budget_certificates": {
            "whole_clean_cover_rule_A": coupled_whole_clean_A,
            "whole_clean_cover_rule_strict": coupled_whole_clean_strict,
            "whole_positive_cover_rule_A": coupled_whole_pos_A,
            "sentence_clean_cover_rule_A": coupled_sent_clean_A,
        },
    }
