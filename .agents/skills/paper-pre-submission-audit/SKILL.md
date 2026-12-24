---
name: paper-pre-submission-audit
description: >-
  Pre-submission quality audit, anti-AI-ism editing, numeric/mathematical parity checking,
  and artifact-replay verification for CS research papers (SIGIR, KDD, NeurIPS, ICML, ACL, WWW).
  Use before manuscript freeze, during major revisions, or when checking tables, proofs, claims,
  prose clarity, double-blind hygiene, and reproducibility packages.
---

# Paper Pre-Submission Quality & Audit Skill

Apply this 7-pillar checklist before freezing any conference manuscript, empirical supplement, mathematical proof note, or anonymous reproducibility bundle. Lessons are distilled directly from multi-reviewer pre-submission audits on real full-paper pipelines.

## Pillar 1 — Single-Source Numeric, Rounding & Tie-Breaking Parity
1. **No IEEE-754 tie-break drift**: When grid-tuning over queries with shared target denominator $h_q = K$, select best parameters by **exact integer target-hit sums -> exact integer depth sums -> minimum grid index**, never floating-point recall equality.
2. **No double-rounding**: Compute every difference, CI, ratio, and macro average from full-precision underlying arrays BEFORE display rounding (`Decimal(..., ROUND_HALF_UP)`), never by rounding already-rounded summary fields (e.g., `-27.9487%` -> `-27.9 pp`, not `-27.95 -> -28.0`).
3. **Table / Prose / Figure / Appendix parity**: Generate all table rows and figures from one frozen JSON/script layer; verify every prose figure, speedup ratio, method count, crossing point, and caption note against raw JSON outputs before finalizing.
4. **Precision honesty**: When rounded 3-decimal numbers obscure the sign/direction of a hypothesis test (e.g., `0.6575` vs `0.6581` both rounding to `0.658`), report 4 decimals inline or in the table caption.

## Pillar 2 — Mathematical Precision & Proof-Scope Hygiene
1. **Exact formal definitions**: Verify formal equations match operational prose (e.g., displayed top-$K$ output is $O_L(\pi)=\mathrm{TopK}_c(S_L(\pi)\cap P_q)$, distinct from untruncated survivors $S_L(\pi)\cap P_q$).
2. **Never conflate cutoff thresholds with estimation error**: Distinguish regions of a predicted statistic (e.g., $\mu_d > K-1$) from systematic overprediction; state exact smallness/asymptotic conditions (e.g., $|(t-1)p_i|\ll 1$ rather than $e^\alpha p_i\ll 1$, and one-sided compression vs two-sided saturation).
3. **Separate three epistemic layers explicitly**:
   - **(i) Formal Theory** (theorems with exact hypotheses and proofs),
   - **(ii) Empirical Diagnostics / Regularities** (observed cross-domain patterns), and
   - **(iii) Exploratory Engineering Policies** (heuristic thresholds such as $\tau=0.85$ that are NOT mathematically derived from theorems; note post-training / adaptive threshold calibration in Future Work).
4. **Zero theorem scope creep**: Never claim a closed-form theorem covers learned trees/LTR models or empirical recall-loss accounting unless proved; verify every cross-document pointer to the mathematical supplement actually delivers the promised derivation or counterexample (e.g., qualification conditioning $|P_q|\ge K$).

## Pillar 3 — Pre-Registration & Experimental Protocol Honesty
1. **Fail-closed prospective sealing**: Freeze `PROTOCOL_SHA256.json` + falsifiable predictions strictly BEFORE blind scoring (`scores_npz_exists == False` asserted programmatically).
2. **Verbatim hypothesis wording**: Never silently upgrade a preregistered hypothesis after seeing results (e.g., `"match or exceed"` must stay `"match or exceed"`, never rewritten as `"outperform"`). Report every preregistered sub-component CI (both recall AND depth CIs if preregistered), including non-significant or refuting outcomes honestly.
3. **Complete ordering & split reproducibility**: Disclose full lexicographic primary orders (all secondary/tertiary tie-break keys), exact pre-qualification split sorting, missing-key fallback impact (e.g., fraction of target slots governed by fallback ID order), and cohort-retention exceptions (e.g., $K=20$ sensitivity retaining the $K=10$-qualified cohort with $h_q=\min(K,|P_q|)$).
4. **Zero protocol conflation**: Clearly separate pooled-dev transfer tuning from OOF development sweeps; never claim uncalibrated fusion baselines consume Platt probabilities; distinguish fixed-method OOF contrasts from independent blind selector evaluation in Table headers and captions.

