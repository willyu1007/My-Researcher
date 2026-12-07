#!/usr/bin/env python3
"""Generate publication-grade vector PDF & 300-DPI PNG figures for Paper 1 v3 (SIGIR)."""
import argparse
import json
from pathlib import Path
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from mpl_toolkits.axes_grid1.inset_locator import inset_axes


def configure_style() -> None:
    plt.rcParams.update({
        "font.family": "serif",
        "font.serif": ["Times New Roman", "Times", "DejaVu Serif"],
        "mathtext.fontset": "stix",
        "font.size": 8.5,
        "axes.titlesize": 9.2,
        "axes.labelsize": 8.5,
        "xtick.labelsize": 7.8,
        "ytick.labelsize": 7.8,
        "legend.fontsize": 7.3,
        "axes.spines.top": False,
        "axes.spines.right": False,
        "axes.linewidth": 0.75,
        "pdf.fonttype": 42,
        "ps.fonttype": 42,
    })


def save_fig(fig: plt.Figure, out_dir: Path, stem: str) -> None:
    fig.savefig(out_dir / f"{stem}.pdf", bbox_inches="tight", pad_inches=0.04)
    fig.savefig(out_dir / f"{stem}.png", dpi=300, bbox_inches="tight", pad_inches=0.04)
    plt.close(fig)


