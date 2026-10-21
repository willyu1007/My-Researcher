# Status

## Goal
Let the integrated topic-selection → PaperImplementation → ExperimentFoundation → PaperImplementation loop run lightweight GPU fine-tuning experiments on Aliyun PAI-DLC under a standing budget authorization, so a real fine-tuning Run reaches Claim/Dossier without a per-run authorization ceremony.

## Progress
- State: planned
- Current phase: Phase 1 — Discovery and alignment
- Next step: Census the current T-136 P5 per-run authorization path and real-provider capability gates, then confirm the first target fine-tuning experiment with the user.
- Blocker: none

## Done when
- [ ] Real-provider submissions are admitted by one standing budget authorization (project scope, spend ceiling, GPU class ceiling, expiry); a submission outside the envelope is refused before any credential access or provider call.
- [ ] The PAI-DLC real-provider path requests GPU resources derived from the executable TaskSpec, and the read-only preflight proves the GPU spec and PyTorch image are visible.
- [ ] A LoRA/PEFT fine-tuning workload emits source-bound scientific results that pass the existing EF scientific validation and qualified-evidence relay.
- [ ] One real GPU fine-tuning Run travels PI WorkOrder → EF execution → REU → ValidationCycle closure → Packet → Claim/Dossier inside the standing authorization, and replay creates zero duplicate effects.
