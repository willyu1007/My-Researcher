# Manual Paper Implementation API index

The aggregate `openapi.yaml` documents preparation, scientific continuation and v2 execution.
The existing manual authoring routes below are not all represented there. This index locates their
runtime contracts; it does not define another payload format or imply an LLM proposal was produced.
Exact request schemas remain the shared exports registered by
[`paper-implementation-routes.ts`](../../../apps/backend/src/routes/paper-implementation-routes.ts).

Verified against deployed candidate `edb71bee`; indexed registrations match main, and the six
actual downstream requests validate against both source sets. Main additionally permits optional
N7 Claim-boundary fields; that additive contract is not deployed by this candidate. All paths below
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
| Evaluate a trace gate | `POST /trace-gates/evaluate` | `evaluateTraceGateRequestSchema`; preserve the exact target and gate result |
| Create / list Claim trace packets | `POST /claim-trace-packets`, `GET /claim-trace-packets` | `createClaimTracePacketRequestSchema` |
| Create / read Claims | `POST /claim-candidates`, `GET /claim-candidates/{claim_candidate_id}` | `createClaimCandidateRequestSchema`; exact Packet/trace and native strength |
| Create / read Dossiers | `POST /implementation-dossiers`, `GET /implementation-dossiers/{dossier_id}` | `createImplementationDossierRequestSchema`; ready-only writing boundary |
| Create fixed writing projection | `POST /implementation-dossiers/{dossier_id}/writing-entry-packets` | `createWritingEntryPacketRequestSchema`; `hf-ag-news-fixed-writing@v1`, no caller-authored numeric rows |
| Read fixed packet / delivery | `GET /writing-entry-packets/{writing_entry_packet_id}`, `GET /writing-entry-packets/{writing_entry_packet_id}/delivery?format=json\|csv` | Persisted immutable packet and schema/hash-validated scientific snapshot |

Shared contract sources:

- [Motive and Board contracts](../../../packages/shared/src/research-lifecycle/paper-implementation-motive-contracts.ts)
- [Trace contracts](../../../packages/shared/src/research-lifecycle/paper-implementation-trace-contracts.ts)
- [Cycle contracts](../../../packages/shared/src/research-lifecycle/paper-implementation-validation-contracts.ts)
- [HumanConfirmation contracts](../../../packages/shared/src/research-lifecycle/paper-implementation-human-confirmation-contracts.ts)
- [Claim, Dossier and writing command contracts](../../../packages/shared/src/research-lifecycle/paper-implementation-result-claim-dossier-contracts.ts)
- [Scientific writing snapshot / delivery contracts](../../../packages/shared/src/research-lifecycle/paper-implementation-writing-delivery-contracts.ts)

## Authority and recovery

Manual drafts prepared by Codex use truthful `created_by=llm`. A technical admission with
`confirmation_level=not_required` does not establish Human acceptance. Record Human fields only
for the actual decision or explicit delegated operation the user authorized; task-closure authority
does not preaccept unknown scientific conclusions.

Native Claim strengths are `tentative`, `moderate`, `strong`; natural-language “weak” maps to
`tentative`, not a new enum. A tentative Claim still needs its original trace and an applicable
accepted conclusion. Preserve warnings, prohibited overclaims and failure-accounting limitations
through Dossier; separate engineering failure references do not rewrite model accounting flags.

The manual draft/trace/confirmation routes do not expose a common business idempotency key. Send a
logical create once, keep its response, and read the owner/list to recover after a lost response.
Do not blindly resend a create with a new generated ID. Successful Cycle draft and trace creation
return 201; Cycle admission returns 200. A 200 admission is not a failed create to retry.

Preparation uses the separately documented preview/accept/receipt API in `openapi.yaml` and
[`paper-implementation-experiment-preparation-contracts.ts`](../../../packages/shared/src/research-lifecycle/paper-implementation-experiment-preparation-contracts.ts).
For the [Paper 2 development replay](../../../workloads/paper2-musique-cycle1-audit/prepare-v2/README.md),
`paper2-musique-cycle1-audit@v2` requires `prepare_only`, `local-cpu` and a `preparation_replay`
source containing the original `preparation_id` and `preview_hash`. The current V1 receipt must
match the project, cycle, branch, pinned source and assertion list. The replay preserves the
scientific question and changes the objective. Its descriptive count authorizes no evaluation.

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

Fixed scientific writing reads select the stored packet, not the current head. Numeric rows come
from sealed observations and the validated comparison fact, with the original accepted preview,
preparation binding and source manifests. The saved `result-manifest://sha256:…` locator is a
content-hash reference; raw HF commit/path/readback evidence is separate operational audit. Do not
promise raw download URLs or independent per-asset body/readiness reads in this payload. Exact
completed writing/interpretation replays reuse their owners with continuity off; a new projection
or interpretation requires its existing enabled/currentness/acceptance gates. Execution
authorization GET is separately flag-gated and returns 409 when that capability is disabled.

HF collection always seals applicable source manifests through its original owner,even when new
scientific Result/validation intake is disabled. Diagnostic scopes remain non-scientific. Disabling
that validation flag must preserve the ability to interpret already collected scientific output.