## Pillar 4 — Mature Academic Writing (Anti-AI-ism & Anti-Over-Disclosure)
1. **Eliminate self-defeating defensive hedging**: Remove repetitive apologetic disclaimers (`"approximates ... not Bayes-optimal"`, verbatim quadruple repetition of `"unsupported"`, over-repeating `"exploratory"` in every paragraph, or unprompted rebuttal-style legalism inside ablation prose). State scope limits once, clearly, and confidently.
2. **Ban trivial implementation over-disclosure in manuscript prose**: Keep model ID/revision, posterior clipping, and evaluation rules in the paper/appendix; move batch sizes, `float32`/`float64` storage notes, internal `DEV-1`/`DEV-2` logs, and abandoned timing runs into artifact documentation.
3. **Purge draft jargon & informalisms**: Remove colloquial metaphors (`wind tunnel`, `blowup`), fractional/internal stage labels (`Stage 1.5`), internal iteration tags (`V11`, `V14`), shorthand (`w/`), and FAQ-style subheadings (`Why not deploy X?`).
4. **Mechanisms over numeric walls in §5**: Never transcribe entire tables into slash-separated prose chains (`0.661/0.664 vs 0.664/0.668`). Lead each paragraph with the *mechanism*, state 1–2 headline effects with CIs, and let tables carry the full matrix.

## Pillar 5 — Abstract, Symbols, Figures & Typography
1. **Abstract structure**: Open broadly across the target problem class (never narrow to one application domain), cover all key regimes/findings so every pronoun (`"these policies"`) has a clear antecedent, use consistent units (`percentage points`), and make contributions unmistakable.
2. **Define before first use**: Expand every acronym (`AUROC`, `OOF`, `TMM`, `DAT`, `GBDT`, `DiD`, `P90`, `C@30`) and define every symbol ($\rho_q$, $\hat{\rho}_q$, $\hat{M}_q$, $R_{90/10}$, `Macro-5/6`) at or before its first appearance. Avoid reusing one symbol for two meanings (e.g., $H=|P_q|$ vs $H=|S_L\cap T_q|$).
3. **Self-contained captions & clean LaTeX math**: Explain every shaded band, legend label, column header, and footnote dagger (`^\dagger`) directly in the caption; avoid double-normalizing axis/legend labels (e.g., `/ K` on already-normalized fractions); use math minus signs (`$-58.2$`) instead of bare hyphens in tables.

## Pillar 6 — Cross-Document, Citation & Reproducibility Gates
1. **Zero orphaned tables or broken pointers**: Verify every promised supplement table is actually `\inputrows`'d without silently shifting hardcoded `Table S#` citations; verify every archived JSON/script filename cited in prose exists at that exact path inside the release ZIPs; check all BibTeX page ranges and cite every dataset used experimentally.
2. **Execute the actual replay script**: Run `replay.py` end-to-end on BOTH the unpacked full supplement ZIP and the lean public artifacts ZIP (never trust static inspection—adding new rows can break strict filename-set assertions in `replay.py`).
3. **Deterministic disposable build & double-blind scan**: Rebuild all PDFs from the source ZIP in a disposable directory with pinned class files and `SOURCE_DATE_EPOCH`, asserting `cmp -s` byte identity, exact page limits (`0` LaTeX/BibTeX warnings, `0` Overfull boxes), embedded fonts, and zero PII / local paths / internal task IDs / raw entity IDs across text, PDF metadata, XMP streams, and ZIP members.

## Pillar 7 — Multi-Perspective Verification Workflow
1. Run one disjoint 3-angle read-only audit before sealing:
   - **Angle A**: Numeric/JSON parity + mathematical rigor + artifact replay verification.
   - **Angle B**: Claim calibration + theorem scope + cross-document/proof coherence.
   - **Angle C**: Senior PC readability + anti-AI-ism + figure/table/symbol clarity.
2. Independently verify every finding against actual code, NPZs, and JSONs; fix all verified P0/P1 defects in a single surgical batch; re-run all deterministic gates and visually inspect modified pages/figures before release.
