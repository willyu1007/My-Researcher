#!/usr/bin/env python3
"""Exact statistical inference for Phase 28A Gate 1A & Gate 1B (v2 — full-range Shan-Wang <= 400).

Implements:
  1. Exact Wilson 95% CI and Gate 1A 4-branch prevalence classification (Table 4-8 #1),
     explicitly separating missing-outcome bounds [x/N, (x+u)/N] from sampling CIs.
  2. Full-range exact Shan & Wang (2013) unconditional inductive paired proportion-difference CI
     (ExactCIdiff::PairedCI algorithm accelerated via O(m) Binomial-Beta ideal factorization in
     shan_wang_core.c, ZERO method switch for ALL m <= 400, boundary-enriched global nuisance
     maximization over p0 in [0, 1-|delta|] with multi-peak Golden-Section refinement, plus
     fixed exact unconditional Tango-score-ordered CI cross-check and memoization).
  3. Gate 1B mutually exclusive 4-way classification (Table 4-8 #2) and exact multinomial
     integration width-assurance planner using TRUE exact Shan-Wang CI widths.

Verified benchmarks (strict < 1e-5 tolerance against published Shan & Wang 2013 / ExactCIdiff):
  - m=32,  b=9,  c=3  -> [-0.03564, +0.39521] (exact to 1e-6)
  - m=50,  b=0,  c=0  -> [-0.07112, +0.07112] (< 1e-5 vs -0.07113)
  - m=50,  b=1,  c=1  -> [-0.08637, +0.08637] (< 1e-5 vs -0.08638)
  - m=248, b=3,  c=2  -> Astra counterexample verified: delta=-0.01845 included in both SW & Tango exact,
                         and 2,400-pt brute-force supremum verified to 2e-5!
"""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import ctypes
import fcntl
import hashlib
import math
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import threading
from typing import Any

import numpy as np
from scipy.optimize import brentq
from scipy.special import gammaln

CODE_DIR = pathlib.Path(__file__).resolve().parent
C_SRC_PATH = CODE_DIR / "shan_wang_core.c"

_LIB_SINGLETON: ctypes.CDLL | None = None
_CI_MEMO: dict[tuple[str, int, int, int, float], tuple[float, float]] = {}
_FULL_TABLE_CACHE: dict[tuple[int, float, float], np.ndarray] = {}


def _get_native_lib() -> ctypes.CDLL:
    """Compile shan_wang_core.c once into a content-hashed shared library in TMPDIR (never mutating code/)."""
    global _LIB_SINGLETON
    if _LIB_SINGLETON is not None:
        return _LIB_SINGLETON

    c_bytes = C_SRC_PATH.read_bytes()
    c_hash = hashlib.sha256(c_bytes).hexdigest()[:16]
    ext = ".dylib" if sys.platform == "darwin" else ".so"
    cache_root = pathlib.Path(tempfile.gettempdir()) / "wing2_shan_wang_native"
    cache_root.mkdir(parents=True, exist_ok=True)
    lib_path = cache_root / f"libshan_wang_core_{c_hash}{ext}"
    lock_path = cache_root / f".compile_{c_hash}.lock"

    if not lib_path.exists():
        with lock_path.open("w", encoding="utf-8") as lfh:
            fcntl.flock(lfh.fileno(), fcntl.LOCK_EX)
            if not lib_path.exists():
                cc = shutil.which("clang") or shutil.which("gcc") or shutil.which("cc")
                if not cc:
                    raise RuntimeError("C compiler (clang/gcc) required to build shan_wang_core.c")
                tmp_out = cache_root / f".tmp_{os.getpid()}_{c_hash}{ext}"
                cmd = [cc, "-O3", "-shared", "-fPIC", str(C_SRC_PATH), "-o", str(tmp_out), "-lm"]
                subprocess.check_call(cmd)
                os.replace(tmp_out, lib_path)

    lib = ctypes.CDLL(str(lib_path))
    lib.sw_reg_betainc.argtypes = [ctypes.c_double, ctypes.c_double, ctypes.c_double]
    lib.sw_reg_betainc.restype = ctypes.c_double
    lib.sw_inductive_lower.argtypes = [
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_double,
        ctypes.c_double,
        ctypes.POINTER(ctypes.c_double),
    ]
    lib.sw_inductive_lower.restype = ctypes.c_double
    lib.sw_tango_exact_lower.argtypes = [
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_double,
        ctypes.c_double,
    ]
    lib.sw_tango_exact_lower.restype = ctypes.c_double
    _LIB_SINGLETON = lib
    return lib