def make_fig1(data: dict, out_dir: Path) -> None:
    """Fig 1: (a) Top-10 Exact Prefix Match across 3 encoders (C0..RRF + Oracle C5);
              (b) L1/L2/L3 + Human Conditional nDCG@10 on BGE-large."""
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(9.6, 3.15), gridspec_kw={"width_ratios": [1.18, 1.0]})
    fig.subplots_adjust(wspace=0.25)

    cell_keys = [
        ("C0_unfiltered_lam0", "C0\n($\\lambda{=}0$)"),
        ("C1_single_vec_additive", "C1\nSV Add"),
        ("C2_single_vec_hard_nested_loo", "C2\nSV Hard"),
        ("C3_follow_max_uncapped_lam020", "C3\nFM Unc"),
        ("C4_follow_max_capped_lam050", "C4\nFM Cap"),
        ("RRF_content_plus_pmax", "RRF\n(c+p)"),
        ("C5_exact_filter_oracle_ref", "C5*\nOracle"),
    ]
    enc_specs = [
        ("primary_bge_large", "BGE-large (1024d)", "#1f5a99"),
        ("control_bge_base", "BGE-base (768d)", "#2b8cbe"),
        ("control_gte_base", "GTE-base (768d, $\\times$-fam.)", "#7b3294"),
    ]

    x = np.arange(len(cell_keys), dtype=float)
    x[-1] += 0.35  # clean visual separation for deterministic Oracle Reference C5*
    w = 0.25

    for i, (ek, label, color) in enumerate(enc_specs):
        rates, err_lo, err_hi = [], [], []
        for ck, _ in cell_keys:
            cv = data["encoders"][ek]["cells"][ck]
            r = cv["l23_exact_rate"] * 100.0
            rates.append(r)
            ci = cv.get("l23_exact_wilson_ci_95")
            if ci is not None:
                err_lo.append(max(0.0, r - ci[0] * 100.0))
                err_hi.append(max(0.0, ci[1] * 100.0 - r))
            else:
                err_lo.append(0.0)
                err_hi.append(0.0)
        offs = x + (i - 1) * w
        bars = ax1.bar(
            offs, rates, width=w * 0.92, color=color, edgecolor="white", linewidth=0.4,
            label=label, zorder=3
        )
        # Wilson CIs only on evaluated methods (exclude deterministic Oracle C5*)
        ax1.errorbar(
            offs[:-1], rates[:-1], yerr=[err_lo[:-1], err_hi[:-1]],
            fmt="none", ecolor="#222222", elinewidth=0.75, capsize=1.8, capthick=0.7, zorder=4
        )
        # Compact value label for non-zero BGE-large / C5*
        for j, b in enumerate(bars):
            val = rates[j]
            if j == len(cell_keys) - 1 and i == 1:
                ax1.text(x[-1], 101.8, "100%\n(24/24)", ha="center", va="bottom",
                         fontsize=6.8, fontweight="bold", color="#111111")
            elif i == 0 and val > 0 and j < len(cell_keys) - 1:
                lbl_txt = f"{val:.1f}%"
                y_off = val + err_hi[j] + (4.2 if j == 0 else 2.0)
                ax1.text(offs[j], y_off, lbl_txt,
                         ha="center", va="bottom", fontsize=6.4, color=color, fontweight="bold")

    ax1.axvline(x[-2] + 0.67, color="#888888", linestyle="--", linewidth=0.8, zorder=2)
    ax1.set_xticks(x)
    ax1.set_xticklabels([lbl for _, lbl in cell_keys])
    ax1.set_ylim(0, 120)
    ax1.set_yticks([0, 20, 40, 60, 80, 100])
    ax1.set_ylabel("Top-10 Exact Prefix Match (%)")
    ax1.set_title("(a) Top-10 Exact Prefix Across 3 Encoders (Wilson 95% CI)")
    ax1.grid(axis="y", linestyle=":", alpha=0.45, zorder=0)
    ax1.legend(loc="upper left", frameon=True, framealpha=0.92, edgecolor="#cccccc", borderpad=0.35)

    # Panel (b): BGE-large L1/L2/L3 + Human cNDCG@10
    bge = data["encoders"]["primary_bge_large"]["cells"]
    l1 = [bge[ck]["l1_ret_mean"] * 100.0 for ck, _ in cell_keys]
    l2 = [bge[ck]["l2_illegal_mean"] * 100.0 for ck, _ in cell_keys]
    l3 = [bge[ck]["l3_inv_macro"] * 100.0 for ck, _ in cell_keys]
    hc = [bge[ck]["human_cond_ndcg10_mean"] * 100.0 for ck, _ in cell_keys]

    x2 = np.arange(len(cell_keys), dtype=float)
    x2[-1] += 0.28
    wb = 0.24
    ax2.bar(x2 - wb, l1, width=wb * 0.92, color="#2a9d8f", label="L1 Ret. (%)", zorder=3)
    ax2.bar(x2,      l2, width=wb * 0.92, color="#e76f51", label="L2 Illegal (%)", zorder=3)
    ax2.bar(x2 + wb, l3, width=wb * 0.92, color="#e9c46a", edgecolor="#9b7b18", linewidth=0.45,
            label="L3 Macro Inv. (%)", zorder=3)
    ax2.plot(x2, hc, color="#1d3557", marker="D", markersize=4.4, linewidth=1.35,
             linestyle="-", label="Human cNDCG@10 (%)", zorder=5)

    ax2.axvline(x2[-2] + 0.63, color="#888888", linestyle="--", linewidth=0.8, zorder=2)
    # Clean non-overlapping callouts on key L3 cliff with opaque pill backing
    ax2.annotate("L3: 25.6%", xy=(x2[3] + wb, l3[3] + 0.6), xytext=(x2[3] + 0.16, 48.0),
                 ha="center", fontsize=6.6, color="#8c5e00", fontweight="bold",
                 bbox=dict(boxstyle="round,pad=0.14", fc="white", ec="none", alpha=0.88),
                 arrowprops=dict(arrowstyle="->", color="#8c5e00", lw=0.75))
    ax2.annotate("3.2%\n(8.0x drop)", xy=(x2[4] + wb, l3[4] + 0.6), xytext=(x2[4] + 0.34, 21.0),
                 ha="center", fontsize=6.4, color="#8c5e00", fontweight="bold",
                 bbox=dict(boxstyle="round,pad=0.14", fc="white", ec="none", alpha=0.88),
                 arrowprops=dict(arrowstyle="->", color="#8c5e00", lw=0.75))

    ax2.set_xticks(x2)
    ax2.set_xticklabels([lbl for _, lbl in cell_keys])
    ax2.set_ylim(0, 120)
    ax2.set_yticks([0, 20, 40, 60, 80, 100])
    ax2.set_ylabel("Percentage / Score (%)")
    ax2.set_title("(b) L1/L2/L3 & Human Utility Decomposition (BGE-large)")
    ax2.grid(axis="y", linestyle=":", alpha=0.45, zorder=0)
    ax2.legend(loc="upper center", bbox_to_anchor=(0.48, 1.0), ncol=2, frameon=True,
               framealpha=0.95, edgecolor="#cccccc", borderpad=0.25, columnspacing=0.8,
               fontsize=6.9)

    save_fig(fig, out_dir, "fig1_cells_l123")


