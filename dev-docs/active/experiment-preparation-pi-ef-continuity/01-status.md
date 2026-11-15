# Status

## Goal
通过领域服务与规范 API，以一个可复用的两单元 HF 模板完成已接受 PI 研究设计到实验准备、EF 执行/科学验证、PI 解释收口与固定 WritingEntryPacket 的可恢复交付，保留显式研究审阅及逐项数字来源。界面设计、客户端接入及走查由后续统一 UI 工作处理，不作为本任务前置。

## Progress
- State: in-progress
- Current phase: Phase 5C conditional promotion f373f045 was explicitly accepted with all five Human-owned groups and 27 refs, then recorded/read back as promotion fde233eb / Human 194a6817 / checkpoint 3078d3e8. Bridge 39229a2e and deterministic handoff created P512 / PI d075de1a; exact replays reused the same owners. Existing manual PI writers created the first technically admitted primary CoreMotive bb974e5b (not_required, no Human design endorsement), six-binding partial Evidence Board 97465d20 and one proposed/not_started Cycle 601dd438. Three assertions remain untested; ordinary model/runtime/coordinator lanes were not invoked.
- Next step: Present exact PI ValidationCycle/frame review packet 05917cd1, Cycle hash ff84a4aa / input snapshot hash 5233a689 (artifacts/phase5c-pi-cycle-human-review.md). Native Cycle trace is complete; admission request 7bdf623b is prepared but not sent. After the separate Human acceptance, reread exact current owners/hashes, admit only that existing Cycle with truthful Human confirmation, then prepare the concrete two-cell design and preparation preview for its next acceptance. Do not repeat promotion, bridge or bootstrap on recovery.
- Blocker: Awaiting the exact PI Cycle/frame decision is the next step; no design confirmation or preparation acceptance has been inferred from promotion/technical admission. Concrete preparation, current-source backup/restore, HF envelope and controlled drain remain open before real EF. Stable workflow is primary; positive accuracy is not an engineering pass criterion. Running candidate/configuration remain 8b47c17c/4c211f0f…, relevant capabilities/background off; no new HF/LLM call or fee, cumulative HF $3 / LLM $1 and prior $0.00908427 / held $0.15 reserve unchanged.

## Done when
- [x] A1: 已接受的 PI 设计、待检验 assertion、验证周期和具体 v2 WorkOrder 之间有经核对的来源与版本映射；人工设计与 LLM 提案均经过相同的接受边界。
- [x] A2: 两单元模板能复用或准备实际所需资产、协议和执行包，给出可审阅预览；接受后生成现有权威对象，重复请求与中途恢复不产生重复效果，实质变化要求重新审阅。
- [x] A3: PI 继续入口依据 EF 实际能力和 HF 授权状态推进；已收集输出可恢复地生成科学结果、完成整批验证并经唯一证据接收路径回流，不再被旧 D-19 数量规则阻断。
- [x] A4: 执行成功、协议合规和研究结论分别判定；缺依赖、版本漂移、来源不符、模拟输出、规则不支持及不完整批次均不能绕过保障；预算、取消和创建去重约束保持有效。
- [x] A5: 解释与收口复用既有 PI runtime 和接受机制；负结果、不确定结果、失败/取消及过时证据保留正确身份，Claim 强度与禁止过度声明随 Dossier 传递；不重复付费调用或推断新的研究/费用授权。
- [x] A6: 规范 API 可完成准备预览/接受、推进、显式解释与审阅及既有 Claim/Dossier/WritingEntryPacket 的固定交付；无副作用查询提供 owner 推导的阶段、阻塞、可用动作和来源。两单元指标/已验证差值可反查接受设计、协议、运行、封存输出及取数规则，重启/重放、关键拒绝与历史交付不漂移通过 `pi-writing-api-delivery` 验证；不要求桌面 UI。
- [ ] A7: 在 T-154 原有 HF 验收与部署确认实际通过并适用于候选基线后，named-local 的真实 HF API 路径证明新增准备/接续链到 WritingEntryPacket 可用且可恢复；本任务的 named-local 部署确认完成，不以统一 UI 就绪为前置。
- [ ] A8: 受影响的接口、配置、文档及旧路径边界一致；复用现有领域权威，不遗留第二套工作流状态或并行科学证据写入口。