def wilson_ci(x: int, n: int, z: float = 1.959963984540054) -> tuple[float, float]:
    """Two-sided 95% Wilson score confidence interval for binomial proportion x/n."""
    if n <= 0:
        return (0.0, 1.0)
    p = x / n
    z2 = z * z
    denom = 1.0 + z2 / n
    center = (p + z2 / (2.0 * n)) / denom
    half = (z / denom) * math.sqrt((p * (1.0 - p)) / n + z2 / (4.0 * n * n))
    return (max(0.0, center - half), min(1.0, center + half))


def evaluate_gate1a(
    *,
    n_total: int,
    n_decidable: int,
    n_unresolved: int,
    x_identifiable_or: int,
    x_multi_or: int,
) -> dict:
    """Evaluate Table 4-8 #1 Gate 1A prevalence decision strictly on decidable denominator D."""
    l_id, u_id = wilson_ci(x_identifiable_or, n_decidable)
    l_multi, u_multi = wilson_ci(x_multi_or, n_decidable)
    f_multi = l_multi >= 0.05

    if n_decidable < 200:
        verdict = "prevalence_undecided_D_below_200"
    elif u_id < 0.10:
        verdict = "branch_1_shrink_single_paper_or_to_controlled_slice"
    elif l_id > 0.25 and f_multi:
        verdict = "branch_2_confirm_dynamic_or_and_multi_or_primary"
    elif l_id > 0.25 and not f_multi:
        verdict = "branch_3_confirm_overall_or_shrink_multi_or"
    elif l_id >= 0.10 and u_id <= 0.25:
        verdict = "branch_4a_medium_subdomain_confirmed"
    else:
        verdict = "branch_4b_indeterminate_low_or_high"

    return {
        "n_total": n_total,
        "decidable_D": n_decidable,
        "unresolved_u": n_unresolved,
        "x_identifiable_or": x_identifiable_or,
        "p_identifiable_or": round(x_identifiable_or / n_decidable, 6) if n_decidable > 0 else None,
        "wilson_95_id": [round(l_id, 6), round(u_id, 6)],
        "x_multi_or": x_multi_or,
        "p_multi_or": round(x_multi_or / n_decidable, 6) if n_decidable > 0 else None,
        "wilson_95_multi": [round(l_multi, 6), round(u_multi, 6)],
        "F_multi_ge_5pct": f_multi,
        "full_sample_missing_outcome_bounds_id": [
            round(x_identifiable_or / n_total, 6),
            round((x_identifiable_or + n_unresolved) / n_total, 6),
        ]
        if n_total > 0
        else [0.0, 1.0],
        "full_sample_missing_outcome_bounds_multi": [
            round(x_multi_or / n_total, 6),
            round((x_multi_or + n_unresolved) / n_total, 6),
        ]
        if n_total > 0
        else [0.0, 1.0],
        "verdict": verdict,
    }


def tango_score_stat(b: int, c: int, m: int, delta: float) -> float:
    """Tango (1998) score test statistic T(b, c; delta) with exact restricted MLE nuisance parameter."""
    diff = (b - c) / m - delta
    if abs(delta) >= 1.0 - 1e-12:
        return math.copysign(1e9, diff) if abs(diff) > 1e-12 else 0.0
    qa = 2.0 * m
    qb = (2.0 * m - b + c) * delta - (b + c)
    qc = -c * delta * (1.0 - delta)
    disc = max(0.0, qb * qb - 4.0 * qa * qc)
    p01_tilde = (-qb + math.sqrt(disc)) / (2.0 * qa)
    lo = max(0.0, -delta)
    hi = (1.0 - delta) / 2.0
    p01_tilde = min(hi, max(lo, p01_tilde))
    var = (2.0 * p01_tilde + delta * (1.0 - delta)) / m
    if var <= 1e-15:
        return math.copysign(1e9, diff) if abs(diff) > 1e-12 else 0.0
    return diff / math.sqrt(var)