def make_fig2(data: dict, out_dir: Path) -> None:
    """Fig 2: (a) Additive lambda-sweep & (b) Hard-threshold theta-sweep on BGE-large."""
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(9.4, 3.05))
    fig.subplots_adjust(wspace=0.25)

    bge = data["encoders"]["primary_bge_large"]
    ls = bge["lambda_sweep"]
    lams = [r["lambda"] for r in ls]
    l1_ret = [r["l1_ret_mean"] * 100.0 for r in ls]
    l2_ill = [r["l2_illegal_mean"] * 100.0 for r in ls]
    l3_mac = [r["l3_inv_macro"] * 100.0 for r in ls]
    exact_l = [r["l23_exact_rate"] * 100.0 for r in ls]
    rbo_l = [r["rbo10_mean"] * 100.0 for r in ls]

    ax1.plot(lams, l1_ret, "-o", color="#2a9d8f", ms=4.2, lw=1.6, label="L1 Retention (%)")
    ax1.plot(lams, rbo_l, "--^", color="#457b9d", ms=3.8, lw=1.25, label="RBO@10 ($\\times 100$)")
    ax1.plot(lams, l3_mac, "-s", color="#d68c00", ms=4.0, lw=1.6, label="L3 Macro Inv. (%)")
    ax1.plot(lams, l2_ill, "-v", color="#e76f51", ms=4.0, lw=1.5, label="L2 Illegal (%)")
    ax1.plot(lams, exact_l, "-D", color="#1d3557", ms=4.4, lw=1.8, label="Exact Prefix (%)")

    # Place callout cleanly in whitespace ABOVE L2 and BELOW L3 without crossing curves
    ax1.annotate(
        "Immediate collapse at $\\lambda{=}0.05$:\nExact $41.7\\% \\to 0\\%$; L3 $\\to 12.0\\%$",
        xy=(0.06, 12.0), xytext=(0.45, 13.2),
        fontsize=6.8, color="#1d3557", fontweight="bold",
        bbox=dict(boxstyle="round,pad=0.25", fc="#f7f9fc", ec="#8da4bf", lw=0.65),
        arrowprops=dict(arrowstyle="->", color="#1d3557", lw=0.85),
    )
    ax1.set_xlim(-0.04, 1.56)
    ax1.set_ylim(-2, 104)
    ax1.set_yticks([0, 20, 40, 60, 80, 100])
    ax1.set_xlabel("Additive Fusion Weight $\\lambda$")
    ax1.set_ylabel("Metric Value (%)")
    ax1.set_title("(a) Additive Fusion $\\lambda$-Sweep (BGE-large)")
    ax1.grid(linestyle=":", alpha=0.45)
    ax1.legend(loc="upper right", frameon=True, framealpha=0.92, edgecolor="#cccccc", borderpad=0.3)

    ts = bge["tau_sweep"]
    taus = [r["tau"] for r in ts]
    t_surv = [r["l1_surv_mean"] * 100.0 for r in ts]
    t_ret = [r["l1_ret_mean"] * 100.0 for r in ts]
    t_l2 = [r["l2_illegal_mean"] * 100.0 for r in ts]
    t_unf = [r["unfilled_mean"] * 100.0 for r in ts]
    t_ex = [r["l23_exact_rate"] * 100.0 for r in ts]

    ax2.plot(taus, t_surv, "-o", color="#1b8a5a", ms=4.2, lw=1.6, label="L1 Survival (%)")
    ax2.plot(taus, t_ret, "--s", color="#2a9d8f", ms=3.8, lw=1.35, label="L1 Retention (%)")
    ax2.plot(taus, t_ex, "-D", color="#1d3557", ms=4.3, lw=1.8, label="Exact Prefix (L3$\\equiv 0\\%$)")
    ax2.plot(taus, t_l2, "-v", color="#e76f51", ms=4.0, lw=1.5, label="L2 Illegal (%)")
    ax2.plot(taus, t_unf, ":^", color="#7b3294", ms=4.0, lw=1.4, label="Unfilled Slots (%)")

    # Nested-LOO threshold band indicator
    ax2.axvspan(0.60, 0.75, color="#1d3557", alpha=0.09, zorder=1)
    ax2.axvline(0.6813, color="#1d3557", linestyle=":", linewidth=1.0, zorder=2)
    ax2.text(0.6813, 94.5, "Nested-LOO\n$\\bar{\\theta}{=}0.681$", ha="center", va="top",
             fontsize=6.6, color="#1d3557",
             bbox=dict(boxstyle="round,pad=0.18", fc="white", ec="#8da4bf", lw=0.55))

    ax2.set_xlim(0.07, 0.83)
    ax2.set_ylim(-2, 104)
    ax2.set_yticks([0, 20, 40, 60, 80, 100])
    ax2.set_xlabel("Hard Qualification Threshold $\\theta$")
    ax2.set_ylabel("Metric Value (%)")
    ax2.set_title("(b) Hard-Threshold $\\theta$-Sweep (L3 $\\equiv 0\\%$, BGE-large)")
    ax2.grid(linestyle=":", alpha=0.45)
    ax2.legend(loc="center left", bbox_to_anchor=(0.01, 0.62), ncol=2, frameon=True,
               framealpha=0.94, edgecolor="#cccccc", borderpad=0.25, columnspacing=0.7,
               fontsize=6.6)

    save_fig(fig, out_dir, "fig2_pareto_sweeps")


