# Roadmap

## Scope and constraints

### In scope
- Reconciling and integrating the six remote `T-161` commits (`beef4a0d..58964e22` on `origin/main`) with local `main` (`4585452e` and subsequent non-conflicting commits) in an isolated clean Git worktree.
- Resolving the 16 Git conflicts across `.ai/project/*`, `.ai/llm/**`, `apps/backend/src/services/**`, and `packages/shared/src/research-lifecycle/paper-implementation-runtime-contracts.ts`, plus the 8 silent semantic hazards identified in the 31 auto-merged files.
- Reconciling the five scientific review obligations (`proxy_validity`, `baseline_adequacy`, `venue_alignment`, `proof_self_containedness`, `prior_art_coverage`) and `SubmissionReadiness` release gate with `T-159` content-bound review/confirmation rules and `T-160` writing/readiness checks.
- Regenerating derived hub views, slot-parameter manifest, and OpenAPI schema alignment; running full verification; landing a history-preserving merge onto `origin/main`; and archiving `T-161`.

### Out of scope
- Any modification to external Paper 1 deliverables (`/Users/yurui/Desktop/phd-compositional-evidence/paper1/`) or its SIGIR 2027 submission schedule.
- Migrating `ReleaseReviewRecord` audit history from in-memory `Map` storage to Prisma persistence (remains a deferred Idea unless promoted separately).
- Implementing new desktop UI panels or automatic PDF preflight extraction beyond `T-161`'s backend/contract scope.
- Modifying or committing the 50 pre-existing dirty files under `workloads/paper1-clef-tar-order-preservation/code-v3/`.

### Constraints and dependencies
- Sequencing: do not start code integration before Paper 1's SIGIR 2027 abstract deadline (`2027-01-14 AoE`; hard paper exploration freeze `2027-01-05`).
- Isolation: perform all Git merge and build/test work in a fresh linked `git worktree` so the main working tree's 50 dirty `workloads/` files stay untouched.
- Remote hygiene: never force-push `origin/main`; preserve backup branches `backup/local-main-20261219` and `backup/origin-main-t161-20261216`; avoid adding new commits onto old `origin/main` (`58964e22`) before integration completes.
- LLM & DB authorities: follow `.ai/llm/AGENTS.md` (regenerate `docs/context/paper-implementation/slot-parameter-manifest.json` via `node apps/backend/scripts/paper-implementation-slot-parameter-manifest-export.mjs --write` when prompt versions change) and keep `prisma/schema.prisma` unchanged unless persistence scope is explicitly expanded.

## Decision alignment

| Decision question | Options / tradeoffs | Current direction | Status | Owner / required confirmation | Closure evidence | Consequences |
|---|---|---|---|---|---|---|
| Project hub Feature placement | Map to existing `F-001` (`Research Lifecycle Governance Core`, matching `T-159` and remote `T-161`) vs. keep on `F-000` | Map to `F-001` | decided | User | User confirmed 2026-12-19 | Places integration under the owning lifecycle governance Feature |
| Git integration strategy | History-preserving merge PR in isolated worktree vs. cherry-pick `b6712236`/`384095e5` vs. archive-only PR on `origin/main` | History-preserving merge in isolated worktree | decided | User | User confirmed 2026-12-19 | Preserves both `main` and `origin/main` ancestries so future pushes fast-forward cleanly |
| `VenueProfile` / `venueProfileSchema` export collision | Namespace or unify `scientific-review-obligations-contracts.ts` vs. `paper-writing-contracts.ts` exports in `packages/shared/src/research-lifecycle/index.ts` | Reconcile into non-colliding canonical contract shapes during Phase 1 planning | open | Phase 1 planning | Type-safe shared contract design in `02-architecture.md` + `pnpm typecheck` | Prevents wildcard barrel re-export compile failure |
| Negative-result & receipt policy consolidation | Keep dual `negative_result_confirmation` and `dossier_export` paths vs. unify onto `T-159` source-bound confirmation and non-bypassable receipt enforcement | Unify onto single source-bound confirmation and close missing-ID receipt bypass | open | Phase 1 planning | Settled contract/service design + unit tests | Eliminates duplicate confirmation policies and approval-hash bypass |
| Prompt version reconciliation (`.ai/llm/**`) | Merge remote `T-161` obligations into current local prompt heads (`N6 v4`, `N8 v7`, local `P1 v5`, local Arena `v4`) as fresh prompt versions vs. revert local prompts | Preserve local heads and advance to fresh prompt versions with regenerated slot manifest | open | Phase 1 planning | `pnpm llm:config:check`, slot-manifest check, and workflow-harness tests | Avoids regressing `T-159`/`N7` behavior and pinned `N8 v7` tests |
| `ReleaseReviewRecord` persistence boundary | Retain `T-161` in-memory `Map` storage (and carry deferred Prisma Idea) vs. add Prisma migration now | Retain in-memory `Map` storage | decided | User | User confirmed 2026-12-19 | Keeps scope focused on branch reconciliation without DB migration risk |

