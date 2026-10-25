# Status

## Goal
Let the integrated topic-selection → PaperImplementation → ExperimentFoundation → PaperImplementation loop run lightweight GPU fine-tuning experiments on Hugging Face Jobs under each user's own standing budget authorization, with HF Jobs as the only real execution provider, so a real fine-tuning Run reaches Claim/Dossier without a per-run authorization ceremony.

## Progress
- State: in-progress
- Current phase: Phases 2–4 and quality-review follow-ups 1–3 implemented and reviewed; Phase 5 awaits user inputs; Quality review follow-up 1 (real-provider cancel route) landed
- Next step: User provides Phase 5 inputs — HF credits, a fine-grained token (Jobs + write on the output repo), a pre-created private output dataset repo, a code repo for the canary workload, and authorization to enable the capability flags in named-local and to extend `Authorized boundary` to Phase 5.
- Blocker: none

## Done when
- [ ] Real submissions are admitted only inside a standing authorization scoped to one user and one implementation project (USD spend ceiling, allowed flavors, max concurrency, max timeout, expiry, revocable); a submission outside it is refused before the HF token is read, and each submission reserves flavor price × timeout.
- [ ] EF's real provider is HF Jobs under the user's own namespace: discover-by-label before create, at most one create per attempt, inputs pinned to HF repo revisions, and results collected exactly from a commit in a private dataset repo.
- [ ] The `ag_news` LoRA canary workload emits source-bound scientific results that pass the existing EF scientific validation and qualified-evidence relay.
- [ ] One real two-cell canary Run travels PI WorkOrder → EF execution → REU → ValidationCycle closure → Packet → Claim/Dossier inside the standing authorization; replay creates zero duplicate effects; an out-of-envelope submission is refused.
- [ ] The PAI execution paths and the P5 orphan services are removed; historical T-136 rows stay readable; HF Jobs is the only real provider.
