# Status

## Goal
Let the integrated topic-selection → PaperImplementation → ExperimentFoundation → PaperImplementation loop run lightweight GPU fine-tuning experiments on Hugging Face Jobs under each user's own standing budget authorization, with HF Jobs as the only real execution provider, so a real fine-tuning Run reaches Claim/Dossier without a per-run authorization ceremony.

## Progress
- State: in-progress
- Current phase: Phase 5C readiness; isolated native-limit candidate ffb4d4b4 is fixed after offline checks. Named-local remains a3d17f16, capabilities off; real canary acceptance remains open.
- Next step: Complete the independent AG News source and exact N7/PI/Human acceptance. Qualify ffb4d4b4 paired deployment/current-source recovery, then issue the $3 HF envelope and enable only its bounded run/drain scope. After EF seals qualified results, T-156 freezes the actual interpretation input and qualifies the remaining $1 before ResultAnalysis; that later check does not gate the first HF Job. All capabilities are still off. Jobs rotation is deferred by the user.
- Blocker: none

## Done when
- [ ] Real submissions are admitted only inside a standing authorization scoped to one user and one implementation project (USD spend ceiling, allowed flavors, max concurrency, max timeout, expiry, revocable); a submission outside it is refused before the HF token is read, and each submission reserves flavor price × timeout.
- [ ] EF's real provider is HF Jobs under the user's own namespace: discover-by-label before create, at most one create per attempt, inputs pinned to HF repo revisions, and results collected exactly from a commit in a private dataset repo.
- [ ] The `ag_news` LoRA canary workload emits source-bound scientific results that pass the existing EF scientific validation and qualified-evidence relay.
- [ ] One real two-cell canary Run travels PI WorkOrder → EF execution → REU → ValidationCycle closure → Packet → Claim/Dossier inside the standing authorization; replay creates zero duplicate effects; an out-of-envelope submission is refused.
- [ ] The PAI execution paths and the P5 orphan services are removed; historical T-136 rows stay readable; HF Jobs is the only real provider.