### Assumptions

| Assumption | Risk if wrong | Validation |
|---|---|---|
| No additional commits are pushed to old `origin/main` (`58964e22`) from the `lian700` machine prior to Phase 1 | Additional divergence expands conflict surface | Confirm `git ls-remote origin refs/heads/main` matches `58964e22` at Phase 1 kickoff |
| Remote `T-161` capabilities remain desired on top of `T-159` and `T-160` | Unnecessary integration work if any obligation is already superseded | Re-audit `T-159` and `T-160` heads against `T-161` obligations at Phase 1 kickoff |

## Task relationships

| Task | Relationship from this task | Owned boundary / exchanged contract | Coordination condition |
|---|---|---|---|
| T-161 *(on `origin/main` `58964e22`)* | integrates-and-archives | Remote `T-161` supplies the five scientific review obligations, retrospective test suite, and `SubmissionReadiness` release gate | Keep `T-161` active until integrated verification passes, then archive `T-161` |
| T-159 | reconciles-with | `T-159` owns local content-bound P1 review receipts, packet hashes, and source-bound `dossier_export` negative-result confirmation | Preserve `T-159` invariants when merging `T-161` dossier/gate logic |
| T-160 | reconciles-with | `T-160` (`F-004`) owns `paper-writing-contracts.ts` (`VenueProfile`) and local LaTeX/page-budget/anonymity checks | Reconcile `VenueProfile` export collision and check `T-160` progress before merging |

## Implementation plan

