# T-162 paper1-v11-prefix-survival-multi-domain-redesign — summary

## Goal and outcome

Redesigned Paper 1 (SIGIR 2027 Full Papers, *Search and Ranking* track; external workspace
`/Users/yurui/Desktop/phd-compositional-evidence/paper1/`) from a diagnostic boundary paper
(`V10.1`) into a problem-driven, constructive Stage-1.5 candidate-selection paper (`V11`) for
order-preserving semantic eligibility retrieval under a prescribed primary ordering and bounded
verification budget `L`.

Completed on `2026-12-17` (commits `10e270a7`, `cea0bad4`, `e3cf9448`; `M-000` / `F-000`). The
active `manuscript/` and `anonymous-supplement/` tree was subsequently promoted and superseded by
`T-163` (`V12` / `V11-polished`, which retains `V11`'s confirmatory results intact). All `V11`
source, experiment, and verification artifacts remain preserved and read-only on disk.

## Delivered capability

- **Theory and constructive method**: Formalized the 3-tier order-preserving eligibility retrieval
  problem; proved `Linear`/`RRF` prefix crowd-out and dimension-free over-fetching relative-width
  lower bounds; introduced the zero-fusion-hyperparameter `Prefix-Survival` family (`Prefix-Poisson`
  and `Exact PB`, computed in log space) with expected target-count optimality and `L_min`–`Recall@L`
  bridge crediting Hua, Pei & Lin (VLDBJ 2011), plus two-sided `U20` utility analysis.
- **Pre-registered multi-domain evaluation** (`v11-experiments/protocol-v11.md`, SHA-256
  `5947fd8219c7db7903ab4d3dde842a23c8e4fdba67369187b70cb69d9ad1116b`;
  `pre_unblind_manifest.json`, `593e15b2847cd367ba3d5e6e2875398c8f7b947bad35cecedaf67e3c88ecc8fd`;
  `v11_confirmatory_results.json`, `a7c7bf91d0944b736128f407224d03b8508ab69824cb275dbe97a5c0aea885c8`;
  `v11_gpu_scores.tar.gz`, `672018b2f41eab85bd0de581fe820ad20bf707176751809962955c888056c4a5`):
  evaluated 12 main-table rows (10 comparators across 4 baseline paradigms plus 2 `Prefix-Survival`
  variants) and 20 supplementary ablations (`S1–S20`) under nested inner cross-fitting across
  biomedical `TREC-CT 2021 -> 2022` (50 topics, 35,394 pairs, 26,585 trials) and MIT-licensed
  non-medical `wayfair/WANDS` (`3b74dcf4ba29ab8ff3e6a50b5b09fc627cb882b5`, 240 raw dev / 240 raw
  test, `Qwen/Qwen3-Embedding-4B@5cf2132abc99`, passing non-circular `Stage-0` gates `WG1–WG3`),
  plus controlled `CLEF` and `TREC-COVID Rule B` wind tunnels.
- **Preserved `V11` deliverables** (under `paper1/`, verified via `evidence-v11/DELIVERABLES.sha256`
  and `SHA256SUMS`; lossless `V11` pre-`V12` snapshot stored by `T-163` in
  `archive/paper1-before-v12-20261218.zip`):
  - `paper1-source-v11.zip` (`59c4deb39ae30330c56932dcd0f17fbc90a7e43d492828e42d4129cb39a1111b`)
  - `anonymous-supplement-v11.zip` (`1fc776ad626d4e9b6fbc11de12fc8fb6f2afafdd56bc0b7f3c3aaacca9f5206d`)
  - `anonymous-artifacts-v11.zip` (`40d27ccb888c5ffabf1fd31690f623e04dfedbf21f26ac320475e55df61b2ba8`)
  - Historical `V11` compiled PDFs (archived in `paper1-before-v12-20261218.zip`): `paper1_sigir.pdf`
    (`22ba4c203545d5bc7ca6250acfe26079720cc0d29ad2a5270cbd5f50c62cc9ea`, 11 pp., `~8.80` body pp.),
    `theorem31_proof_note.pdf` (`ed1cc3c3df57ae0b09545300e91f5e56b9ca51449dceae1772a3881e57b60ec9`,
    24 pp.), `paper1_sigir_appendix.pdf`
    (`6ba8c99a9a6129ac24c5fb605cf7899b7cc9ddd34e93ee0e7ce0b7683e5c7d24`, 22 pp.).
  - Lossless pre-redesign `V10.1` backup: `archive/paper1-before-v11-20261217.zip`
    (`3c1194548cc800ac39ae43e9dc374028c001697954fc8816fd03ef03b3cc6950`).

## Decisions that still constrain behavior and maintenance

- **G1-A isolation with Paper 2 (`P516` Anchor A / `T-160`)**: `TREC-CT 2022` Stage-1.5 sharing keeps
  `paper1/pilot-trec-ct/` and sibling `../paper2/` strictly read-only. Never log or export `2022`
  `A21`, topical `top-50`, clause-level outputs, or raw trial text from Paper 1 runners, and do not
  reuse `pilot-trec-ct/run_trec_ct_remote.py`. Sync Paper 2's overlap-note lines (which recorded
  `TREC-CT` as absent from Paper 1 prior to `V11`) only when the researcher explicitly requests it.