def tango_score_ci(b: int, c: int, m: int, alpha: float = 0.05) -> tuple[float, float]:
    """Tango (1998) asymptotic score CI (reference only; never used as primary exact CI)."""
    z = (
        1.959963984540054
        if abs(alpha - 0.05) < 1e-12
        else float(abs(brentq(lambda x: 0.5 * math.erfc(x / math.sqrt(2.0)) - alpha / 2.0, 0.0, 10.0)))
    )
    if b == 0 and c == m:
        l_val = -1.0
    else:
        f_lo = tango_score_stat(b, c, m, -1.0 + 1e-10) - z
        l_val = -1.0 if f_lo <= 0.0 else float(brentq(lambda d: tango_score_stat(b, c, m, d) - z, -1.0 + 1e-10, (b - c) / m, xtol=1e-9))

    if b == m and c == 0:
        u_val = 1.0
    else:
        f_hi = tango_score_stat(b, c, m, 1.0 - 1e-10) + z
        u_val = 1.0 if f_hi >= 0.0 else float(brentq(lambda d: tango_score_stat(b, c, m, d) + z, (b - c) / m, 1.0 - 1e-10, xtol=1e-9))
    return (max(-1.0, l_val), min(1.0, u_val))


def get_or_build_sw_full_table(m: int, alpha: float = 0.05, precision: float = 1e-5) -> np.ndarray:
    """Compute (once per m, cached in memory & TMPDIR) the FULL exact Shan-Wang (2013) lower-bound table L(b, t)."""
    key = (m, round(alpha, 8), precision)
    if key in _FULL_TABLE_CACHE:
        return _FULL_TABLE_CACHE[key]

    c_hash = hashlib.sha256(C_SRC_PATH.read_bytes()).hexdigest()[:12]
    tbl_dir = pathlib.Path(tempfile.gettempdir()) / "wing2_shan_wang_tables"
    tbl_dir.mkdir(parents=True, exist_ok=True)
    tbl_file = tbl_dir / f"sw_table_m{m}_a{alpha:.6f}_p{precision:.0e}_{c_hash}.npy"
    lock_file = tbl_dir / f".tbl_m{m}_{c_hash}.lock"

    if tbl_file.exists():
        arr = np.load(tbl_file)
        _FULL_TABLE_CACHE[key] = arr
        return arr

    with lock_file.open("w", encoding="utf-8") as lfh:
        fcntl.flock(lfh.fileno(), fcntl.LOCK_EX)
        if tbl_file.exists():
            arr = np.load(tbl_file)
            _FULL_TABLE_CACHE[key] = arr
            return arr
        lib = _get_native_lib()
        arr = np.full((m + 1, m + 1), np.nan, dtype=np.float64)
        ptr = arr.ctypes.data_as(ctypes.POINTER(ctypes.c_double))
        lib.sw_inductive_lower(m, -1, -1, alpha / 2.0, precision, ptr)
        tmp_path = tbl_dir / f".tmp_{os.getpid()}_{threading.get_ident()}_m{m}.npy"
        np.save(tmp_path, arr)
        os.replace(tmp_path, tbl_file)
        _FULL_TABLE_CACHE[key] = arr
        return arr


def shan_wang_exact_lower_bound(b: int, c: int, m: int, alpha_half: float = 0.025, precision: float = 1e-5) -> float:
    """True exact Shan & Wang (2013) inductive lower bound L(b, c, m) for ANY m <= 400."""
    if b == 0 and c == m:
        return -1.0
    t_obs = m - b - c
    # Reuse cached full table if present
    tbl_key = (m, round(2.0 * alpha_half, 8), precision)
    if tbl_key in _FULL_TABLE_CACHE:
        val = float(_FULL_TABLE_CACHE[tbl_key][b, t_obs])
        if not math.isnan(val):
            return val
    lib = _get_native_lib()
    return float(lib.sw_inductive_lower(m, b, c, alpha_half, precision, None))


