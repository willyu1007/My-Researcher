# Status

## Goal
让研究者以一个可复用的两单元 HF 实验模板，从已接受的 PI 研究设计完成可恢复的实验准备、EF 执行与科学验证、PI 解释收口及 WritingEntryPacket 交付，保留研究设计和结论边界的显式审阅以及逐段可追溯的证据来源。

## Progress
- State: in-progress
- Current phase: Phase 4 — scope, acceptance and evidence chain confirmed; HTML mock review pending
- Next step: Prepare and review an external standalone HTML mock for the confirmed PI operation and fixed writing-delivery path when requested. Phase 3 remains complete; Phase 4 implementation, client-build verification, real provider spending and named-local deployment have not started. Implementation authorization remains through Phase 3; planning approval does not authorize Phase 4 implementation.
- Blocker: none

## Done when
- [x] A1: 已接受的 PI 设计、待检验 assertion、验证周期和具体 v2 WorkOrder 之间有经核对的来源与版本映射；人工设计与 LLM 提案均经过相同的接受边界。
- [x] A2: 两单元模板能复用或准备实际所需资产、协议和执行包，给出可审阅预览；接受后生成现有权威对象，重复请求与中途恢复不产生重复效果，实质变化要求重新审阅。
- [x] A3: PI 继续入口依据 EF 实际能力和 HF 授权状态推进；已收集输出可恢复地生成科学结果、完成整批验证并经唯一证据接收路径回流，不再被旧 D-19 数量规则阻断。
- [x] A4: 执行成功、协议合规和研究结论分别判定；缺依赖、版本漂移、来源不符、模拟输出、规则不支持及不完整批次均不能绕过保障；预算、取消和创建去重约束保持有效。
- [x] A5: 解释与收口复用既有 PI runtime 和接受机制；负结果、不确定结果、失败/取消及过时证据保留正确身份，Claim 强度与禁止过度声明随 Dossier 传递；不重复付费调用或推断新的研究/费用授权。
- [ ] A6: PI 内可完成准备预览/接受、推进、显式解释与审阅及既有 Claim/Dossier/WritingEntryPacket 最小交付路径；当前阶段、阻塞和下一动作来自领域 owner。固定写作包及两单元指标/已验证差值可追到接受设计、协议、运行、封存输出与确定取数规则；客户端恢复、关键阻断及历史交付不漂移通过 `pi-writing-client-walk` 验证。
- [ ] A7: 在 T-154 所拥有的原有 HF 验收与部署确认通过后，真实客户端路径证明新增准备/接续链到 WritingEntryPacket 可用且可恢复；本任务的 named-local 部署确认完成。
- [ ] A8: 受影响的接口、配置、文档及旧路径边界一致；复用现有领域权威，不遗留第二套工作流状态或并行科学证据写入口。