### Phase 1 — Isolated worktree merge and semantic reconciliation
- Outcome: A clean linked worktree branched from current `main` has `origin/main` (`58964e22`) merged with all 16 Git conflicts and all 8 audited silent semantic hazards resolved across shared contracts, backend services, `.ai/llm/**` prompts, OpenAPI, slot-parameter manifest, and governance views.
- Approach: Create an isolated `git worktree`, run a history-preserving merge of `origin/main`, reconcile the conflicting contracts (`VenueProfile`, `paper-implementation-runtime-contracts.ts`), keep the `f03be5c4` deletion of the 2 legacy test files while migrating incremental `T-161` assertions into surviving suites, include `scientific_review` in P1 approval-hash canonicalization, close the receipt omission and submission-evidence gaps, wire production checkpoint callers for prior-art coverage, reconcile `.ai/llm/**` prompts to fresh versions and export the slot-parameter manifest, and regenerate `.ai/project/*` via governance tooling.
- Planned changes:
  1. Provision an isolated clean worktree from `main` and merge `origin/main` (`58964e22`) without modifying the main working tree.
  2. Reconcile shared contract exports, dossier/gate/lifecycle services, and production checkpoint callers for the five scientific review obligations and `SubmissionReadiness`.
  3. Reconcile `.ai/llm/**` prompts, export `slot-parameter-manifest.json`, update `docs/context/api/openapi.yaml`, migrate incremental assertions from the 2 deleted test suites, and reconcile `R8` test description vs. evidence.
  4. Regenerate `.ai/project/{registry.json,dashboard.md,feature-map.md}` using `ctl-project-governance.mjs` (preserving `T-161`'s deferred Idea and local feature mappings).
- Affected boundaries / entry points: `packages/shared/src/research-lifecycle/**`, `apps/backend/src/services/**`, `apps/backend/src/repositories/research-lifecycle-repository.ts`, `.ai/llm/{paper-implementation,topic-selection}/**`, `docs/context/{api/openapi.yaml,paper-implementation/slot-parameter-manifest.json,process/codex-assisted-operator.md}`, `.ai/project/**`.
- Dependencies: User opening approval, Phase 1 detailed planning (`kickoff: ready`), and post-SIGIR scheduling (`2027-01-14 AoE`).
- Exit criteria: Clean merged working tree in isolated worktree with zero unresolved conflicts, settled contract/prompt design reflected in `02-architecture.md`, and all build/type/config checks green.
- Verification: `integrated-typecheck-lint`, `llm-config-and-slot-manifest`, `shared-and-backend-suites`.
- Recovery: Discard or reset the isolated worktree without affecting the main working tree or backup branches `backup/local-main-20261219` and `backup/origin-main-t161-20261216`.

### Phase 2 — End-to-end verification, `origin/main` advance, and `T-161` archive (provisional)
- Outcome: Integrated branch passes full verification and review, lands on `origin/main` via a history-preserving merge, and archives `T-161` cleanly via `project-hub-maintain`.
- Approach: Run full static, contract, backend, retrospective (`R1`–`R8`), and governance checks; verify `T-160` compatibility; land the history-preserving merge on `origin/main`; archive `T-161` with an accurate summary of integrated behavior and remaining limitations; and verify clean worktree retirement.
- Planned changes:
  1. Execute full verification matrix and targeted code review over the reconciled diff.
  2. Advance `origin/main` via history-preserving merge (preserving both `main` and `origin/main` histories) and archive `T-161`.
- Affected boundaries / entry points: `origin/main`, `dev-docs/archive/scientific-review-and-submission-readiness-hardening/`, `.ai/project/**`.
- Dependencies: Phase 1 closure and explicit user authorization to push `origin/main` and archive `T-161`.
- Exit criteria: All outstanding verification items pass on the merged commit, `origin/main` includes both local `main` and `T-161` histories, and `T-161` is archived with clean `ctl-project-governance.mjs lint`.
- Verification: `scientific-review-retrospective-r1-r8`, `governance-and-origin-main-sync`.
- Recovery: Restore `origin/main` or local `main` from `backup/origin-main-t161-20261216` / `backup/local-main-20261219` if any post-merge regression is found before release.

## Kickoff gate

- Status: pending
- Authorized boundary: none
- [ ] Decisions: every user-owned choice that blocks implementation (Feature placement, merge strategy, `VenueProfile` / confirmation / prompt reconciliation, persistence boundary) is decided.
- [ ] Design: settled conflict-resolution design and unified contract interfaces are reflected in `02-architecture.md`.
- [ ] Route: the major route connects the current Goal to the completion contract, and Phase 1 is executable with concrete exit, verification, and recovery criteria.
- [ ] Verification: verification items needed for the proposed route are finalized in `verification.md`.

## Risks and recovery

| Risk | Detection | Mitigation | Recovery / rollback |
|---|---|---|---|
| Wildcard export clash (`VenueProfile` / `venueProfileSchema`) breaks shared package compilation | `pnpm typecheck` failure in `packages/shared` | Explicitly reconcile contract names/shapes before merging barrel exports | Revert shared export commit in isolated worktree and separate or unify the two schemas |
| Silent security/integrity bypass (`scientific_review` missing from P1 approval hash; receipt omission; duplicate negative confirmation) | Targeted unit tests for canonical hash mutation, omitted receipt ID, and confirmation consumption | Audit all 8 silent hazards explicitly during Phase 1 planning and add regression assertions | Block Phase 1 closeout until all hazard tests pass |
| Prompt version drift breaks `llm-config-loader`, slot-parameter manifest, or pinned `N8 v7` workflow-harness tests | `pnpm llm:config:check`, slot-manifest check, backend unit tests | Reconcile prompt bodies onto fresh version numbers and regenerate manifest via script | Restore local prompt heads in worktree and re-apply `T-161` clauses incrementally |
| Accidental mutation of the 50 dirty `workloads/` files or premature push to `origin/main` | `git status --short` in main worktree; remote ref check | Perform all merge work inside a fresh linked worktree; require explicit push authorization | Main worktree remains untouched; remote backups `backup/local-main-20261219` and `backup/origin-main-t161-20261216` preserve pre-merge states |

## Phase closeout

- Review: Scoped review of the reconciled merge diff (all 16 conflicts + 8 silent hazards) against `T-159`, `T-160`, and `.ai/llm/AGENTS.md` invariants.
- Record update: Update `01-status.md`, `02-architecture.md`, `verification.md`, and `.ai/project/*` via `ctl-project-governance.mjs sync --task T-164 --apply`.
- Checkpoint: Commit verified changes with `Task: T-164` trailer at each phase boundary; keep `T-161` active until integrated verification succeeds, then archive `T-161` in its own commit.