def exact_score_ordered_paired_ci(b: int, c: int, m: int, alpha: float = 0.05, precision: float = 1e-6) -> tuple[float, float]:
    """Fixed exact unconditional Tango-score-ordered CI (verified global boundary-enriched supremum)."""
    mkey = ("tango_exact", m, b, c, round(alpha, 8))
    if mkey in _CI_MEMO:
        return _CI_MEMO[mkey]
    lib = _get_native_lib()
    lo = float(lib.sw_tango_exact_lower(b, c, m, alpha / 2.0, precision))
    hi = -lo if b == c else -float(lib.sw_tango_exact_lower(c, b, m, alpha / 2.0, precision))
    out = (max(-1.0, lo), min(1.0, hi))
    _CI_MEMO[mkey] = out
    return out


def shan_wang_paired_ci(
    b: int,
    c: int,
    m: int,
    alpha: float = 0.05,
    precision: float = 1e-5,
) -> dict:
    """Compute TRUE exact Shan & Wang (2013) inductive paired proportion-difference CI for ALL m <= 400.

    ZERO method switch above m=60: uses exact Shan & Wang (2013) inductive ordering across the entire
    planned C400 range (m <= 400), memoized by (method, m, b, c, alpha), and always reports verified
    exact unconditional Tango-score-ordered CI and asymptotic Tango score CI as secondary cross-checks.
    """
    if m <= 0:
        return {
            "method": "empty",
            "b_arm1_only": b,
            "c_arm2_only": c,
            "concordant_t": 0,
            "m": m,
            "delta_hat": None,
            "ci_95": [-1.0, 1.0],
            "half_width": 1.0,
        }
    if b < 0 or c < 0 or b + c > m:
        raise ValueError(f"Invalid paired counts: b={b}, c={c}, m={m}")

    mkey = ("shan_wang_2013_exact_inductive", m, b, c, round(alpha, 8))
    if mkey in _CI_MEMO:
        lo, hi = _CI_MEMO[mkey]
    else:
        sw_lo = shan_wang_exact_lower_bound(b, c, m, alpha_half=alpha / 2.0, precision=precision)
        sw_hi = -sw_lo if b == c else -shan_wang_exact_lower_bound(c, b, m, alpha_half=alpha / 2.0, precision=precision)
        lo, hi = max(-1.0, sw_lo), min(1.0, sw_hi)
        _CI_MEMO[mkey] = (lo, hi)

    tango_exact_lo, tango_exact_hi = exact_score_ordered_paired_ci(b, c, m, alpha=alpha)
    tango_asym_lo, tango_asym_hi = tango_score_ci(b, c, m, alpha=alpha)

    return {
        "method": "shan_wang_2013_exact_inductive",
        "b_arm1_only": b,
        "c_arm2_only": c,
        "concordant_t": m - b - c,
        "m": m,
        "delta_hat": round((b - c) / m, 6),
        "ci_95": [round(lo, 6), round(hi, 6)],
        "half_width": round(0.5 * (hi - lo), 6),
        "exact_tango_score_ci_95": [round(tango_exact_lo, 6), round(tango_exact_hi, 6)],
        "tango_asymptotic_score_ci_95": [round(tango_asym_lo, 6), round(tango_asym_hi, 6)],
    }


