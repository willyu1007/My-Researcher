# Architecture

## Context and current state
- T-136 closed the real scientific chain: PI WorkOrder → EF real PAI-DLC execution → source-bound scientific Result → EF validation → qualified-evidence relay → PI REU → ValidationCycle closure → ResultInterpretationPacket → Claim/Dossier. Its acceptance ran a CPU SciFact retrieval workload.
- Real-provider resource contracts carry only `cpu_cores` and `memory_mb` (`packages/shared/src/research-lifecycle/experiment-foundation-real-provider-v2-contracts.ts`); the `CreateJob` payload maps only CPU and memory (`apps/backend/src/services/experiment-foundation-v2-aliyun-create-job-payload-service.ts`).
- The real-provider adapter identity is the single literal `aliyun_pai_dlc_official_sdk@v1`.
- Paid execution is authorized per run by the `scientific-evidence-p5-*` services (~9.8k lines): exact package hash, authority snapshot, eligibility record, user-text hash, STS qualification and a bounded window with exactly two no-retry `CreateJob` calls.
- Scientific and real-provider capabilities are default-off env flags composed in `apps/backend/src/app.ts`.

## Settled design and boundaries
- EF remains the only creator, tracker and collector of evidence-bearing Attempts; this task does not admit externally run results.
- The EF → PI evidence path and PI conclusion authority are unchanged.
- One provider (PAI-DLC); no provider abstraction is introduced in this task.
- Authorization envelope, credential lifecycle and GPU contract shape are unsettled; Phase 1 evidence and decisions D1–D6 settle them.
