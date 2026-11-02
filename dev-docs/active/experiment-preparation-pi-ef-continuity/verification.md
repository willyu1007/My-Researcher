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
| Phase 2 implementation authorization | User approved Phase 1 closeout and instructed document commit then implementation | confirmed | `50a999b4` and conversation, 2026-11-02 | 本阶段实施授权 through phase 2；无真实费用/部署授权扩张。 |
| Phase 2 `prepared-plan-lineage` | Real EF asset/bundle services; native design runtime/admission; disposable PostgreSQL receipt/admission transactions and restart | passed | `66fd0c1a`, 2026-11-02 | 人工/已 admitted 候选均需精确 Human 接受；预览无写入，错误确认不消费，admission 失败原子回滚，重放同 revision，确认并发唯一消费、过期 fence、漂移拒绝、CAS 后台恢复、异内容 draft/撤销资产保护；不是论文科学证据。 |
| Phase 2 `continuation-capability-alignment` | Final targeted continuation/action/intake/worker/HTTP behavior checks | passed | `66fd0c1a`, 2026-11-02 | HF 6 依赖模板可用，协议 readiness 仍复查；effective head 不借旧结果；exact selector 不推进别的 coordinator；prepare_only 零 Attempt；HF batch budget/来源门与真实 intake 共用，首次拒绝零凭据/云调用，取消与 discovery 恢复保留。 |
| Phase 2 paired contracts and migration | Workspace typecheck; shared schema/hash vectors; OpenAPI parse/local refs; env SSOT parse; DB context; full 85-migration replay and shadow comparison | passed | `66fd0c1a`; disposable PostgreSQL 17 / pgvector, 2026-11-02 | shared 459/459；backend 全套 3174（3069 passed / 105 conditional skipped / 0 failed），最终定向 74/74、隔离持久化 5/5 覆盖复核修正；85 migrations 重放，migration→Prisma 无 drift。隔离 namespace `d19_b8641ada7f2b` 由 marker/nonce guard 核验，验证后移除；未触及 named-local。 |
| Phase 2 task checkpoint | Scoped T-156/T-139 sync preview/apply/lint; global sync/lint; staged diff review | passed | `66fd0c1a`, 2026-11-02 | 一项实现 checkpoint 归 T-156/F-001；T-139 仅补历史替代说明，T-154 记录和验收 owner 不变。 |
| Phase 2 joint review | Root + one read-only reviewer against accepted Phase 2 scope, then focused verification | passed | `66fd0c1a`, 2026-11-02 | 已修复 accepted graph 对比、旧 head 拼接/启动、域错误吞掉取消、HTTP 400、CAS 重试码、exact selector 副作用和关闭 Cycle 重放；无已知未解决的本阶段复核项。 |

## Phase 2 review disposition

| Issue / evidence | Severity | Status | Resolution | Verification |
|---|---|---|---|---|
| 新修订误借旧 head / results | P1 | fixed | 共用既有 `isEffectiveHead`；等待 relay 不启动旧 Run | stale-head owner test；native lineage/action checks |
| 恢复比较当前 mapper 而非已接受图 | P2 | fixed | 写入前及冻结后比较 accepted semantic hash | changed-plan zero-step rejection；actual graph/replay test |
| capability 域错误导致取消动作消失 | P2 | fixed | bundle 域阻塞返回 unavailable；取消独立 | native HF capability / available-actions tests |
| malformed JSON 返回 500 | P2 | fixed | 保留 Fastify 4xx | malformed JSON HTTP 400 |
| native CAS 输家不再被后台拾取 | P2 | fixed | 使用实际服务错误码重试；扫描可用 lease | 真实 native 并发 CAS；PostgreSQL pending drain |
| exact selector 推进无范围证明的 coordinator | P2 | fixed | exact Cycle 选择不自动推进项目级 lane | coordinator advance count = 0 |
| 已完成且关闭 Cycle 的重放被新效果门阻断 | P2 | fixed | 先复用已有 batch/closure；来源门留在首次新效果前 | PostgreSQL completed receipt replay；首次提交零调用/零额结算 |

No unresolved Phase 2 review findings. Real HF/LLM, named-local deployment and writing-client coverage remain bounded by the items below.

## Outstanding verification

