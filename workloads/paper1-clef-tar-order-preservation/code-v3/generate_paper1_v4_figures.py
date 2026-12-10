#!/usr/bin/env python3
"""Generate publication-grade vector PDF & 300-DPI PNG figures for Paper 1 v4 (SIGIR).
Includes:
  - fig0_theory_geometry: Score-axis geometry of Gamma_M(rho) + 2*eta error-box schematic (1-col)
  - fig1_cells_l123: 5-architecture CLEF TAR Exact Prefix + L3 Inversion comparison (3 bi-encoders + MedCPT + 560M bge-reranker-large)
  - fig2_pareto_sweeps: Additive lambda-sweep & hard-threshold theta-sweep Pareto trap (BGE-large)
  - fig3_theory_and_fanout: Johnson LP + synthetic M^(k) bridge + CLEF fan-out AUROC scatter
"""
import argparse
import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch
from mpl_toolkits.axes_grid1.inset_locator import inset_axes
import numpy as np


def configure_style() -> None:
    plt.rcParams.update({
        "font.family": "serif",
        "font.serif": ["Times New Roman", "Times", "DejaVu Serif"],
        "mathtext.fontset": "stix",
        "font.size": 8.2,
        "axes.titlesize": 8.8,
        "axes.labelsize": 8.2,
        "xtick.labelsize": 7.5,
        "ytick.labelsize": 7.5,
        "legend.fontsize": 6.9,
        "axes.spines.top": False,
        "axes.spines.right": False,
        "axes.linewidth": 0.75,
        "pdf.fonttype": 42,
        "ps.fonttype": 42,
    })


def save_fig(fig: plt.Figure, out_dir: Path, stem: str) -> None:
    fig.savefig(out_dir / f"{stem}.pdf", bbox_inches="tight", pad_inches=0.03)
    fig.savefig(out_dir / f"{stem}.png", dpi=300, bbox_inches="tight", pad_inches=0.03)
    plt.close(fig)


