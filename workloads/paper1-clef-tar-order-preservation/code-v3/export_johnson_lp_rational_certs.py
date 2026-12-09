#!/usr/bin/env python3
"""Exact Rational Primal-Dual Certificate Generator for the Johnson J(3k, k) LP.

Verifies rho_{1/2}(k) over all 64 grid points (k=2..30 step 1, 35..200 step 5, plus 300)
using exact Python Fraction arithmetic:
  1. Generates spherical functions phi_j(t) via the exact rational 3-term recurrence.
  2. Solves the LP in float64 via HiGHS dual simplex to identify the active optimal basis.
  3. Re-solves the small active basis (typically 6-7 nonzeros) in exact Fraction Gaussian
     elimination and verifies EVERY primal inequality, EVERY dual inequality, non-negativity,
     and exact rational strong duality (primal_obj == dual_obj with zero tolerance).
  4. Handles degenerate zero-width cases k in {2, 3, 4} via Corollary 2.4's exact closed form.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import time
from fractions import Fraction
from pathlib import Path

import numpy as np
from scipy.optimize import linprog


def johnson_spherical_rational(k: int) -> list[list[Fraction]]:
    """Exact rational table phi[j][t] for j=0..k, t=0..k on Johnson scheme J(3k, k)."""
    phi: list[list[Fraction]] = []
    for j in range(k + 1):
        theta_j = 2 * k * k - j * (3 * k + 1 - j)
        psi = [Fraction(0)] * (k + 1)
        psi[0] = Fraction(1)
        for i in range(k):
            beta_i = (k - i) * (2 * k - i)
            kappa_i = i * i
            alpha_i = 2 * k * k - beta_i - kappa_i
            prev = psi[i - 1] if i > 0 else Fraction(0)
            psi[i + 1] = Fraction(theta_j - alpha_i, beta_i) * psi[i] - Fraction(kappa_i, beta_i) * prev
        # psi[i] = phi_j(k - i) => phi_j(t) = psi[k - t]
        phi.append([psi[k - t] for t in range(k + 1)])
    return phi


def solve_linear_exact(A: list[list[Fraction]], b: list[Fraction]) -> list[Fraction] | None:
    """Exact Fraction Gaussian elimination with partial pivoting for square system Ax = b."""
    n = len(b)
    M = [row[:] + [b[i]] for i, row in enumerate(A)]
    for col in range(n):
        piv = None
        for r in range(col, n):
            if M[r][col] != 0:
                piv = r
                break
        if piv is None:
            return None
        M[col], M[piv] = M[piv], M[col]
        pv = M[col][col]
        M[col] = [v / pv for v in M[col]]
        for r in range(n):
            if r != col and M[r][col] != 0:
                factor = M[r][col]
                M[r] = [M[r][c] - factor * M[col][c] for c in range(n + 1)]
    return [M[i][n] for i in range(n)]


def certify_k(k: int) -> dict:
    """Solve & certify rho_{1/2}(k) at g = 3/(4k) with exact rational primal+dual certificates."""
    phi = johnson_spherical_rational(k)
    g = Fraction(3, 4 * k)

    # Degenerate zero-tolerance check: Gamma_{M^(k)}(0) = N / (||D^(k)||_tr - d0) >= 3/(4k)
    # For k in {2,3,4}: 5/8 >= 3/8, 21/59 >= 1/4, 99/448 >= 3/16 => rho_{1/2}(k) = 0 exactly!
    N = math.comb(3 * k, k)
    d0 = math.comb(2 * k, k)
    tr_minus_d0 = sum(
        (math.comb(3 * k, j) - math.comb(3 * k, j - 1)) * math.comb(2 * k - j, k - j)
        for j in range(1, k + 1)
    )
    gamma0 = Fraction(N, tr_minus_d0)
    if gamma0 >= g:
        # Exact zero-width primal: x_t = alpha (t>=1), x_0 = alpha - g, scaled inside gamma_2 <= 1
        # Dual: y = 0 gives dual objective 0 == primal objective 0.
        return {
            "k": k,
            "degenerate_zero_width": True,
            "gamma0_exact": f"{gamma0.numerator}/{gamma0.denominator}",
            "rho_half_exact": "0",
            "rho_half_float": 0.0,
            "rho_half_over_k": 0.0,
            "theorem23_lb": max(0.0, k / 18.0 - 1.0),
            "exact_rational_verified": True,
            "basis_size": 0,
        }

    # Standard LP formulation (same as run_paper1_v3.py):
    # Variables x = [u_1..u_k, v_1..v_k, a_pos, a_neg, w] >= 0, n_vars = 2k + 3
    # where z_j = u_j - v_j (j=1..k), a = a_pos - a_neg, and x_t = sum_{j=1}^k z_j phi_j(t).
    # Minimize w subject to A_ub @ x <= b_ub (m = 2k + 2 rows):
    #   Row 0:      sum_{j=1}^k (u_j + v_j) <= 1
    #   Row 1:      x_0 - a <= -g
    #   Rows 2..k+1 (t=1..k):     -x_t + a <= 0
    #   Rows k+2..2k+1 (t=1..k):   x_t - a - w <= 0
    n_vars = 2 * k + 3
    n_rows = 2 * k + 2
    c_rat = [Fraction(0)] * (n_vars - 1) + [Fraction(1)]

    A_rat: list[list[Fraction]] = [[Fraction(0)] * n_vars for _ in range(n_rows)]
    b_rat: list[Fraction] = [Fraction(0)] * n_rows

    # Row 0: sum(u_j + v_j) <= 1
    for j in range(k):
        A_rat[0][j] = Fraction(1)
        A_rat[0][k + j] = Fraction(1)
    b_rat[0] = Fraction(1)

    # Row 1: x_0 - a <= -g
    for j in range(1, k + 1):
        A_rat[1][j - 1] = phi[j][0]
        A_rat[1][k + j - 1] = -phi[j][0]
    A_rat[1][2 * k] = Fraction(-1)
    A_rat[1][2 * k + 1] = Fraction(1)
    b_rat[1] = -g

    # Rows 2..k+1: -x_t + a <= 0 (t=1..k)
    for t in range(1, k + 1):
        row = 1 + t
        for j in range(1, k + 1):
            A_rat[row][j - 1] = -phi[j][t]
            A_rat[row][k + j - 1] = phi[j][t]
        A_rat[row][2 * k] = Fraction(1)
        A_rat[row][2 * k + 1] = Fraction(-1)
        b_rat[row] = Fraction(0)

    # Rows k+2..2k+1: x_t - a - w <= 0 (t=1..k)
    for t in range(1, k + 1):
        row = k + 1 + t
        for j in range(1, k + 1):
            A_rat[row][j - 1] = phi[j][t]
            A_rat[row][k + j - 1] = -phi[j][t]
        A_rat[row][2 * k] = Fraction(-1)
        A_rat[row][2 * k + 1] = Fraction(1)
        A_rat[row][2 * k + 2] = Fraction(-1)
        b_rat[row] = Fraction(0)

    # Float64 HiGHS dual-simplex solve to identify the active optimal basis
    A_flt = np.array([[float(v) for v in row] for row in A_rat], dtype=np.float64)
    b_flt = np.array([float(v) for v in b_rat], dtype=np.float64)
    c_flt = np.array([float(v) for v in c_rat], dtype=np.float64)
    res = linprog(
        c_flt, A_ub=A_flt, b_ub=b_flt, bounds=(0, None),
        method="highs-ds",
        options={"primal_feasibility_tolerance": 1e-10, "dual_feasibility_tolerance": 1e-10},
    )
    if not res.success:
        raise RuntimeError(f"HiGHS failed at k={k}: {res.message}")

    x_flt = res.x
    # Dual variables y >= 0 for A_ub x <= b_ub satisfy A_ub^T y + c >= 0, max (-b^T y).
    # SciPy HiGHS returns ineqlin.marginals <= 0, so y = -marginals >= 0.
    y_flt = -res.ineqlin.marginals

    # Identify active primal variables and active inequality rows via strict complementarity
    tol = 1e-7
    act_vars = [i for i in range(n_vars) if x_flt[i] > tol]
    act_rows = [r for r in range(n_rows) if y_flt[r] > tol]

    # If degeneracy causes |act_vars| != |act_rows|, pad from tightest slacks/reduced costs
    if len(act_vars) != len(act_rows):
        slacks = b_flt - A_flt @ x_flt
        red_costs = c_flt + A_flt.T @ y_flt
        if len(act_rows) < len(act_vars):
            cands = sorted([r for r in range(n_rows) if r not in act_rows], key=lambda r: abs(slacks[r]))
            act_rows.extend(cands[: len(act_vars) - len(act_rows)])
        else:
            cands = sorted([i for i in range(n_vars) if i not in act_vars], key=lambda i: abs(red_costs[i]))
            act_vars.extend(cands[: len(act_rows) - len(act_vars)])

    act_vars.sort()
    act_rows.sort()
    m_sub = len(act_vars)
    assert m_sub == len(act_rows), f"Basis mismatch at k={k}: {len(act_vars)} vs {len(act_rows)}"

    # Exact rational solve on active square submatrix:
    # Primal: A[act_rows, act_vars] * x_act = b[act_rows]
    # Dual:   A[act_rows, act_vars]^T * y_act = -c[act_vars]
    sub_A = [[A_rat[r][v] for v in act_vars] for r in act_rows]
    sub_b = [b_rat[r] for r in act_rows]
    sub_AT = [[A_rat[r][v] for r in act_rows] for v in act_vars]
    sub_neg_c = [-c_rat[v] for v in act_vars]

    x_act = solve_linear_exact(sub_A, sub_b)
    y_act = solve_linear_exact(sub_AT, sub_neg_c)
    if x_act is None or y_act is None:
        raise RuntimeError(f"Singular exact basis at k={k} (size {m_sub})")

    # Reconstruct full exact rational primal x and dual y
    x_rat = [Fraction(0)] * n_vars
    for idx, v in enumerate(act_vars):
        x_rat[v] = x_act[idx]
    y_rat = [Fraction(0)] * n_rows
    for idx, r in enumerate(act_rows):
        y_rat[r] = y_act[idx]

    # STRICT EXACT RATIONAL VERIFICATION (zero tolerance!)
    # 1. Primal non-negativity
    for i, val in enumerate(x_rat):
        if val < 0:
            raise AssertionError(f"k={k}: primal x[{i}] = {val} < 0")
    # 2. All 2k+2 primal inequalities: A_rat @ x_rat <= b_rat
    for r in range(n_rows):
        lhs = sum(A_rat[r][v] * x_rat[v] for v in act_vars)
        if lhs > b_rat[r]:
            raise AssertionError(f"k={k}: primal row {r} violated: {lhs} > {b_rat[r]}")
    # 3. Dual non-negativity
    for r, val in enumerate(y_rat):
        if val < 0:
            raise AssertionError(f"k={k}: dual y[{r}] = {val} < 0")
    # 4. All 2k+3 dual inequalities: (A_rat^T y_rat)[v] + c_rat[v] >= 0
    for v in range(n_vars):
        lhs = c_rat[v] + sum(A_rat[r][v] * y_rat[r] for r in act_rows)
        if lhs < 0:
            raise AssertionError(f"k={k}: dual col {v} violated: {lhs} < 0")
    # 5. Exact strong duality: c^T x == -b^T y
    primal_obj = x_rat[-1]
    dual_obj = -sum(b_rat[r] * y_rat[r] for r in act_rows)
    if primal_obj != dual_obj:
        raise AssertionError(f"k={k}: duality gap {primal_obj} != {dual_obj}")

    rho_rat = primal_obj / g

    def fmt_frac(fr: Fraction) -> str:
        return f"{fr.numerator}/{fr.denominator}" if fr.denominator != 1 else str(fr.numerator)

    return {
        "k": k,
        "degenerate_zero_width": False,
        "rho_half_exact": fmt_frac(rho_rat),
        "rho_half_float": round(float(rho_rat), 8),
        "rho_half_over_k": round(float(rho_rat) / k, 8),
        "theorem23_lb": round(max(0.0, k / 18.0 - 1.0), 8),
        "exact_rational_verified": True,
        "basis_size": m_sub,
        "primal_active_vars": {str(v): fmt_frac(x_rat[v]) for v in act_vars},
        "dual_active_rows": {str(r): fmt_frac(y_rat[r]) for r in act_rows},
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Export exact rational Johnson LP certificates.")
    parser.add_argument("--out-json", type=Path, required=True)
    args = parser.parse_args()

    t0 = time.perf_counter()
    k_grid = list(range(2, 31)) + list(range(35, 201, 5)) + [300]
    certs = []
    for k in k_grid:
        c = certify_k(k)
        certs.append(c)

    out = {
        "schema_version": "JohnsonLPRationalCertificates@v1",
        "grid_count": len(certs),
        "k_grid": k_grid,
        "all_exact_rational_verified": all(c["exact_rational_verified"] for c in certs),
        "max_basis_size": max(c["basis_size"] for c in certs),
        "runtime_seconds": round(time.perf_counter() - t0, 3),
        "certificates": certs,
    }
    args.out_json.parent.mkdir(parents=True, exist_ok=True)
    args.out_json.write_text(json.dumps(out, indent=2), encoding="utf-8")
    digest = hashlib.sha256(args.out_json.read_bytes()).hexdigest()
    print(
        f"[PASS] Certified ALL {len(certs)}/{len(certs)} Johnson J(3k,k) LP points in exact Fraction arithmetic "
        f"(max basis={out['max_basis_size']}, {out['runtime_seconds']}s, SHA-256={digest[:16]}...)"
    )


if __name__ == "__main__":
    main()
