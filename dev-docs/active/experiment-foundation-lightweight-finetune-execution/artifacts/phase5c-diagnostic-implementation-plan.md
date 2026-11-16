# Fixed CPU Diagnostic Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans inline. Keep implementation isolated from main and finish with one fresh whole-change review.

**Goal:** Add the accepted fixed CPU diagnostic preparation through the existing EF workflow, preserving the accepted AG News preparation bytes and all provider safeguards.

**Architecture:** A discriminated intent selects one of two fixed template directories in the existing mapper. The diagnostic protocol deliberately has no scientific_contract: the existing source service returns not_scientific, so deterministic diagnostic outputs cannot become science evidence. Native receipt/source gates, asset lifecycle, admission, provider transport and cost owners remain unchanged.

**Tech Stack:** TypeScript/shared JSON Schema, native node:test, Python standard library, existing PostgreSQL test harness.

**Spec:** [Accepted minimal scope](phase5c-diagnostic-template-proposal.md), user confirmation on 2026-11-16.

## Global Constraints

- Base exactly `8b47c17c6273042a32456cbae6a6bb2084c94494`; reuse the clean linked source worktree, switch to a dedicated T-154 branch. Runtime remains untouched.
- New template `hf-jobs-roundtrip-diagnostic@v1`, CPU only, 60–1,200 seconds, two fixed cells, max one Attempt/cell. No arbitrary command, fixture or code-path overrides.
- Preserve AG News template `c76186a7…`, accepted preview `60576ad1…`, source `b2b10278…`, semantic plan `b2269480…` and receipt compatibility.
- No UI, migration, new API/state machine/provider, source bypass, science validator/Gateway/Closure change or extra credential fallback.
- Offline implementation/review/commit/re-pin only; no deployment, flags/background, HF upload/envelope/Job or real LLM. HF $3 / LLM $1 and prior usage/reserve persist.

## Review Focus

- Persisted old receipts must remain readable and executable-source revalidation must select their own original template hash.
- Scientific intent with CPU, diagnostic intent with GPU/time overflow, unknown templates and extra command/fixture properties must fail validation.
- A restored/incomplete diagnostic preparation must use its own confirmation/source/graph, never the science receipt.
- Completion output must prove exact fixed input bytes and source binding without containing token/env values; cancelled workload must not upload a completion result.
- Diagnostic collection must return not_scientific through existing production code and must not generate a qualified AG News result or comparison.

### Task 1: Fixed diagnostic intent and native template

**Files:** shared `paper-implementation-experiment-preparation-contracts.ts`; backend `experiment-preparation-template.ts`, `experiment-preparation-materializer.ts`, `experiment-preparation-service.ts`; their existing fixture/template/route tests; diagnostic `authority/{data-policies,datasets,metric,benchmark,protocol,execution-bundle,work-order}.json`.

**Interfaces:** Preserve `ExperimentPreparationIntent` as the public union; export a specific AG News subtype for its existing fixture. `preparationTemplateHash(templateId = 'hf-ag-news-lora@v1')` selects fixed files; `preparationBundle(bindings, intent?)` retains old default. Asset selection/rendering and semantic graph select by intent. Service preview/resume/execution-source checks use that receipt's template; old limits/copy stay byte-identical.

- [x] Write schema rejection and diagnostic materializer tests first; assert fixed CPU/two cells, own asset identities, no scientific_contract and stable science hash/graph. Run and observe missing-feature failures.
- [x] Implement only the discriminated intent and fixed template selection. Diagnostic materials pin code repo/commit/image and policy; fixture manifests and dependency digest derive from maintained fixed files, not caller-supplied script parameters.
- [x] Run `node --test --import tsx src/services/experiment-preparation-template.unit.test.ts src/routes/experiment-preparation-routes.integration.test.ts` from backend. Expected: all pass, including six existing baseline tests.

### Task 2: Bounded workload and output/source qualification

**Files:** `workloads/hf-jobs-roundtrip-diagnostic/{entrypoint.py,requirements.lock,fixtures/fixture.txt,README.md}`; new focused backend diagnostic test; existing preparation relational test and source/provider fixtures where needed.

**Interfaces:** `entrypoint.py --cell-key=upload-roundtrip|cancel-wait` consumes only canonical source-binding JSON plus existing code/input/output env paths. Both pinned input copies must match the fixed fixture hash/size. Completion emits `result.json` with diagnostic audit data; cancel cell waits boundedly and exits unsuccessfully if not cancelled. No scientific_result observations, model/data fetch, token reads or uploader reimplementation.

- [x] Write failing workload subprocess tests for exact completion/source, tampered input, wrong cell/source and cancellation with no result. Implement standard-library workload and prove RED→GREEN.
- [x] Exercise the existing HF payload/collection/source preparation with controlled transport/readers: exact diagnostic source/own protocol returns `not_scientific`, cancelled cell stays cancelled, science protocol/source hashes stay unchanged. Extend native preparation relational recovery to diagnostic intent using the existing disposable database harness.
- [x] Run focused preparation/source/provider/cancel/dual-token tests, then shared/backend typechecks and applicable disposable PostgreSQL suite. Expected: no real network, no live DB writes, all relevant checks green. Recompute the actual frozen old preview offline from protected accepted input/context without reading secrets; compare original hashes exactly.

### Task 3: Contract pairing, review and candidate checkpoint

**Files:** `docs/context/api/openapi.yaml`; diagnostic README; T-154/T-156 owning records and evidence only.

**Interfaces:** OpenAPI `ExperimentPreparationIntent` equals the shared discriminated schema. Candidate comprises only this delta above 8b47c17c; no runtime export/switch in this authorization.

- [x] Regenerate only the shared schema's maintained OpenAPI component; run schema equality and strict-extra-property tests. Run the repository's appropriate shared/backend suites once after changes stabilize; retain meaningful focused checks, not duplicate smoke tests.
- [x] Perform one fresh whole-delta code review; verify and fix concrete in-scope findings. Record any limitation without broadening science/Closure semantics.
- [x] Commit verified code with `Task: T-154`, fix the exact candidate SHA, and synchronize task records separately. Preserve unrelated UI work. Report candidate, evidence, unchanged live baseline and the later concrete deployment/Human/upload prerequisites; stop.

Completed at isolated candidate 6770c412. Qualification and independently reproduced baseline exclusions are recorded in phase5c-diagnostic-offline-qualification.md; broad suites are not all green. The offline stopping point is reached, with no deployment/external effect.