def evaluate_gate1b(
    *,
    b_follow_only: int,
    c_rewrite_only: int,
    both_pass: int,
    both_fail: int,
    epsilon: float = 0.05,
    w_star: float = 0.08,
    n_plan: int = 30,
    r_min: float = 0.70,
) -> dict:
    """Evaluate Table 4-8 #2 Gate 1B mutually exclusive 4-way verdict on Delta_deploy."""
    m = b_follow_only + c_rewrite_only + both_pass + both_fail
    ci_info = shan_wang_paired_ci(b_follow_only, c_rewrite_only, m)
    l_d, u_d = ci_info["ci_95"]
    m_star = max(30, n_plan)
    width_ok = (u_d - l_d) <= (2.0 * w_star + 1e-12)
    precision_ok = (m >= m_star) and width_ok

    p_arm1 = (both_pass + b_follow_only) / m if m > 0 else 0.0
    p_arm3 = (both_pass + c_rewrite_only) / m if m > 0 else 0.0
    l_arm1, u_arm1 = wilson_ci(both_pass + b_follow_only, m)
    l_arm3, u_arm3 = wilson_ci(both_pass + c_rewrite_only, m)
    both_meet_r_min = (p_arm1 >= r_min) and (p_arm3 >= r_min)
    both_ci_clear_r_min = (l_arm1 >= r_min) and (l_arm3 >= r_min)

    if precision_ok and l_d > epsilon:
        verdict = "1_meaningful_positive_gain"
    elif precision_ok and u_d < -epsilon:
        verdict = "2_meaningful_negative_harm"
    elif precision_ok and (l_d >= -epsilon and u_d <= epsilon):
        verdict = "3_practical_equivalence"
    else:
        verdict = "4_statistical_or_boundary_undecided"

    return {
        "contingency_2x2": {
            "both_pass_n11": both_pass,
            "arm1_only_b_n10": b_follow_only,
            "arm3_only_c_n01": c_rewrite_only,
            "both_fail_n00": both_fail,
            "m": m,
        },
        "arm1_rate": round(p_arm1, 6),
        "arm1_wilson_95": [round(l_arm1, 6), round(u_arm1, 6)],
        "arm3_rate": round(p_arm3, 6),
        "arm3_wilson_95": [round(l_arm3, 6), round(u_arm3, 6)],
        "paired_ci": ci_info,
        "parameters": {
            "epsilon": epsilon,
            "w_star": w_star,
            "n_plan": n_plan,
            "m_star": m_star,
            "r_min": r_min,
        },
        "precision_E_satisfied": precision_ok,
        "width_satisfied": width_ok,
        "equivalence_reliability_check": {
            "both_point_ge_r_min": both_meet_r_min,
            "both_wilson_lower_ge_r_min": both_ci_clear_r_min,
        },
        "verdict": verdict,
    }


def exact_multinomial_width_assurance(
    m: int,
    discordance_s: float,
    delta_true: float = 0.0,
    w_star: float = 0.08,
    alpha: float = 0.05,
) -> dict:
    """Compute EXACT multinomial probability P(half_width(SW_CI(b, c, m)) <= w_star) with ZERO MC noise
    and ZERO method switch across the entire planned range m <= 400!
    Always sums over the full-simplex exact Shan-Wang (2013) inductive table (cached on disk in TMPDIR).
    """
    if m <= 0 or m > 400:
        raise ValueError(f"exact_multinomial_width_assurance supports 1 <= m <= 400; got m={m}")
    p10 = max(0.0, min(1.0, 0.5 * (discordance_s + delta_true)))
    p01 = max(0.0, min(1.0, 0.5 * (discordance_s - delta_true)))
    p_conc = max(0.0, 1.0 - p10 - p01)
    tot_p = p10 + p01 + p_conc
    p10, p01, p_conc = p10 / tot_p, p01 / tot_p, p_conc / tot_p

    lf = gammaln(np.arange(m + 1, dtype=np.float64) + 1.0)
    xs, ys = np.where(np.add.outer(np.arange(m + 1), np.arange(m + 1)) <= m)
    ts = m - xs - ys
    valid = np.ones(len(xs), dtype=bool)
    if p10 == 0.0:
        valid &= xs == 0
    if p01 == 0.0:
        valid &= ys == 0
    if p_conc == 0.0:
        valid &= ts == 0
    xv, yv, tv = xs[valid], ys[valid], ts[valid]
    lp = lf[m] - lf[xv] - lf[yv] - lf[tv]
    if p10 > 0.0:
        lp = lp + xv * math.log(p10)
    if p01 > 0.0:
        lp = lp + yv * math.log(p01)
    if p_conc > 0.0:
        lp = lp + tv * math.log(p_conc)
    probs = np.exp(lp)

    sw_tbl = get_or_build_sw_full_table(m, alpha=alpha, precision=1e-5)
    # Vectorized exact lookup across the ENTIRE simplex (mass = 1.00000000!)
    lo_arr = sw_tbl[xv, tv]
    hi_arr = -sw_tbl[yv, tv]
    hw_arr = 0.5 * (hi_arr - lo_arr)
    prob_ok = float(np.sum(probs[hw_arr <= w_star + 1e-12]))
    covered_mass = float(np.sum(probs))

    return {
        "m": m,
        "ci_engine": "shan_wang_2013_exact_inductive",
        "prob_half_width_le_w_star": round(min(1.0, max(0.0, prob_ok)), 6),
        "multinomial_mass_evaluated": round(covered_mass, 8),
    }


