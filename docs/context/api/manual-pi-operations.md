# Manual Paper Implementation API index

The aggregate `openapi.yaml` documents preparation, scientific continuation and v2 execution.
The existing manual authoring routes below are not all represented there. This index locates their
runtime contracts; it does not define another payload format or imply an LLM proposal was produced.
Exact request schemas remain the shared exports registered by
[`paper-implementation-routes.ts`](../../../apps/backend/src/routes/paper-implementation-routes.ts).

Verified against deployed candidate `6770c412`; these route registrations and the four shared
contract files are identical in the repository checkpoint that adds this index. All paths below
are relative to `/paper-implementation/projects/{implementation_project_id}`. The caller must name
the existing project and exact owner IDs, rather than select the latest row implicitly.

| Operation | Relative path | Request contract / owner |
|---|---|---|
| Create a Motive draft | `POST /core-motives/drafts` | `createCoreMotiveDraftRequestSchema` |
| Admit its version | `POST /core-motives/{motive_id}/versions/{core_motive_version_id}/admit` | `admitCoreMotiveVersionRequestSchema` |
| Read Motives / one identity / versions | `GET /core-motives`, `GET /core-motives/{motive_id}`, `GET /core-motives/{motive_id}/versions` | Motive identities/versions; the identity GET does not include assertion bodies |
| Create / list Evidence Boards | `POST /motive-evidence-boards`, `GET /motive-evidence-boards` | `createMotiveEvidenceBoardVersionRequestSchema` / board versions |
| Create a trace manifest | `POST /trace-manifests` | `createTraceManifestRequestSchema`; target ref and typed lineage |
| Read trace manifests | `GET /trace-manifests`, `GET /trace-manifests/{trace_manifest_id}` | `TraceManifest`; inspect integrity and trace_status |
| Create a Cycle draft | `POST /validation-cycles/drafts` | `createValidationCycleDraftRequestSchema`; target, frame, context, criteria and budget |
| Admit that Cycle | `POST /validation-cycles/{validation_cycle_id}/admit` | `admitValidationCycleRequestSchema`; exact complete trace and actual confirmation provenance |
| Read Cycles | `GET /validation-cycles`, `GET /validation-cycles/{validation_cycle_id}` | `ValidationCycle`; lifecycle/execution/confirmation are different fields |
| Record / list Human confirmations | `POST /human-confirmations`, `GET /human-confirmations` | `createHumanConfirmationRecordRequestSchema` / confirmation records |

Shared contract sources:

- [Motive and Board contracts](../../../packages/shared/src/research-lifecycle/paper-implementation-motive-contracts.ts)
- [Trace contracts](../../../packages/shared/src/research-lifecycle/paper-implementation-trace-contracts.ts)
- [Cycle contracts](../../../packages/shared/src/research-lifecycle/paper-implementation-validation-contracts.ts)
- [HumanConfirmation contracts](../../../packages/shared/src/research-lifecycle/paper-implementation-human-confirmation-contracts.ts)

## Authority and recovery

Manual drafts prepared by Codex use truthful `created_by=llm`. A technical admission with
`confirmation_level=not_required` does not establish Human acceptance. Record Human fields only
for the actual decision or explicit delegated operation the user authorized; task-closure authority
does not preaccept unknown scientific conclusions.

The manual draft/trace/confirmation routes do not expose a common business idempotency key. Send a
logical create once, keep its response, and read the owner/list to recover after a lost response.
Do not blindly resend a create with a new generated ID. Successful Cycle draft and trace creation
return 201; Cycle admission returns 200. A 200 admission is not a failed create to retry.

Preparation uses the separately documented preview/accept/receipt API in `openapi.yaml` and
[`paper-implementation-experiment-preparation-contracts.ts`](../../../packages/shared/src/research-lifecycle/paper-implementation-experiment-preparation-contracts.ts).
Before a new acceptance, its HumanConfirmation must be active, unconsumed,
scope=`work_order_admission`, and bind both:

- targets: exact Cycle and `experiment_preparation_preview:{preview_hash}`;
- reviewed sources: that preview hash and `experiment_preparation_source:{cycle_id}` with its
  exact source hash.

Acceptance atomically consumes the confirmation. Its stable business key, unchanged intent/hash
and existing receipt recover partial or completed work. An identical completed command remains
replayable with continuity off; a new command or pending recovery needs enabled continuity and
the paired durable admission/asset-authoring dependencies. Neither acceptance nor `prepare_only`
grants HF or LLM spending authority.

Receipt/revision-history reads expose owner IDs, hashes and cell counts, not a complete per-asset
content/readiness API. Use the native Run/source/validation lineage where available and state any
unexposed trace limit. Do not substitute direct business-database reads or a freeze/authoring write
as a read probe. Real Attempts also have separate control semantics: the Pack B Attempt GET/control
surface and workflow-simulation-status reject real-provider scopes. Use PI experiment lineage
for native progress; authenticated cancel uses `real-provider-cancel` under its existing capability.