def make_fig0_theory_geometry(out_dir: Path) -> None:
    """Compact 1-column schematic of the score-axis geometry of Gamma_M(rho) and 2*eta error-box."""
    fig, (ax_top, ax_bot) = plt.subplots(
        2, 1, figsize=(4.55, 2.38), gridspec_kw={"height_ratios": [1.38, 0.90]}
    )
    fig.subplots_adjust(hspace=0.22)

    # --- Top panel: Score-axis geometry of Gamma_M(rho) for one predicate row q ---
    ax = ax_top
    ax.set_xlim(-0.04, 1.12)
    ax.set_ylim(-0.22, 1.24)
    ax.axis("off")

    ax.text(-0.02, 1.22, "(a) Row-$q$ score axis for $\\Gamma_M(\\rho)$ under $\\gamma_2(X)\\leq 1$",
            ha="left", va="top", fontsize=8.0, fontweight="bold", color="#111111")

    # Shaded illegal zone and legal band
    ax.add_patch(FancyBboxPatch((0.00, 0.14), 0.29, 0.36, boxstyle="round,pad=0.01",
                                fc="#fde8e4", ec="#d64933", lw=0.9))
    ax.add_patch(FancyBboxPatch((0.50, 0.14), 0.44, 0.36, boxstyle="round,pad=0.01",
                                fc="#e3f4f1", ec="#1f8a70", lw=0.9))

    # Main axis line
    ax.annotate("", xy=(1.04, 0.08), xytext=(-0.02, 0.08),
                arrowprops=dict(arrowstyle="->", color="#222222", lw=0.95))
    ax.text(1.06, 0.08, "$X_{qd}$", ha="left", va="center", fontsize=7.8, fontweight="bold")

    # Key ticks: a_q - G, a_q, a_q + rho*G
    for xv, lbl in [(0.29, "$a_q - G$"), (0.50, "$a_q$"), (0.94, "$a_q + \\rho G$")]:
        ax.plot([xv, xv], [0.04, 0.56], color="#333333", linestyle=":", lw=0.8)
        ax.text(xv, -0.02, lbl, ha="center", va="top", fontsize=7.6)

    # Illegal zone dots + label cleanly above box
    ax.scatter([0.11, 0.24], [0.32, 0.32], s=26, color="#c0392b", marker="x", lw=1.25, zorder=4)
    ax.text(0.145, 0.58, "Illegal $\\Omega_-(M)$\n($X_{qd}\\leq a_q{-}G$)",
            ha="center", va="bottom", fontsize=7.1, color="#a93226", fontweight="bold")

    # Legal band dots (lower half of box) + spread arrow (upper half of box) + title cleanly above
    ax.scatter([0.55], [0.24], s=24, color="#136f63", marker="o", zorder=4)
    ax.text(0.575, 0.24, "$d_1$ (1-hit)", ha="left", va="center", fontsize=6.5, color="#0d5249")
    ax.scatter([0.89], [0.24], s=26, color="#0b4f6c", marker="D", zorder=4)
    ax.text(0.865, 0.24, "$d_2$ (multi)", ha="right", va="center", fontsize=6.5, color="#0b4f6c")

    # Spread arrow inside top of legal box (no collision!)
    ax.annotate("", xy=(0.92, 0.42), xytext=(0.52, 0.42),
                arrowprops=dict(arrowstyle="<->", color="#8c5e00", lw=1.0))
    ax.text(0.72, 0.57, "Legal band $\\Omega_+(M)$ ($W \\leq \\rho G$)\nrisks L3 if $\\lambda W > \\delta_{\\min}$ (opposing $m, c$)",
            ha="center", va="bottom", fontsize=6.8, color="#116a5c", fontweight="bold")

    # Margin G double arrow
    ax.annotate("", xy=(0.50, 0.32), xytext=(0.29, 0.32),
                arrowprops=dict(arrowstyle="<->", color="#1d3557", lw=1.2))
    ax.text(0.395, 0.38, "Margin $G$", ha="center", va="bottom", fontsize=7.2,
            color="#1d3557", fontweight="bold")

    # --- Bottom panel: Worst-case 2*eta error-box contraction (Prop. 2.1) ---
    ax2 = ax_bot
    ax2.set_xlim(-0.04, 1.12)
    ax2.set_ylim(-0.18, 0.96)
    ax2.axis("off")

    ax2.text(-0.02, 0.94, "(b) Independent $\\eta$-box worst-case penalty ($2\\eta$) in Prop. 2.1",
             ha="left", va="top", fontsize=8.0, fontweight="bold", color="#111111")

    # Competitor d interval [m0(d)-eta, m0(d)+eta]
    ax2.plot([0.12, 0.35], [0.36, 0.36], color="#c0392b", lw=2.5, solid_capstyle="butt")
    ax2.scatter([0.235], [0.36], s=22, color="#c0392b", zorder=4)
    ax2.scatter([0.35], [0.36], s=26, color="#922b21", marker=">", zorder=5)
    ax2.text(0.235, 0.48, "$m_0(d)$", ha="center", va="bottom", fontsize=7.1, color="#a93226")
    ax2.text(0.35, 0.22, "$m_0(d){+}\\eta$", ha="center", va="top", fontsize=6.7, color="#922b21")

    # Target legal p_i interval [m0(p_i)-eta, m0(p_i)+eta]
    ax2.plot([0.67, 0.90], [0.36, 0.36], color="#1f8a70", lw=2.5, solid_capstyle="butt")
    ax2.scatter([0.785], [0.36], s=22, color="#1f8a70", zorder=4)
    ax2.scatter([0.67], [0.36], s=26, color="#0e6251", marker="<", zorder=5)
    ax2.text(0.785, 0.48, "$m_0(p_i)$", ha="center", va="bottom", fontsize=7.1, color="#116a5c")
    ax2.text(0.67, 0.22, "$m_0(p_i){-}\\eta$", ha="center", va="top", fontsize=6.7, color="#0e6251")

    # Remaining worst-case gap arrow
    ax2.annotate("", xy=(0.67, 0.36), xytext=(0.35, 0.36),
                 arrowprops=dict(arrowstyle="<->", color="#1d3557", lw=1.15))
    ax2.text(0.51, 0.46, "Min gap: $m_0(p_i){-}m_0(d){-}2\\eta$",
             ha="center", va="bottom", fontsize=6.9, color="#1d3557", fontweight="bold")
    ax2.text(0.51, 0.01, "Certifies $s_{p_i} > s_d$ across the full box $\\mathcal{B}_\\eta$",
             ha="center", va="top", fontsize=6.6, color="#444444")

    save_fig(fig, out_dir, "fig0_theory_geometry")


