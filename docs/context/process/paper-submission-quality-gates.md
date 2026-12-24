# Paper Pre-Submission Quality Gates & Anti-Pattern Registry

This maintained process reference records durable engineering and writing standards distilled from Paper 1 (`SIGIR 2027`) multi-agent pre-submission audits so Paper 2, Paper 3, and subsequent research deliverables enforce them by default. The executable agent checklist lives in `.agents/skills/paper-pre-submission-audit/SKILL.md`.

## 1. Recurring Failure Classes & Mandatory Controls

| Failure Class | Concrete Historical Failure | Mandatory Control |
|---|---|---|
| **IEEE-754 tie-break & double-rounding** | Float-sum ties drifted across summation order; `-27.9487%` double-rounded from `-27.95` to `-28.0 pp`. | Use exact integer-hit sums + depth sums for grid ties; compute all deltas/CIs before `Decimal ROUND_HALF_UP`. |
| **Artifact replay breakage on new rows** | Adding 8 V14 `.tex` row files into `tables/rows/` caused `replay.py`'s strict 39-file set check to raise `ValueError`. | Execute `replay.py` end-to-end inside a temp directory against BOTH full and lean ZIPs before sealing. |
| **Orphaned tables & broken sidecar paths** | Promised `v11_windtunnel_u20.tex` was omitted from appendix; cited `v11_phase2_supplemental_sidecar.json` was missing from ZIPs; stale `Figure 2` ref in proof note. | Assert every promised supplement table is `\inputrows`'d (append new tables at end to preserve `S#` numbering) and every cited file exists in ZIP manifests. |
| **Protocol & missing-key under-disclosure** | WANDS omitted secondary tie-break key (affecting `108/123` queries); STaRK Price had `40.7%` target slots from invalid-price ID fallback; `S20 K=20` retained `K=10` cohorts; Fair21 caption claimed uncalibrated CC/RRF used Platt probs. | Disclose complete lexicographic keys, quantify missing-key target-slot share, state cohort-retention exceptions, and separate uncalibrated outer-fold tuning from inner-fold Platt consumers. |
| **Mathematical precision & scope slippage** | Formal $O_L(\pi)=S_L\cap P_q$ omitted $\mathrm{TopK}_c$ truncation; $\mu_d > K-1$ conflated with overestimation; $e^\alpha p_i\ll 1$ instead of $|(t-1)p_i|\ll 1$; promised `|P_q|>=K` conditioning discussion missing in proof note. | Audit every theorem hypothesis, formal equation, approximation condition, and cross-document proof promise line-by-line; explicitly separate formal theory, empirical diagnostics, and exploratory heuristics. |
| **Claim calibration & preregistration drift** | Upgrading `"match or exceed"` to `"outperform"`, hiding 4-decimal H3 direction (`0.6575 vs 0.6581`), omitting a preregistered depth CI or 4th Fair21 GBDT-5 CI, or claiming `E_log` threshold is derived from theory. | Keep preregistered phrasing verbatim; report all preregistered CIs; separate fixed-method OOF from blind selector transfer; note post-training threshold adaptation in Future Work. |
| **AI-ism, over-disclosure & numeric prose bloat** | Quadruple verbatim `"unsupported"`, defensive `"not Bayes-optimal"`, `DEV-1`/`DEV-2` & `float32`/batch-size prose, `wind tunnel` / `Stage 1.5` jargon, 34-number slash chains in §5, undefined acronyms (`R_{90/10}`, `OOF`, `TMM`, `DiD`, `WN/HQ`, `\rho_q`). | Lead prose with mechanisms, move routine precision/batching to artifact docs, purge draft jargon, define every symbol/acronym on first use, and use math minus signs in tables. |

## 2. Standard 4-Gate Release Verification

Every conference paper release bundle must pass four automated gates prior to submission:
1. **Integrity Manifests**: `SHA256SUMS` and `DELIVERABLES.sha256` 100% verified.
2. **Disposable Byte-Identical Build**: Extract source ZIP to a clean temp dir with pinned class files and `SOURCE_DATE_EPOCH`, compile via `latexmk`, assert `0` LaTeX/BibTeX warnings, `0` Overfull boxes, exact page limits, and `cmp -s` byte identity against released PDFs.
3. **PDF & Archive Hygiene Audit**: Embedded fonts, zero encryption/forms/JS, zero PII/local paths/internal task IDs/raw entity IDs across text, metadata, XMP streams, and ZIP contents; public reviewer artifact `< 10 MB` with zero redistributed restricted labels.
4. **End-to-End Replay Execution**: Run `replay.py` and core verifiers against unpacked full and lean release archives in disposable directories with assertions enabled (`python3 -B`).
