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
| Approved opening checkpoint | User-approved F-001 mapping via governance tool; scoped sync/apply, lint, global sync preview and isolated document commit | passed | `05eca913`, 2026-11-02 | T-156 已归 F-001/M-001，State in-progress；12 个文档/投影文件提交，应用源码未改。T-154 原验收 owner/授权保持不变。 |
| Phase 1 `contract-route-review` | Source-to-contract walk of Human acceptance, design candidate, asset create/freeze/lifecycle/bundle, v2 admission transaction, source-bound result persistence, scheduler/relay and ResultAnalysis runtime; user closeout approval | passed (design/source review) | `05eca913`, Phase 1 planning worktree and user confirmation, 2026-11-02 | architecture 已给出来源→执行映射、只读预览/接受、命令回执、原子性/恢复矩阵、费用歧义停留、开关/迁移配对和 UI 门；用户已确认提交后开始 Phase 2。不是实现、DB apply 或真实 provider 验收。 |
| Replay assumptions corrected | Read `paper-implementation-governance-gate-refs.ts` consume-before-write, asset/lifecycle CAS, ResultAnalysis provider-before-artifact and Prisma artifact identity conflict paths | observed | `05eca913`, 2026-11-02 | 不将稳定 run ID、prompt cache 或重复 409 视为费用幂等；新接受命令需事务绑定确认，科学解释需 dispatch fence，外部结果不明不自动重发。 |

## Outstanding verification

- `prepared-plan-lineage` — Phase 2，A1/A2/A4/A8；证明人工/LLM 来源和已接受预览与实际冻结图/WorkOrder 一致，服务端 binding 不可伪造；确认消费与命令接受原子、响应丢失可重放、并发和源漂移被正确处理，draft/freeze/lifecycle 边界恢复不重复或覆盖陌生资产。Evidence: shared schema/hash/OpenAPI 与组合行为检查，隔离 PostgreSQL 验证新 receipt 约束/事务及旧无 binding 请求的 hash/读取兼容；模拟来源不作为论文证据。Condition: 此次收口 checkpoint 审阅及独立的 Phase 2 实施授权；Owner: T-156。
- `continuation-capability-alignment` — Phase 2，A3/A4；证明 HF 两单元模板不因 D-19 固定数量被拒，unsupported 协议仍被阻断；继续/available-actions 对实际能力与授权判断一致，prepare_only 不创建 Attempt，run_when_ready 受原 HF 账本约束，关闭新能力零新增效果且不剥夺取消。Evidence: 继续/能力读取路径的行为检查；Condition: Phase 2 实现可用；Owner: T-156。
- `deterministic-result-recovery` — Phase 3，A3/A8；证明 collection → sealed source → Result → batch validation → 既有 relay 可在边界中断/重启后恢复；重放零重复证据/作业。Evidence: 受控 transport 的组合检查与隔离 PostgreSQL 持久化/重启验证。Condition: Phase 2 完成且 Phase 3 获授权；Owner: T-156。
- `scientific-boundaries-and-review` — Phase 3，A4/A5；证明来源不符、模拟输出、缺单元/规则不支持不获科学资格；正/负/不确定、失败/取消与旧版本保留正确身份；解释和强主张确认不能绕过，已完成调用重用、响应已落库后的记录重放不再调用 provider，dispatch 无响应的歧义不会自动重发。Evidence: Trust Gateway/Closure/Packet/Claim 与真实 runtime consumer 的受控 transport 计数/隔离库重启检查，包含 invocation receipt 唯一占用与 fence；虚构关系仅用于控制测试。Condition: Phase 3 实现与隔离测试环境可用；必要的真实 LLM 资格检查须先具备单独授权/预算；Owner: T-156。
- `pi-writing-client-walk` — Phase 4，A6；证明在 shipping-configuration 桌面客户端，从已接受设计/准备预览到阶段/阻塞/下一动作与固定 WritingEntryPacket 可操作，数字/表格数据能反查来源和取数规则。Evidence: 具名客户端候选、后端基线、构建/开关/角色及业务状态的路径记录；受控 transport 与真实科学证据明确区分。Condition: Phase 3 完成、Phase 4 获授权；非平凡 UI 已有 HTML mock 审阅；在该用户路径首次可用阶段执行；Owner: T-156。
- `integrated-hf-preparation-to-writing` — Phase 5，A7；证明新增准备/接续/客户端链以真实 HF 结果到 WritingEntryPacket，完整回溯到接受设计及输出，并完成增量重放和恢复场景。Evidence: named-local 客户端、代码/配置、用户/项目/Run/结果/交付身份与实际结果；不要求为了验收出现正向研究结果。Condition: T-154 原两个验收项已实际通过并适用于候选基线、Phase 4 完成、本任务真实运行/费用授权及用户 HF 材料具备；Owner: T-156。原 HF 供应商验证仅引用 T-154，不在此重复持有。
- `named-local-continuity-deploy-confirmation` — Phase 5，A7/A8；确认本任务新增契约、消费者/开关与必要迁移在 named-local 配对部署并验证恢复/关停；不重复 T-154 的原部署项。Evidence: candidate HEAD、配置/客户端配对、schema 与回滚边界；Condition: Phase 1 明确部署增量，实施完成并取得 named-local 部署授权后在既有环境执行；Owner: T-156。当前没有后续任务接管，本项在本任务完成前必须关闭。

## Deployment changes

- 当前文档检查点：无运行时、数据库、环境或客户端部署变化。
- 后续本任务目标环境：named-local。Phase 2 计划新增 preparation receipt 表，Phase 3 新增 interpretation invocation receipt 表，包含文档规定的唯一/FK/fence 约束；从 Prisma 发起 additive migrations 并更新 DB context。本轮未编写 schema/SQL，也未 apply。
- 新能力计划使用默认关闭的 `PAPER_IMPLEMENTATION_EXPERIMENT_CONTINUITY_ENABLED`；启用需新表、durable PI/EF composition 及既有 HF/scientific 能力配对。它不替代 HF/LLM 费用授权；无新秘密注入路径，复用 T-154 既有引用。
- 新 WorkOrder optional preparation binding 与 shared schemas/hash、snapshot readers、OpenAPI/消费者/客户端成对发布；旧无 binding 请求 hash 不变。新记录落库后完整退回旧 reader 可能不兼容：回滚先关新组合能力，保留配对 reader 与 additive tables，不能删除已接受命令/证据。
- T-154 两个既有迁移、HF 凭据引用、输出 repo 与原 capability flags 的部署确认继续由 T-154 持有；当前不写秘密、不开户、不充值、不上传代码、不启用开关。
- 后续恢复/回滚要求：保留已存在的作业、预算、不可变结果和历史记录；停用新增自动推进不能剥夺既有取消/恢复能力。若需收窄或破坏性迁移，先重新对齐路线。