def make_fig3(data: dict, out_dir: Path) -> None:
    """Fig 3: 3-panel bridge connecting theory to empirical behavior:
       (a) Exact rational Johnson LP k=2..200 vs Theorem 2.3 lower bound (with exact k=18 hinge + inset);
       (b) Stratified synthetic M^(k) bridge k=3..40 (bilinear L3 explosion vs noisy plateau-cap L2 collapse);
       (c) CLEF TAR per-review AUROC scatter stratified by concept fan-out k."""
    fig, (ax1, ax2, ax3) = plt.subplots(1, 3, figsize=(10.2, 3.05))
    fig.subplots_adjust(wspace=0.29)

    # Panel (a): Exact Johnson LP k=2..200
    curve = data["johnson_lp"]["full_curve_2_to_200"]
    ks = np.array([r["k"] for r in curve], dtype=float)
    rhos = np.array([r["rho_half"] for r in curve], dtype=float)
    lbs = np.array([r["theorem23_lb"] for r in curve], dtype=float)
    ratios = np.array([r["rho_half_over_k"] for r in curve], dtype=float)

    ax1.plot(ks, rhos, "-", color="#1f5a99", lw=1.8, label="Exact LP $\\rho_{1/2}(k)$")
    ax1.plot(ks, lbs, "--", color="#d62828", lw=1.45, label="Thm. 2.3 LB $\\max(0, k/18{-}1)$")
    ax1.axvline(18, color="#888888", linestyle=":", lw=0.85)
    ax1.text(22, 2.3, "$k{=}18$", fontsize=6.7, color="#555555")
    ax1.set_xlim(0, 205)
    ax1.set_ylim(-0.4, 16.5)
    ax1.set_xlabel("Disjunction Fan-Out $k$")
    ax1.set_ylabel("Half-Optimal Width $\\rho_{1/2}(k)$")
    ax1.set_title("(a) Johnson $J(3k,k)$ Exact LP")
    ax1.grid(linestyle=":", alpha=0.45)
    ax1.legend(loc="lower right", frameon=True, framealpha=0.94, edgecolor="#cccccc",
               borderpad=0.25, fontsize=6.6)

    # Inset in upper-left empty whitespace with clear margin from main y-axis ticks
    ax_in = inset_axes(
        ax1, width="100%", height="100%",
        bbox_to_anchor=(0.17, 0.56, 0.44, 0.38), bbox_transform=ax1.transAxes,
        loc="lower left", borderpad=0,
    )
    ax_in.plot(ks, ratios, color="#1f5a99", lw=1.25)
    ax_in.axhline(1.0 / 18.0, color="#d62828", linestyle="--", lw=0.9)
    ax_in.set_xlim(0, 205)
    ax_in.set_ylim(0, 0.090)
    ax_in.set_xticks([0, 100, 200])
    ax_in.set_yticks([0.0, 0.056, 0.08])
    ax_in.tick_params(labelsize=6.0, pad=1.5)
    ax_in.set_title("$\\rho_{1/2}(k)/k$", fontsize=6.6, pad=2)
    ax_in.text(196, 0.068, "0.0759", ha="right", va="top", fontsize=5.9, color="#1f5a99", fontweight="bold")
    ax_in.grid(linestyle=":", alpha=0.35)

    # Panel (b): Stratified synthetic M^(k) bridge k=3..40
    syn = data["synthetic_kneser_bridge_k3_to_40"]
    sk = [r["k"] for r in syn]
    bilin_l3 = [r["bilinear_uncapped_l3_inv_macro"] * 100.0 for r in syn]
    noisy_l2 = [r["plateau_cap_noisy_sigma0.04_l2_illegal"] * 100.0 for r in syn]
    noisy_ex = [r["plateau_cap_noisy_sigma0.04_exact_rate"] * 100.0 for r in syn]

    ax2.plot(sk, bilin_l3, "-s", color="#d68c00", ms=4.2, lw=1.7, label="Uncapped Bilin. L3 Inv. (%)")
    ax2.plot(sk, noisy_l2, "-v", color="#e76f51", ms=4.3, lw=1.7, label="Noisy Cap ($\\sigma{=}0.04$) L2 (%)")
    ax2.plot(sk, noisy_ex, "--o", color="#1d3557", ms=3.8, lw=1.3, label="Noisy Cap Exact (%)")
    ax2.axvline(18, color="#888888", linestyle=":", lw=0.9)
    ax2.text(19.0, 24.0, "Non-vacuous\n$k > 18$", fontsize=6.5, color="#555555", va="center")
    ax2.set_xlim(1.5, 42)
    ax2.set_ylim(-2, 48)
    ax2.set_xlabel("Synthetic $M^{(k)}$ Fan-Out $k$")
    ax2.set_ylabel("Error / Exact Rate (%)")
    ax2.set_title("(b) Synthetic $M^{(k)}$ Bridge ($k{=}3\\dots 40$)")
    ax2.grid(linestyle=":", alpha=0.45)
    ax2.legend(loc="upper left", frameon=True, framealpha=0.94,
               edgecolor="#cccccc", borderpad=0.25, fontsize=6.6)

    # Panel (c): CLEF TAR per-review AUROC scatter (BGE-large)
    topics = data["encoders"]["primary_bge_large"]["per_topic_diagnostics"]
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

    ax3.plot([0.70, 1.00], [0.70, 1.00], "--", color="#888888", lw=0.9, zorder=1)
    ax3.scatter(lo_x, lo_y, s=26, color="#2a9d8f", marker="o", edgecolor="white", lw=0.4,
                label="$k \\leq 5$ ($n{=}11$)", zorder=3)
    ax3.scatter(mid_x, mid_y, s=28, color="#7b3294", marker="^", edgecolor="white", lw=0.4,
                label="$k = 6$ ($n{=}2$)", zorder=3)
    ax3.scatter(hi_x, hi_y, s=34, color="#d62828", marker="D", edgecolor="white", lw=0.45,
                label="$k \\geq 7$ ($n{=}11$)", zorder=4)

    sv1, fm1, _ = by_id["CD011984"]
    ax3.annotate("CD011984 ($k{=}10$)\n+14.5 pp", xy=(sv1, fm1), xytext=(0.745, 0.935),
                 fontsize=6.5, color="#a01818", fontweight="bold",
                 arrowprops=dict(arrowstyle="->", color="#a01818", lw=0.75))
    sv2, fm2, _ = by_id["CD008691"]
    ax3.annotate("CD008691 ($k{=}12$)", xy=(sv2, fm2), xytext=(0.77, 0.745),
                 fontsize=6.5, color="#a01818",
                 arrowprops=dict(arrowstyle="->", color="#a01818", lw=0.75))

    ax3.set_xlim(0.70, 1.005)
    ax3.set_ylim(0.70, 1.005)
    ax3.set_xticks([0.70, 0.80, 0.90, 1.00])
    ax3.set_yticks([0.70, 0.80, 0.90, 1.00])
    ax3.set_xlabel("Single-Vec Qual. AUROC")
    ax3.set_ylabel("Follow$_m$-Max Qual. AUROC")
    ax3.set_title("(c) CLEF TAR Fan-Out AUROC (BGE-large)")
    ax3.grid(linestyle=":", alpha=0.45)
    ax3.legend(loc="lower right", frameon=True, framealpha=0.92, edgecolor="#cccccc", borderpad=0.25)

    save_fig(fig, out_dir, "fig3_theory_and_fanout")


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate Paper 1 v3 SIGIR figures.")
    parser.add_argument(
        "--evidence",
        default="out/paper1_v3_evidence_complete.json",
    )
    parser.add_argument(
        "--out-dir",
        default="out/figures",
    )
    args = parser.parse_args()
    configure_style()
    data = json.loads(Path(args.evidence).read_text(encoding="utf-8"))
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    make_fig1(data, out_dir)
    make_fig2(data, out_dir)
    make_fig3(data, out_dir)
    print("Generated fig1_cells_l123, fig2_pareto_sweeps, fig3_theory_and_fanout in", out_dir)


if __name__ == "__main__":
    main()
