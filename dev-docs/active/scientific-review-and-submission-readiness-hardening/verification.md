# Verification

## Evidence

| Claim / reference | Check / procedure | Latest result | Baseline / source | Evidence / limitation |
|---|---|---|---|---|
| Repository governance baseline clean before opening task | `git status --short` and `node .ai/scripts/ctl-project-governance.mjs lint` | passed | `main` working tree on macOS (`2026-12-16`) | Clean worktree and `[ok] Lint passed.` prior to task allocation |

## Outstanding verification

- `V-CONTRACTS`: Shared and backend TypeScript compilation (`pnpm typecheck`) proving `VenueProfile`, `ScientificReviewFinding`, and artifact-bound release-review contracts compile cleanly across `packages/shared` and `apps/backend`; condition: after Phase 1 contract changes; owner: this task.
- `V-GATES`: Backend unit/integration tests proving non-bypassable P1 review receipts, negative-result confirmation gating, and PDF-hash / page-limit / license invalidation in `paper-implementation` and `paper-project` services; condition: after Phase 1 gate wiring; owner: this task.
- `V-LLM-CONFIG`: `pnpm llm:config:check` and prompt-slot manifest consistency checks proving all updated `.ai/llm/**` prompts, `config.json` versions, and `slot-parameter-manifest.json` entries stay aligned; condition: after Phase 2 prompt updates; owner: this task.
- `V-FIXTURES-R1-R8`: End-to-end automated fixture suite covering `R1` (PMID proxy claim narrowing), `R2` (metadata negative control allowance), `R3` (missing over-fetching baseline obligation), `R4` (pure-theory baseline exemption), `R5` (external-only central proof block), `R6` (motivated computer-assisted certificate allowance), `R7` (cross-community DB/IR search coverage obligation), and `R8` (post-approval PDF hash or >9-page invalidation); condition: after Phases 1–3; owner: this task.

## Deployment changes

- None