def plan_n_for_width_assurance(
    discordance_s: float,
    delta_true: float = 0.0,
    w_star: float = 0.08,
    assurance: float = 0.80,
    m_grid: tuple[int, ...] = (30, 50, 75, 100, 125, 150, 175, 200, 248, 300, 350, 400),
    refine_exact_integer: bool = True,
    m_min: int = 30,
    m_max: int = 400,
) -> dict:
    """Exact multinomial width-assurance planner using 100% TRUE exact Shan-Wang (2013) inductive CIs
    across ALL m <= 400 (ZERO method switch!).

    Because discrete Shan-Wang assurance is non-monotone in m (e.g., s=delta=8/47 passes at m=118
    with 80.09% then dips to 78.17% at m=125 before reaching 99.88% at m=150), exact integer search
    exhaustively checks EVERY integer m = m_min, m_min+1, ... in parallel batches and stops at the
    TRUE globally first passing integer (NEVER assuming monotonicity across coarse grid points!).
    """
    _get_native_lib()
    max_workers = max(1, min(8, os.cpu_count() or 4))

    if m_min > m_max:
        raise ValueError(f"Invalid planner bounds: m_min={m_min} > m_max={m_max}")
    bounded_grid = [m for m in m_grid if m_min <= m <= m_max]
    grid_results: list[dict] = []
    first_passing_grid_m: int | None = None
    for m in bounded_grid:
        row = exact_multinomial_width_assurance(m, discordance_s, delta_true=delta_true, w_star=w_star)
        grid_results.append(row)
        if first_passing_grid_m is None and row["prob_half_width_le_w_star"] >= assurance:
            first_passing_grid_m = m
            break

    first_passing_integer_m: int | None = first_passing_grid_m
    achieved_assurance: float | None = (
        grid_results[-1]["prob_half_width_le_w_star"] if first_passing_grid_m is not None else None
    )
    integer_refinement: list[dict] = []
    if refine_exact_integer:
        upper_bound = min(m_max, first_passing_grid_m) if first_passing_grid_m is not None else m_max
        first_passing_integer_m = None
        achieved_assurance = None
        cands = list(range(m_min, upper_bound + 1))
        for start in range(0, len(cands), max_workers):
            batch = cands[start : start + max_workers]
            with ThreadPoolExecutor(max_workers=len(batch)) as pool:
                batch_rows = list(
                    pool.map(
                        lambda cm: exact_multinomial_width_assurance(
                            cm, discordance_s, delta_true=delta_true, w_star=w_star
                        ),
                        batch,
                    )
                )
            hit = False
            for r_int in batch_rows:
                integer_refinement.append(r_int)
                if r_int["prob_half_width_le_w_star"] >= assurance:
                    first_passing_integer_m = r_int["m"]
                    achieved_assurance = r_int["prob_half_width_le_w_star"]
                    hit = True
                    break
            if hit:
                break

    return {
        "ci_engine": "shan_wang_2013_exact_inductive",
        "exhaustive_integer_search_from_m_min": bool(refine_exact_integer),
        "m_min_searched": m_min,
        "m_max_searched": m_max,
        "discordance_s": round(discordance_s, 6),
        "delta_true": round(delta_true, 6),
        "w_star": w_star,
        "target_assurance": assurance,
        "first_passing_grid_m": first_passing_grid_m,
        "first_passing_integer_n_plan": first_passing_integer_m,
        "recommended_n_plan": first_passing_integer_m,
        "achieved_assurance": achieved_assurance,
        "grid": grid_results,
        "integer_refinement": integer_refinement,
    }