- **Immutability of `V11` seals and sidecar**: Keep `evidence-v11/`, `*-v11*.zip`,
  `v11-experiments/`, `archive/paper1-before-v11-20261217.zip`, and `paper-order-preserving-fusion/`
  (untouched `V10` local checkout referenced by `DELIVERABLES.sha256`, `SHA256SUMS` digest
  `a30f5301ad4ede589cb55cebed4053485f914a01baac1e81aba9e234305fcd9d`) read-only. Do **not** re-run
  `v11-experiments/verify_phase2_audit_sidecar.py` in place, as it overwrites `created_utc` inside
  the sealed `v11_phase2_supplemental_sidecar.json`
  (`451c3e504dba55e6be4c9f4820aac68eb016a79e1d6e15eb9c3c7025a7050092`).
- **Score-only redistribution and numerical protocol**: Derived `.npz` score arrays carry no raw
  clinical text; encoding deviations `DEV-1` (single-session GPU `Stage-0 -> test` encoding with
  zero test-to-dev feedback) and `DEV-2` (`float32` `.npz` storage evaluated in `float64`) are part
  of the locked experimental record. Maintain the exact-count vs. random-denominator recall
  distinction and log-space Poisson-binomial / Poisson DP evaluation when extending `Prefix-Survival`.
- **Anonymous mirror publishing**: Never push directly from `paper1/paper-order-preserving-fusion/`;
  always unpack the public `anonymous-artifacts-*.zip` into a fresh temporary directory and push a
  single orphan commit under an anonymous identity.

## Relationships and follow-ups

- Derived from `T-155`; depends on `T-159`; sibling `T-160` (Paper 2, sharing `G1-A` isolation on
  `TREC-CT 2022`).
- Superseded in the active `manuscript/` and submission release by `T-163`
  (`paper1-v12-mps-layout-and-trec-ps`), which wraps `V11`'s frozen confirmatory results inside the
  `V11-polished` (`v12`) release and pushes the anonymous mirror.
- No changes were made to `My-Researcher` application code (`apps/`, `packages/`, `prisma/`,
  `.ai/llm/`).

## Deployment changes not yet confirmed

None. The external anonymous mirror was superseded by `V12` (`V11-polished`) and pushed under
`T-163`.

## Checks taken over

None.

## Known limitations

- `paper1/v11-experiments/` retains 5 pre-existing historical `.pyc` files from `2026-12-17`
  (outside the sealed artifact hashes) left untouched to preserve directory immutability; run
  verification helpers with `python3 -B`.
- Tracked on placeholder `M-000` / `F-000` rather than a product feature because Paper 1 is an
  external manuscript and experiment deliverable.
