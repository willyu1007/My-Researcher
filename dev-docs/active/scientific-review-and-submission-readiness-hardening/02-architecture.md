# Architecture

## Context and current state
- `My-Researcher` governs research workflows across `title-card` / `topic-selection`, `paper-implementation`, and `paper-project` (`docs/context/architecture-principles.md` `P-001`, `P-002`).
- Existing checkpoints and P1 reviews validate structural references and lexical overclaim terms, but allow (1) metadata or wind-tunnel surrogates to carry deployment-level claims without explicit proxy classification, (2) validation plans to omit cheap practitioner workarounds such as over-fetching plus post-filtering, (3) single-community prior-art queries to miss mathematically isomorphic formulations in adjacent communities, (4) central theorem claims to rely on external supplements or unmotivated computer-algebra constants under venue appendix bans, and (5) `paper-project` release review (`apps/backend/src/services/research-lifecycle-service.ts`) to approve release without binding to the reviewed PDF hash, page count, post-limit appendix rules, or dataset redistribution rights.

## Settled design and boundaries
- Reuse existing lifecycle owners rather than adding a new top-level review module (`P-001`, `R-002`):
  - **Deterministic validators** (`packages/shared`, `apps/backend/src/services`) own venue page/appendix compliance, PDF SHA-256 binding, dataset license compatibility with track genre, cross-community search-plan coverage rows, and non-bypassable P1 review receipt checks.
  - **Shipped LLM prompts** (`.ai/llm/topic-selection/prompts/**`, `.ai/llm/paper-implementation/prompts/**`) own advisory scientific critique across the five review dimensions, producing typed findings consumed by the domain gates.
- Two aggregate readiness levels remain distinct:
  - **Scientific readiness (`paper-implementation`)**: requires explicit disposition of proxy validity, cheapest credible baseline obligations, material counter-evidence, negative/inconclusive runs, and essential proof dependencies before `ready_for_writing`.
  - **Submission readiness (`paper-project`)**: binds release approval to the exact reviewed PDF SHA-256, versioned `VenueProfile`, non-reference page count, post-limit appendix check, proof-completeness status for central theorems, anonymous link verification, and dataset licensing manifest. Any change to the PDF hash or external venue-rule violation invalidates submission readiness.

## Interfaces and contracts
- **Shared module (`packages/shared/src/research-lifecycle/scientific-review-obligations-contracts.ts`)**:
  - `proxy_validity`: classifies operationalization (`direct_measurement | validated_proxy | controlled_surrogate | negative_control | unsupported_proxy`) and bounds permitted claim scope (`ClaimCandidateScientificReviewSchema`).
  - `baseline_adequacy`: records disposition (`included | falsified_regime | not_applicable_with_reason | open`) for the lowest-cost credible engineering alternative on claim candidates and dossiers.
  - `venue_alignment`: binds `VenueProfile` (`venue`, `year`, `track`, `contribution_style`, `max_nonreference_pages`, `appendix_after_limit_allowed`, `anonymous_submission`, `open_license_required`).
  - `proof_self_containedness`: conditionally triggered for theorem-backed central claims; checks in-paper proof completeness within `max_nonreference_pages` and derivation motivation for computer-assisted certificates (exempting claims disposed into `rejected_claim_refs`).
  - `prior_art_coverage`: requires formulation-level search queries spanning adjacent communities (`evaluateCrossCommunityPriorArtCoverage` in `topic-selection-research-checkpoint-service.ts`) before advancing evidence checkpoints when `require_cross_community_formulation_search` is active.
  - `SubmissionReadiness` & `evaluateSubmissionReadiness`: validates reviewed vs. current PDF SHA-256 parity, non-reference page cap, post-limit appendix policy, central proof self-containedness, anonymous artifact URL requirements, and dataset redistribution licenses (`dataset_licenses` or explicit `dataset_free_submission`).
- **Runtime & persistence notes**:
  - `paper-implementation-result-claim-dossier-service.ts` fails closed when `boundary_gate_result_id` or `readiness_gate_result_id` does not resolve to an admitted P1 gate receipt bound to the target trace manifest, or when negative primary comparison closures lack an active dossier-bound `dossier_negative_result_scope` human confirmation.
  - `research-lifecycle-service.ts` (`reviewReleaseGate`) clears `artifact_bundle.review_url` whenever a subsequent release review is rejected or invalidated (`422` `INVALID_SUBMISSION_READINESS`). `ReleaseReviewRecord` history is retained in `ResearchLifecycleRepository` memory without adding a Prisma table migration.