- `deterministic-result-recovery` — Phase 3，A3/A8；证明 collection → sealed source → Result → batch validation → 既有 relay 可在边界中断/重启后恢复；重放零重复证据/作业。Evidence: 受控 transport 的组合检查与隔离 PostgreSQL 持久化/重启验证。Condition: Phase 2 完成且 Phase 3 获授权；Owner: T-156。
- `scientific-boundaries-and-review` — Phase 3，A4/A5；证明来源不符、模拟输出、缺单元/规则不支持不获科学资格；正/负/不确定、失败/取消与旧版本保留正确身份；解释和强主张确认不能绕过，已完成调用重用、响应已落库后的记录重放不再调用 provider，dispatch 无响应的歧义不会自动重发。Evidence: Trust Gateway/Closure/Packet/Claim 与真实 runtime consumer 的受控 transport 计数/隔离库重启检查，包含 invocation receipt 唯一占用与 fence；虚构关系仅用于控制测试。Condition: Phase 3 实现与隔离测试环境可用；必要的真实 LLM 资格检查须先具备单独授权/预算；Owner: T-156。
- `pi-writing-client-walk` — Phase 4，A6；证明在 shipping-configuration 桌面客户端，从已接受设计/准备预览到阶段/阻塞/下一动作与固定 WritingEntryPacket 可操作，数字/表格数据能反查来源和取数规则。Evidence: 具名客户端候选、后端基线、构建/开关/角色及业务状态的路径记录；受控 transport 与真实科学证据明确区分。Condition: Phase 3 完成、Phase 4 获授权；非平凡 UI 已有 HTML mock 审阅；在该用户路径首次可用阶段执行；Owner: T-156。
- `integrated-hf-preparation-to-writing` — Phase 5，A7；证明新增准备/接续/客户端链以真实 HF 结果到 WritingEntryPacket，完整回溯到接受设计及输出，并完成增量重放和恢复场景。Evidence: named-local 客户端、代码/配置、用户/项目/Run/结果/交付身份与实际结果；不要求为了验收出现正向研究结果。Condition: T-154 原两个验收项已实际通过并适用于候选基线、Phase 4 完成、本任务真实运行/费用授权及用户 HF 材料具备；Owner: T-156。原 HF 供应商验证仅引用 T-154，不在此重复持有。
- `named-local-continuity-deploy-confirmation` — Phase 5，A7/A8；确认本任务新增契约、消费者/开关与必要迁移在 named-local 配对部署并验证恢复/关停；不重复 T-154 的原部署项。Evidence: candidate HEAD、配置/客户端配对、schema 与回滚边界；Condition: Phase 1 明确部署增量，实施完成并取得 named-local 部署授权后在既有环境执行；Owner: T-156。当前没有后续任务接管，本项在本任务完成前必须关闭。

## Deployment changes

- 当前实现检查点：准备后端与 shared/HTTP reader 配对已实现；没有执行 named-local 或客户端部署，产品新开关保持默认关闭。
- 目标环境仍为 named-local；`named-local-continuity-deploy-confirmation` 由 T-156 持有。Phase 2 additive migration `20261102090000_add_experiment_preparation_receipt` 与 DB context 已在 `66fd0c1a` 提交并在一次性 PostgreSQL 验证；named-local 尚未 apply。Phase 3 interpretation invocation receipt 尚未编写。
- 新能力使用默认关闭的 `PAPER_IMPLEMENTATION_EXPERIMENT_CONTINUITY_ENABLED`；启用需新表、durable PI/EF composition 、v2 cutover/admission/asset-authoring 配对；实际执行另受既有 HF intake/control/authorization 能力约束。它不替代 HF/LLM 费用授权；无新秘密注入路径，复用 T-154 既有引用。
- 新 WorkOrder optional preparation binding 与 shared schemas/hash、snapshot readers、OpenAPI/消费者/客户端成对发布；旧无 binding 请求 hash 不变。新记录落库后完整退回旧 reader 可能不兼容：回滚先关新组合能力，保留配对 reader 与 additive tables，不能删除已接受命令/证据。
- 部署还须包含 `workloads/hf-ag-news-lora-canary/authority/` 版本化模板，准备 semantic hash 会阻断未经重审的 mapper/spec 变化；不单独更换旧 snapshot reader。
- T-154 两个既有迁移、HF 凭据引用、输出 repo 与原 capability flags 的部署确认继续由 T-154 持有；当前不写秘密、不开户、不充值、不上传代码、不启用开关。
- 后续恢复/回滚要求：保留已存在的作业、预算、不可变结果和历史记录；停用新增自动推进不能剥夺既有取消/恢复能力。若需收窄或破坏性迁移，先重新对齐路线。