def make_fig1(v3: dict, sprint: dict, out_dir: Path) -> None:
    """Fig 1: 5-Architecture CLEF TAR comparison (3 general bi-encoders + MedCPT + 560M Cross-Encoder):
       (a) Top-10 Exact Prefix Match (%) with Wilson 95% CIs across C0, C1, C2, Capped, RRF, C5*;
       (b) L3 Macro Inversion (%) across C1, RRF, Capped, and C5* showing universal collapse."""
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(9.6, 2.95), gridspec_kw={"width_ratios": [1.22, 1.0]})
    fig.subplots_adjust(wspace=0.22)

    # Unified cell mapping across v3 bi-encoders, MedCPT, and bge-reranker-large CE
    bge_l = v3["encoders"]["primary_bge_large"]["cells"]
    bge_b = v3["encoders"]["control_bge_base"]["cells"]
    gte_b = v3["encoders"]["control_gte_base"]["cells"]
    medcpt = sprint["clef2017_tar_v3"]["medcpt_bi_encoder"]["cells"]
    ce560 = sprint["clef2017_tar_v3"]["bge_reranker_large_cross_encoder"]["cells"]

    arch_specs = [
        ("BGE-large (1024d)", bge_l, "#1f5a99", {
            "C0": "C0_unfiltered_lam0", "C1": "C1_single_vec_additive",
            "C2": "C2_single_vec_hard_nested_loo", "Cap": "C4_follow_max_capped_lam050",
            "RRF": "RRF_content_plus_pmax", "C5": "C5_exact_filter_oracle_ref",
        }),
        ("BGE-base (768d)", bge_b, "#3b8ec2", {
            "C0": "C0_unfiltered_lam0", "C1": "C1_single_vec_additive",
            "C2": "C2_single_vec_hard_nested_loo", "Cap": "C4_follow_max_capped_lam050",
            "RRF": "RRF_content_plus_pmax", "C5": "C5_exact_filter_oracle_ref",
        }),
        ("GTE-base (768d)", gte_b, "#7b3294", {
            "C0": "C0_unfiltered_lam0", "C1": "C1_single_vec_additive",
            "C2": "C2_single_vec_hard_nested_loo", "Cap": "C4_follow_max_capped_lam050",
            "RRF": "RRF_content_plus_pmax", "C5": "C5_exact_filter_oracle_ref",
        }),
        ("MedCPT (Biomed.)", medcpt, "#1b9e77", {
            "C0": "C0_unfiltered_lam0", "C1": "C1_single_add_lam020",
            "C2": "C2_single_hard_nested_loo", "Cap": "C4_follow_max_capped_lam050",
            "RRF": "RRF_content_plus_qual", "C5": "C5_exact_filter_oracle_ref",
        }),
        ("bge-rerank-L (560M CE)", ce560, "#d95f02", {
            "C0": "C0_unfiltered_lam0", "C1": "C1_single_add_lam020",
            "C2": "C2_single_hard_nested_loo", "Cap": "C1_capped_lam050",
            "RRF": "RRF_content_plus_qual", "C5": "C5_exact_filter_oracle_ref",
        }),
    ]

    # Panel (a): Top-10 Exact Prefix Match (%) across 5 architectures
    slot_specs = [
        ("C0", "C0\n($\\lambda{=}0$)"),
        ("C1", "C1\nAdd."),
        ("C2", "C2\nHard LOO"),
        ("Cap", "Capped\n(C4/C1)"),
        ("RRF", "RRF\n(c+p)"),
        ("C5", "C5*\nOracle"),
    ]
    x = np.arange(len(slot_specs), dtype=float)
    x[-1] += 0.35
    n_arch = len(arch_specs)
    w = 0.155

    for i, (label, cells, color, cmap) in enumerate(arch_specs):
        rates, err_lo, err_hi = [], [], []
        for sk, _ in slot_specs:
            cv = cells[cmap[sk]]
            r = cv["l23_exact_rate"] * 100.0
            rates.append(r)
            ci = cv.get("l23_exact_wilson_ci_95")
            if ci is not None and sk != "C5":
                err_lo.append(max(0.0, r - ci[0] * 100.0))
                err_hi.append(max(0.0, ci[1] * 100.0 - r))
            else:
                err_lo.append(0.0)
                err_hi.append(0.0)
        offs = x + (i - (n_arch - 1) / 2.0) * w
        ax1.bar(offs, rates, width=w * 0.92, color=color, edgecolor="white", linewidth=0.35,
                label=label, zorder=3)
        ax1.errorbar(offs[:-1], rates[:-1], yerr=[err_lo[:-1], err_hi[:-1]],
                     fmt="none", ecolor="#222222", elinewidth=0.6, capsize=1.3, capthick=0.55, zorder=4)

    # Callouts for universal 0/24 collapse on C1 and RRF and 24/24 on C5*
    ax1.text(x[1], 17.0, "0/24\n(all 5)", ha="center", va="bottom", fontsize=6.6,
             fontweight="bold", color="#a93226",
             bbox=dict(boxstyle="round,pad=0.16", fc="#fff5f5", ec="#e6b0aa", lw=0.6))
    ax1.text(x[4], 17.0, "0/24\n(all 5)", ha="center", va="bottom", fontsize=6.6,
             fontweight="bold", color="#a93226",
             bbox=dict(boxstyle="round,pad=0.16", fc="#fff5f5", ec="#e6b0aa", lw=0.6))
    ax1.text(x[-1], 101.8, "100%\n(24/24)", ha="center", va="bottom",
             fontsize=6.7, fontweight="bold", color="#111111")
    ax1.axvline(x[-2] + 0.68, color="#888888", linestyle="--", linewidth=0.8, zorder=2)

    ax1.set_xticks(x)
    ax1.set_xticklabels([lbl for _, lbl in slot_specs])
    ax1.set_ylim(0, 122)
    ax1.set_yticks([0, 20, 40, 60, 80, 100])
    ax1.set_ylabel("Top-10 Exact Prefix Match (%)")
    ax1.set_title("(a) Top-10 Exact Prefix Across 5 Architectures (Wilson 95% CI)")
    ax1.grid(axis="y", linestyle=":", alpha=0.45, zorder=0)
    ax1.legend(loc="upper center", bbox_to_anchor=(0.45, 1.0), ncol=2, frameon=True,
               framealpha=0.94, edgecolor="#cccccc", borderpad=0.25, columnspacing=0.65,
               fontsize=6.5)

    # Panel (b): L3 Macro Inversion (%) across all 5 architectures (C1, RRF, Capped, C5*)
    l3_slots = [
        ("C1", "C1\nAdd."),
        ("RRF", "RRF\n(c+p)"),
        ("Cap", "Capped\n(C4/C1)"),
        ("C5", "C5*\nOracle"),
    ]
    x2 = np.arange(len(l3_slots), dtype=float)
    x2[-1] += 0.25
    w2 = 0.155
    for i, (label, cells, color, cmap) in enumerate(arch_specs):
        l3_vals = [cells[cmap[sk]]["l3_inv_macro"] * 100.0 for sk, _ in l3_slots]
        offs = x2 + (i - (n_arch - 1) / 2.0) * w2
        ax2.bar(offs, l3_vals, width=w2 * 0.92, color=color, edgecolor="white", linewidth=0.35,
                label=label, zorder=3)

    ax2.annotate("Plateau-capping cuts L3\n2.5$\\times$–12.5$\\times$, yet Full-List\nExact remains 0/24",
                 xy=(x2[2], 14.5), xytext=(x2[2] + 0.36, 29.0),
                 ha="center", fontsize=6.5, color="#1d3557", fontweight="bold",
                 bbox=dict(boxstyle="round,pad=0.2", fc="#f7f9fc", ec="#8da4bf", lw=0.6),
                 arrowprops=dict(arrowstyle="->", color="#1d3557", lw=0.75))
    ax2.text(x2[-1], 2.0, "0.0%\nL3 & L2", ha="center", va="bottom",
             fontsize=6.6, fontweight="bold", color="#116a5c")
    ax2.axvline(x2[-2] + 0.62, color="#888888", linestyle="--", linewidth=0.8, zorder=2)

    ax2.set_xticks(x2)
    ax2.set_xticklabels([lbl for _, lbl in l3_slots])
    ax2.set_ylim(0, 46)
    ax2.set_yticks([0, 10, 20, 30, 40])
    ax2.set_ylabel("L3 Legal-Side Macro Inversion (%)")
    ax2.set_title("(b) L3 Inversions Across All 5 Architectures (CLEF TAR)")
    ax2.grid(axis="y", linestyle=":", alpha=0.45, zorder=0)

    save_fig(fig, out_dir, "fig1_cells_l123")