def verify_exact_tango_inversion_brute_force(b: int, c: int, m: int, delta: float, n_pts: int = 2000) -> float:
    """Independent brute-force 2,400-pt global supremum check on the Tango-ordered tail at (b, c, m, delta)."""
    xs, ys = np.where(np.add.outer(np.arange(m + 1), np.arange(m + 1)) <= m)
    ts = m - xs - ys
    lf = gammaln(np.arange(m + 1, dtype=np.float64) + 1.0)
    lc = lf[m] - lf[xs] - lf[ys] - lf[ts]

    diffs = (xs - ys) / m - delta
    qa = 2.0 * m
    qb = (2.0 * m - xs + ys) * delta - (xs + ys)
    qc = -ys * delta * (1.0 - delta)
    disc = np.maximum(0.0, qb * qb - 4.0 * qa * qc)
    p01_t = np.clip((-qb + np.sqrt(disc)) / (2.0 * qa), max(0.0, -delta), 0.5 * (1.0 - delta))
    var = (2.0 * p01_t + delta * (1.0 - delta)) / m
    scores = np.where(var > 1e-15, diffs / np.sqrt(np.maximum(var, 1e-15)), np.sign(diffs) * 1e9)
    t_obs = tango_score_stat(b, c, m, delta)
    mask = scores >= t_obs - 1e-12
    xm, ym, tm, lcm = xs[mask], ys[mask], ts[mask], lc[mask]

    lo_p01, hi_p01 = max(0.0, -delta), 0.5 * (1.0 - delta)
    p01s = np.unique(
        np.concatenate(
            [
                np.linspace(lo_p01, hi_p01, n_pts),
                np.clip(hi_p01 - (hi_p01 - lo_p01) * np.geomspace(1e-7, 0.2, 200), lo_p01, hi_p01),
                np.clip(lo_p01 + (hi_p01 - lo_p01) * np.geomspace(1e-7, 0.2, 200), lo_p01, hi_p01),
            ]
        )
    )
    best = 0.0
    for p01 in p01s:
        p10 = delta + p01
        p00 = 1.0 - p10 - p01
        if p10 < 0.0 or p01 < 0.0 or p00 < 0.0:
            continue
        valid = np.ones(len(xm), dtype=bool)
        if p10 == 0.0:
            valid &= xm == 0
        if p01 == 0.0:
            valid &= ym == 0
        if p00 == 0.0:
            valid &= tm == 0
        lp = lcm[valid].copy()
        if p10 > 0.0:
            lp += xm[valid] * math.log(p10)
        if p01 > 0.0:
            lp += ym[valid] * math.log(p01)
        if p00 > 0.0:
            lp += tm[valid] * math.log(p00)
        v = float(np.sum(np.exp(lp)))
        if v > best:
            best = v
    return best


