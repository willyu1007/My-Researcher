# Project context index

This directory contains maintained context, not a generated discovery registry.

- `api/openapi.yaml` — HTTP contract.
- `api/manual-pi-operations.md` — existing manual PI route index and recovery/authority boundaries;
  exact payload schemas remain in their registered shared contracts where aggregate OpenAPI coverage is partial.
- `db/schema.json` — compact database context snapshot.
- `env/` — environment contract, effective development projection, and integration notes.
- `glossary.json` — domain terminology.
- `architecture-principles.md` — standing cross-cutting constraints, including canonical lifecycle terminology and the project-wide diverge-before-converge rule for research-semantic decisions.
- `paper-implementation/` — maintained paper-implementation runtime manifests.
- `process/` — current process matrices, scenarios, calibration notes, and operational playbooks;
  `process/topic-selection-research-stages.md` owns the agreed research-stage principles and the
  paired node/prompt/gate rules and explicitly pending migration reviews; `process/topic-selection-workflow-matrix.md`
  remains the authority for currently implemented node classifications;
  `process/codex-assisted-operator.md` defines the current Codex-operated rehearsal boundary and
  the deferred product integration direction, while
  `process/codex-cli-execution-line.md` defines the product-driven `codex_cli` line, its deployment,
  MCP tool surface and live checks;
  `process/topic-selection-continuation-envelope.md` defines effect-bounded continuation to the
  next human research decision;
  `process/paper-submission-quality-gates.md` records the maintained pre-submission paper audit
  standards, recurring failure controls, and 4-gate release verification criteria (paired with
  `.agents/skills/paper-pre-submission-audit/SKILL.md`).
- `ui/` — current desktop UI alignment and surface-specific notes.

There is no repository-wide checksum registry. When a source contract changes, update the directly
affected context document and verify it through the source area's focused tests.