def make_fig2(v3: dict, out_dir: Path) -> None:
    """Fig 2: (a) Additive lambda-sweep & (b) Hard-threshold theta-sweep on BGE-large."""
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(9.4, 2.75))
    fig.subplots_adjust(wspace=0.24)

    bge = v3["encoders"]["primary_bge_large"]
    ls = bge["lambda_sweep"]
    lams = [r["lambda"] for r in ls]
    l1_ret = [r["l1_ret_mean"] * 100.0 for r in ls]
    l2_ill = [r["l2_illegal_mean"] * 100.0 for r in ls]
    l3_mac = [r["l3_inv_macro"] * 100.0 for r in ls]
    exact_l = [r["l23_exact_rate"] * 100.0 for r in ls]
    rbo_l = [r["rbo10_mean"] * 100.0 for r in ls]

    ax1.plot(lams, l1_ret, "-o", color="#2a9d8f", ms=4.0, lw=1.5, label="L1 Retention (%)")
    ax1.plot(lams, rbo_l, "--^", color="#457b9d", ms=3.6, lw=1.2, label="RBO@10 ($\\times 100$)")
    ax1.plot(lams, l3_mac, "-s", color="#d68c00", ms=3.8, lw=1.5, label="L3 Macro Inv. (%)")
    ax1.plot(lams, l2_ill, "-v", color="#e76f51", ms=3.8, lw=1.4, label="L2 Illegal (%)")
    ax1.plot(lams, exact_l, "-D", color="#1d3557", ms=4.1, lw=1.7, label="Exact Prefix (%)")

    ax1.annotate(
        "Immediate collapse at $\\lambda{=}0.05$:\nExact $41.7\\% \\to 0\\%$; L3 $\\to 12.0\\%$",
        xy=(0.06, 12.0), xytext=(0.45, 13.5),
        fontsize=6.5, color="#1d3557", fontweight="bold",
        bbox=dict(boxstyle="round,pad=0.22", fc="#f7f9fc", ec="#8da4bf", lw=0.6),
        arrowprops=dict(arrowstyle="->", color="#1d3557", lw=0.8),
    )
    ax1.set_xlim(-0.04, 1.56)
    ax1.set_ylim(-2, 104)
    ax1.set_yticks([0, 20, 40, 60, 80, 100])
    ax1.set_xlabel("Additive Fusion Weight $\\lambda$")
    ax1.set_ylabel("Metric Value (%)")
    ax1.set_title("(a) Additive Fusion $\\lambda$-Sweep (BGE-large)")
    ax1.grid(linestyle=":", alpha=0.45)
    ax1.legend(loc="upper right", frameon=True, framealpha=0.92, edgecolor="#cccccc", borderpad=0.25)

    ts = bge["tau_sweep"]
    taus = [r["tau"] for r in ts]
    t_surv = [r["l1_surv_mean"] * 100.0 for r in ts]
    t_ret = [r["l1_ret_mean"] * 100.0 for r in ts]
    t_l2 = [r["l2_illegal_mean"] * 100.0 for r in ts]
    t_unf = [r["unfilled_mean"] * 100.0 for r in ts]
    t_ex = [r["l23_exact_rate"] * 100.0 for r in ts]

    ax2.plot(taus, t_surv, "-o", color="#1b8a5a", ms=4.0, lw=1.5, label="L1 Survival (%)")
    ax2.plot(taus, t_ret, "--s", color="#2a9d8f", ms=3.6, lw=1.3, label="L1 Retention (%)")
    ax2.plot(taus, t_ex, "-D", color="#1d3557", ms=4.1, lw=1.7, label="Exact Prefix (L3$\\equiv 0\\%$)")
    ax2.plot(taus, t_l2, "-v", color="#e76f51", ms=3.8, lw=1.4, label="L2 Illegal (%)")
    ax2.plot(taus, t_unf, ":^", color="#7b3294", ms=3.8, lw=1.35, label="Unfilled Slots (%)")

    ax2.axvspan(0.60, 0.75, color="#1d3557", alpha=0.09, zorder=1)
    ax2.axvline(0.6813, color="#1d3557", linestyle=":", linewidth=0.95, zorder=2)
    ax2.text(0.6813, 94.5, "Nested-LOO\n$\\bar{\\theta}{=}0.681$", ha="center", va="top",
             fontsize=6.4, color="#1d3557",
             bbox=dict(boxstyle="round,pad=0.16", fc="white", ec="#8da4bf", lw=0.5))

    ax2.set_xlim(0.07, 0.83)
    ax2.set_ylim(-2, 104)
    ax2.set_yticks([0, 20, 40, 60, 80, 100])
    ax2.set_xlabel("Hard Qualification Threshold $\\theta$")
    ax2.set_ylabel("Metric Value (%)")
    ax2.set_title("(b) Hard-Threshold $\\theta$-Sweep (L3 $\\equiv 0\\%$, BGE-large)")
    ax2.grid(linestyle=":", alpha=0.45)
    ax2.legend(loc="center left", bbox_to_anchor=(0.01, 0.62), ncol=2, frameon=True,
               framealpha=0.94, edgecolor="#cccccc", borderpad=0.22, columnspacing=0.65,
               fontsize=6.4)

    save_fig(fig, out_dir, "fig2_pareto_sweeps")