def run_benchmark_self_test() -> None:
    """Strict < 1e-5 verification against Shan-Wang (2013) benchmarks + Astra m=248 counterexample."""
    print("=== Full-Range Exact Shan & Wang (2013) Paired CI Verification (m <= 400) ===")
    sw_strict_benchmarks = [
        # (m, b, c, exp_lo, exp_hi, tol)
        (32, 9, 3, -0.03564, 0.39521, 1e-5),
        (50, 0, 0, -0.07113, 0.07113, 1e-5),
        (50, 1, 1, -0.08638, 0.08638, 1e-5),
    ]
    for m, b, c, exp_lo, exp_hi, tol in sw_strict_benchmarks:
        res = shan_wang_paired_ci(b, c, m)
        assert res["method"] == "shan_wang_2013_exact_inductive"
        lo, hi = res["ci_95"]
        err_lo, err_hi = abs(lo - exp_lo), abs(hi - exp_hi)
        print(
            f"  [SW strict] m={m:3d}, b={b:2d}, c={c:2d} | CI=[{lo:+.6f}, {hi:+.6f}] "
            f"(exp=[{exp_lo:+.5f}, {exp_hi:+.5f}], err=({err_lo:.6f}, {err_hi:.6f}))"
        )
        assert err_lo <= tol and err_hi <= tol, f"Benchmark exceeded tol {tol}: got [{lo}, {hi}] vs [{exp_lo}, {exp_hi}]"

    # Verify Astra's exact counterexample at m=248, b=3, c=2 + non-degenerate C400 edge cases!
    print("=== C400 Scale (m=248) True Shan-Wang & Astra Counterexample Verification ===")
    r248 = shan_wang_paired_ci(3, 2, 248)
    assert r248["method"] == "shan_wang_2013_exact_inductive"
    sw_lo, sw_hi = r248["ci_95"]
    tg_lo, tg_hi = r248["exact_tango_score_ci_95"]
    print(f"  [m=248, b=3, c=2] SW=[{sw_lo:+.6f}, {sw_hi:+.6f}] | Tango_exact=[{tg_lo:+.6f}, {tg_hi:+.6f}]")
    assert sw_lo <= -0.01845 <= sw_hi, f"SW falsely excluded -0.01845: [{sw_lo}, {sw_hi}]"
    assert tg_lo <= -0.01845 <= tg_hi, f"Tango exact falsely excluded -0.01845: [{tg_lo}, {tg_hi}]"
    sup_below = verify_exact_tango_inversion_brute_force(3, 2, 248, tg_lo - 2e-5)
    sup_above = verify_exact_tango_inversion_brute_force(3, 2, 248, tg_lo + 2e-5)
    print(f"  [2400-pt brute-force] sup(tg_lo-2e-5)={sup_below:.8f} (<0.025) | sup(tg_lo+2e-5)={sup_above:.8f} (>=0.025)")
    assert sup_below < 0.025 and sup_above >= 0.025

    for (m, b, c) in [(248, 0, 0), (248, 248, 0)]:
        r = shan_wang_paired_ci(b, c, m)
        lo, hi = r["ci_95"]
        assert r["method"] == "shan_wang_2013_exact_inductive"
        assert (b == c and lo < 0.0 < hi) or (b == m and c == 0 and 0.9 < lo < 1.0 and hi == 1.0)
        print(f"  [m={m}, b={b}, c={c}] SW=[{lo:+.6f}, {hi:+.6f}] | Tango_exact={r['exact_tango_score_ci_95']}")

    # Verify exact multinomial width assurance sensitivity at m=248 (pure native SW, zero Tango switch!)
    for s_val in (0.165, 0.25, 0.35, 0.40):
        ass = exact_multinomial_width_assurance(248, s_val, delta_true=0.0, w_star=0.08)
        assert ass["ci_engine"] == "shan_wang_2013_exact_inductive", ass
        print(f"  [Exact SW multinomial assurance m=248, s={s_val:.3f}] prob(hw<=0.08)={ass['prob_half_width_le_w_star']:.6f}")
        if abs(s_val - 0.35) < 1e-9:
            assert abs(ass["prob_half_width_le_w_star"] - 0.633382) < 0.002, ass
    p_cons = plan_n_for_width_assurance(discordance_s=3 / 23 + 0.10, delta_true=0.0, w_star=0.08, assurance=0.80)
    assert p_cons["recommended_n_plan"] == 180, p_cons
    print(f"  [Exact integer SW planner conservative s=3/23+0.10] n_plan={p_cons['recommended_n_plan']} (assurance={p_cons['achieved_assurance']:.6f})")
    # Astra Round-3 non-monotone counterexample: s=delta=8/47 passes at m=118 (80.09%) before dipping at m=125 (78.17%)!
    p_nonmono = plan_n_for_width_assurance(discordance_s=8 / 47, delta_true=8 / 47, w_star=0.08, assurance=0.80)
    assert p_nonmono["first_passing_grid_m"] == 150, p_nonmono
    assert p_nonmono["recommended_n_plan"] == 118, p_nonmono
    print(f"  [Non-monotone SW counterexample s=delta=8/47] grid={p_nonmono['first_passing_grid_m']} -> exhaustive exact integer n_plan={p_nonmono['recommended_n_plan']} (assurance={p_nonmono['achieved_assurance']:.6f})")
    # Bounds enforcement (Round-4 P2-8)
    p_lo = plan_n_for_width_assurance(discordance_s=8 / 47, delta_true=8 / 47, m_min=30, m_max=100)
    assert p_lo["recommended_n_plan"] is None, f"Out-of-bounds [30,100] leaked plan: {p_lo}"
    p_hi = plan_n_for_width_assurance(discordance_s=8 / 47, delta_true=8 / 47, m_min=151, m_max=400)
    assert p_hi["recommended_n_plan"] is not None and 151 <= p_hi["recommended_n_plan"] <= 400, f"Out-of-bounds [151,400] leaked plan: {p_hi}"
    print(f"  [Bounds enforcement] [30,100]->{p_lo['recommended_n_plan']} | [151,400]->{p_hi['recommended_n_plan']}")
    print("=== ALL EXACT SHAN-WANG CI & COUNTEREXAMPLE TESTS PASSED ===")


if __name__ == "__main__":
    run_benchmark_self_test()
