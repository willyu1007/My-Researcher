# Verification

## Evidence

| Claim / reference | Check / procedure | Latest result | Baseline / source | Evidence / limitation |
|---|---|---|---|---|
| Scope and authority | User confirmation of two boundaries and documentation-only request | confirmed | Conversation, 2026-11-02 | 两单元 HF 模板；机械步骤自动，研究设计与结论显式审阅；不授权实现、数据库或真实执行。 |
| Opening/plan approval and placement | User approval of the plan, F-001 placement and document commit; instruction to continue Phase 1 planning | confirmed | Conversation, 2026-11-02 | 可提交已确认文档并继续契约/恢复设计；实施、数据库、部署和费用授权均未扩大。 |
| Baseline gaps | Source inspection of PI design/admission/continuation, EF collection/result/validation and PI result/writing owners | observed | `3ba89e93`, 2026-11-02 | 具体缺口位于 architecture Context；未运行应用、测试或真实 HF。 |
| Existing provider acceptance owner | Read T-154 status, roadmap and verification; governance query | observed | `3ba89e93`, 2026-11-02 | T-154 的原两个开放项仍未验收；当前实现授权只到 Phase 4；不能把其旧测试当作本任务通过。 |
| Pre-opening governance | `node .ai/scripts/ctl-project-governance.mjs lint`; scoped domain/outcome queries; `project-query --json` | passed | `3ba89e93`, 2026-11-02 | 无同目标活动任务；T-154 主工作区为较新副本，另一已登记副本为 stale；未修改或清理另一 worktree。 |
| Opening and planning documents | ID/slug query, `resume --task T-156`, full governance lint, scoped sync previews for T-156/T-043/T-154, `git diff --check`, required bundle/acceptance-label checks | passed | `3ba89e93` plus uncommitted opening documents, 2026-11-02 | 唯一 T-156，无 conflict/invalid；三个 scoped sync 预览均无待变更投影。Feature 暂为 F-000、建议 F-001；State planned，kickoff pending，Authorized boundary none。仅证明文档与投影一致，不证明运行时实现或验收。 |

## Outstanding verification

- `contract-route-review` — Phase 1；证明设计接受来源、预览→v2 的字段/版本映射、恢复触发与业务键、接口/持久化落点、模板评测/输出要求和最小 UI 方案已明确。Evidence: 逐段源代码核对、架构记录与用户对实质决策的审阅；不以状态图代替实际 consumer。Condition: 本次开立/规划审阅后可继续只读设计收口，不需要 HF；Owner: T-156。
- `prepared-plan-lineage` — Phase 2，A1/A2/A4/A8；证明已接受设计和实际执行计划一致，复用资产、缺项诊断、中途失败恢复、并发接受与内容变更/漂移行为正确。Evidence: 影响边界的合约/服务/路由检查及有持久化意义的隔离数据库测试；模拟来源不作为论文证据。Condition: Phase 1 收口及 Phase 2 实施授权；Owner: T-156。
- `continuation-capability-alignment` — Phase 2，A3/A4；证明 HF 两单元模板不因 D-19 固定数量被拒，unsupported 协议仍被阻断，下一动作依据实际授权且无 PAI 误导。Evidence: 现有继续/能力读取路径的行为检查，关闭能力时零新增效果。Condition: Phase 2 实现可用；Owner: T-156。
- `deterministic-result-recovery` — Phase 3，A3/A8；证明 collection → sealed source → Result → batch validation → 既有 relay 可在边界中断/重启后恢复；重放零重复证据/作业。Evidence: 受控 transport 的组合检查与隔离 PostgreSQL 持久化/重启验证。Condition: Phase 2 完成且 Phase 3 获授权；Owner: T-156。
- `scientific-boundaries-and-review` — Phase 3，A4/A5；证明来源不符、模拟输出、缺单元/规则不支持不获科学资格；正/负/不确定、失败/取消与旧版本保留正确身份；解释和强主张确认不能绕过，重复继续不重复付费。Evidence: 影响范围的 Trust Gateway/Closure/Packet/Claim 与 runtime 行为验证，保留 LLM 调用身份及预算；虚构关系仅用于控制测试。Condition: Phase 3 实现与隔离测试环境可用；必要的真实 LLM 资格检查须先具备单独授权/预算；Owner: T-156。
- `pi-writing-client-walk` — Phase 4，A6；证明在 shipping-configuration 桌面客户端，从已接受设计/准备预览到阶段/阻塞/下一动作与固定 WritingEntryPacket 可操作，数字/表格数据能反查来源和取数规则。Evidence: 具名客户端候选、后端基线、构建/开关/角色及业务状态的路径记录；受控 transport 与真实科学证据明确区分。Condition: Phase 3 完成、Phase 4 获授权；非平凡 UI 已有 HTML mock 审阅；在该用户路径首次可用阶段执行；Owner: T-156。
- `integrated-hf-preparation-to-writing` — Phase 5，A7；证明新增准备/接续/客户端链以真实 HF 结果到 WritingEntryPacket，完整回溯到接受设计及输出，并完成增量重放和恢复场景。Evidence: named-local 客户端、代码/配置、用户/项目/Run/结果/交付身份与实际结果；不要求为了验收出现正向研究结果。Condition: T-154 原两个验收项已实际通过并适用于候选基线、Phase 4 完成、本任务真实运行/费用授权及用户 HF 材料具备；Owner: T-156。原 HF 供应商验证仅引用 T-154，不在此重复持有。
- `named-local-continuity-deploy-confirmation` — Phase 5，A7/A8；确认本任务新增契约、消费者/开关与必要迁移在 named-local 配对部署并验证恢复/关停；不重复 T-154 的原部署项。Evidence: candidate HEAD、配置/客户端配对、schema 与回滚边界；Condition: Phase 1 明确部署增量，实施完成并取得 named-local 部署授权后在既有环境执行；Owner: T-156。当前没有后续任务接管，本项在本任务完成前必须关闭。

## Deployment changes

- 当前文档检查点：无运行时、数据库、环境或客户端部署变化。
- 后续本任务目标环境：named-local。预期配对更新 PI/EF 契约和组合消费者、PI 客户端；具体启用方式与可能的 schema/migration 在 Phase 1 设计收口时确定并记录，尚未批准或实施。
- T-154 两个既有迁移、HF 凭据引用、输出 repo 与原 capability flags 的部署确认继续由 T-154 持有；当前不写秘密、不开户、不充值、不上传代码、不启用开关。
- 后续恢复/回滚要求：保留已存在的作业、预算、不可变结果和历史记录；停用新增自动推进不能剥夺既有取消/恢复能力。若需收窄或破坏性迁移，先重新对齐路线。