def make_fig3(v3: dict, out_dir: Path, jlp_certs: dict | None = None) -> None:
    """Fig 3: 3-panel bridge (Johnson LP through k=300 + synthetic M^(k) bridge + CLEF fan-out AUROC scatter)."""
    fig, (ax1, ax2, ax3) = plt.subplots(1, 3, figsize=(10.2, 2.80))
    fig.subplots_adjust(wspace=0.28)

    if jlp_certs is not None and "certificates" in jlp_certs:
        certs = sorted(jlp_certs["certificates"], key=lambda r: int(r["k"]))
        ks = np.array([r["k"] for r in certs], dtype=float)
        rhos = np.array([r["rho_half_float"] for r in certs], dtype=float)
        lbs = np.array([r["theorem23_lb"] for r in certs], dtype=float)
        ratios = np.array([r["rho_half_over_k"] for r in certs], dtype=float)
    else:
        curve = v3["johnson_lp"]["full_curve_2_to_200"]
        ks = np.array([r["k"] for r in curve], dtype=float)
        rhos = np.array([r["rho_half"] for r in curve], dtype=float)
        lbs = np.array([r["theorem23_lb"] for r in curve], dtype=float)
        ratios = np.array([r["rho_half_over_k"] for r in curve], dtype=float)

    mask_200 = ks <= 200
    ax1.plot(ks[mask_200], rhos[mask_200], "-", color="#1f5a99", lw=1.75, label="Exact LP $\\rho_{1/2}(k)$")
    if np.any(ks > 200):
        idx_200 = int(np.where(ks == 200)[0][0])
        ax1.plot(ks[idx_200:], rhos[idx_200:], "--", color="#1f5a99", lw=1.45)
        ax1.scatter(ks[ks > 200], rhos[ks > 200], s=20, color="#1f5a99", zorder=4)
    ax1.plot(ks, lbs, "--", color="#d62828", lw=1.35, label="Thm. 2.3 LB $\\max(0, k/18{-}1)$")
    ax1.axvline(18, color="#888888", linestyle=":", lw=0.8)
    ax1.text(24, 3.3, "$k{=}18$", fontsize=6.4, color="#555555")
    xmax = 312 if np.max(ks) >= 300 else 205
    ymax = 24.5 if np.max(ks) >= 300 else 16.5
    ax1.set_xlim(0, xmax)
    ax1.set_ylim(-0.5, ymax)
    if np.max(ks) >= 300:
        ax1.set_xticks([0, 100, 200, 300])
    ax1.set_xlabel("Disjunction Fan-Out $k$")
    ax1.set_ylabel("Half-Optimal Width $\\rho_{1/2}(k)$")
    ax1.set_title("(a) Johnson $J(3k,k)$ Exact LP ($k \\leq 300$)")
    ax1.grid(linestyle=":", alpha=0.45)
    ax1.legend(loc="lower right", frameon=True, framealpha=0.94, edgecolor="#cccccc",
               borderpad=0.22, fontsize=6.3)

    ax_in = inset_axes(
        ax1, width="100%", height="100%",
        bbox_to_anchor=(0.13, 0.60, 0.42, 0.35), bbox_transform=ax1.transAxes,
        loc="lower left", borderpad=0,
    )
    ax_in.plot(ks[mask_200], ratios[mask_200], color="#1f5a99", lw=1.2)
    if np.any(ks > 200):
        idx_200 = int(np.where(ks == 200)[0][0])
        ax_in.plot(ks[idx_200:], ratios[idx_200:], "--", color="#1f5a99", lw=1.05)
        ax_in.scatter(ks[ks > 200], ratios[ks > 200], s=11, color="#1f5a99", zorder=4)
    ax_in.axhline(1.0 / 18.0, color="#d62828", linestyle="--", lw=0.85)
    ax_in.set_xlim(0, xmax)
    ax_in.set_ylim(0, 0.092)
    ax_in.set_xticks([0, 100, 200, 300] if np.max(ks) >= 300 else [0, 100, 200])
    ax_in.set_yticks([0.0, 0.056, 0.08])
    ax_in.tick_params(labelsize=5.7, pad=1.5)
    ax_in.set_title("$\\rho_{1/2}(k)/k$", fontsize=6.3, pad=2)
    if np.max(ks) >= 300:
        ax_in.text(302, 0.068, "0.0768", ha="right", va="top", fontsize=5.6, color="#1f5a99", fontweight="bold")
    else:
        ax_in.text(196, 0.068, "0.0759", ha="right", va="top", fontsize=5.8, color="#1f5a99", fontweight="bold")
    ax_in.grid(linestyle=":", alpha=0.35)

    syn = v3["synthetic_kneser_bridge_k3_to_40"]
    sk = [r["k"] for r in syn]
    bilin_l3 = [r["bilinear_uncapped_l3_inv_macro"] * 100.0 for r in syn]
    noisy_l2 = [r["plateau_cap_noisy_sigma0.04_l2_illegal"] * 100.0 for r in syn]
    noisy_ex = [r["plateau_cap_noisy_sigma0.04_exact_rate"] * 100.0 for r in syn]

    ax2.plot(sk, bilin_l3, "-s", color="#d68c00", ms=4.0, lw=1.6, label="Uncapped Bilin. L3 Inv. (%)")
    ax2.plot(sk, noisy_l2, "-v", color="#e76f51", ms=4.0, lw=1.6, label="Noisy Cap ($\\sigma{=}0.04$) L2 (%)")
    ax2.plot(sk, noisy_ex, "--o", color="#1d3557", ms=3.6, lw=1.25, label="Noisy Cap Exact (%)")
    ax2.axvline(18, color="#888888", linestyle=":", lw=0.85)
    ax2.text(19.0, 24.0, "Non-vacuous\n$k > 18$", fontsize=6.3, color="#555555", va="center")
    ax2.set_xlim(1.5, 42)
    ax2.set_ylim(-2, 48)
    ax2.set_xlabel("Synthetic $M^{(k)}$ Fan-Out $k$")
    ax2.set_ylabel("Error / Exact Rate (%)")
    ax2.set_title("(b) Synthetic $M^{(k)}$ Bridge ($k{=}3\\dots 40$)")
    ax2.grid(linestyle=":", alpha=0.45)
    ax2.legend(loc="upper left", frameon=True, framealpha=0.94,
               edgecolor="#cccccc", borderpad=0.22, fontsize=6.3)

    topics = v3["encoders"]["primary_bge_large"]["per_topic_diagnostics"]
    lo_x, lo_y, mid_x, mid_y, hi_x, hi_y = [], [], [], [], [], []
    by_id = {}
    for t in topics:
        k = t["k_concepts"]
        sv, fm = t["single_vec_auroc"], t["follow_m_max_auroc"]
        by_id[t["topic_id"]] = (sv, fm, k)
        if k <= 5:
            lo_x.append(sv); lo_y.append(fm)
        elif k == 6:
            mid_x.append(sv); mid_y.append(fm)
        else:
            hi_x.append(sv); hi_y.append(fm)

    ax3.plot([0.70, 1.00], [0.70, 1.00], "--", color="#888888", lw=0.85, zorder=1)
    ax3.scatter(lo_x, lo_y, s=24, color="#2a9d8f", marker="o", edgecolor="white", lw=0.4,
                label="$k \\leq 5$ ($n{=}11$)", zorder=3)
    ax3.scatter(mid_x, mid_y, s=26, color="#7b3294", marker="^", edgecolor="white", lw=0.4,
                label="$k = 6$ ($n{=}2$)", zorder=3)
    ax3.scatter(hi_x, hi_y, s=32, color="#d62828", marker="D", edgecolor="white", lw=0.45,
                label="$k \\geq 7$ ($n{=}11$)", zorder=4)

    sv1, fm1, _ = by_id["CD011984"]
    ax3.annotate("CD011984 ($k{=}10$)\n+14.5 pp", xy=(sv1, fm1), xytext=(0.745, 0.935),
                 fontsize=6.3, color="#a01818", fontweight="bold",
                 arrowprops=dict(arrowstyle="->", color="#a01818", lw=0.7))
    sv2, fm2, _ = by_id["CD008691"]
    ax3.annotate("CD008691 ($k{=}12$)", xy=(sv2, fm2), xytext=(0.77, 0.745),
                 fontsize=6.3, color="#a01818",
                 arrowprops=dict(arrowstyle="->", color="#a01818", lw=0.7))

    ax3.set_xlim(0.70, 1.005)
    ax3.set_ylim(0.70, 1.005)
    ax3.set_xticks([0.70, 0.80, 0.90, 1.00])
    ax3.set_yticks([0.70, 0.80, 0.90, 1.00])
    ax3.set_xlabel("Single-Vec Qual. AUROC")
    ax3.set_ylabel("Follow$_m$-Max Qual. AUROC")
    ax3.set_title("(c) CLEF TAR Fan-Out AUROC (BGE-large)")
    ax3.grid(linestyle=":", alpha=0.45)
    ax3.legend(loc="lower right", frameon=True, framealpha=0.92, edgecolor="#cccccc", borderpad=0.22)

    save_fig(fig, out_dir, "fig3_theory_and_fanout")


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate Paper 1 v4 SIGIR figures.")
    parser.add_argument("--v3-evidence", required=True)
    parser.add_argument("--sprint-evidence", required=True)
    parser.add_argument("--jlp-certs", default=None, help="Optional johnson_lp_rational_certificates.json to plot all 64 points through k=300")
    parser.add_argument("--out-dir", required=True)
    args = parser.parse_args()

    configure_style()
    v3 = json.loads(Path(args.v3_evidence).read_text(encoding="utf-8"))
    sprint = json.loads(Path(args.sprint_evidence).read_text(encoding="utf-8"))
    jlp_certs = json.loads(Path(args.jlp_certs).read_text(encoding="utf-8")) if args.jlp_certs else None
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    make_fig0_theory_geometry(out_dir)
    make_fig1(v3, sprint, out_dir)
    make_fig2(v3, out_dir)
    make_fig3(v3, out_dir, jlp_certs=jlp_certs)
    print("Generated fig0_theory_geometry, fig1_cells_l123, fig2_pareto_sweeps, fig3_theory_and_fanout in", out_dir)


if __name__ == "__main__":
    main()
