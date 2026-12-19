# Status

## Goal
Safely integrate remote `T-161` (`scientific-review-and-submission-readiness-hardening`, `origin/main` `58964e22`) into current local `main` via an isolated clean Git worktree—preserving local `T-159`/`T-160` lifecycle advances, resolving all Git and semantic conflicts across shared contracts, backend services, `.ai/llm/**` prompts, and OpenAPI/manifest records, passing full repository verification, advancing `origin/main` through a history-preserving merge, and archiving `T-161`.

## Progress
- State: planned
- Current phase: Planned (deferred until after SIGIR 2027 Paper 1 abstract deadline `2027-01-14 AoE`)
- Next step: Run Phase 1 detailed planning (`task-plan`) after `2027-01-14 AoE` (or earlier when requested) to settle `VenueProfile`, negative-result confirmation, and prompt versioning before setting kickoff to `ready`
- Blocker: none

## Done when
- [ ] `origin/main` (`58964e22`) is merged with current `main` in an isolated clean worktree without force-pushing `origin/main` or disturbing the 50 pre-existing uncommitted files under `workloads/paper1-clef-tar-order-preservation/code-v3/`.
- [ ] All 16 Git merge conflicts (including the 2 deliberately deleted `f03be5c4` test files) and all 8 audited silent semantic hazards (including the `VenueProfile` / `venueProfileSchema` export collision, P1 approval-hash canonicalization, receipt omission guard, negative-result confirmation unification, prior-art caller wiring, submission approval evidence checks, prompt version identity drift, and OpenAPI/slot-manifest sync) are reconciled without regressing `T-159` or `T-160`.
- [ ] `pnpm typecheck`, `pnpm lint`, shared contract tests, affected backend unit tests (including truthful `R1`–`R8` scientific-review coverage), `pnpm llm:config:check`, slot-parameter manifest consistency, and `ctl-project-governance.mjs lint` pass on the integrated tree.
- [ ] The verified history-preserving merge lands on `origin/main` and `T-161` is archived via `project-hub-maintain` with an accurate summary of inherited behavior, reconciled overlaps, and remaining persistence limitations.
