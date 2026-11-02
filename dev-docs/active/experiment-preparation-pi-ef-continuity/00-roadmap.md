# Roadmap

## Scope and constraints

### In scope
- T-043 的新子任务，补齐已接受 PI 研究设计到 EF v2 执行规格、已收集结果到 PI 科学收口的交接。
- 首期一个可复用的两单元 HF 模板，沿用 T-154 的 AG News 基线/LoRA 样例验证路径；具体研究问题与主张范围仍须显式审阅，样例结果不代表用户论文获得科学支持。
- 自动完成机械准备、依赖检查、固定版本、现有服务调用和确定性收尾；研究设计、解释及结论边界保留既有接受/审阅要求。
- PI 内最小状态、下一动作和证据追溯接入，以及固定 WritingEntryPacket 和交付数字/表格数据的来源关系。

### Out of scope
- 当前实施从已具体化的 Phase 2 开始；不进行 named-local 部署、付费 LLM/HF 调用或外部资源变更。后续 provisional 阶段仍须先收口并满足各自审阅/费用边界。
- 通用工作流引擎、第二套进度数据库、多供应商、自动超参搜索、多节点训练、任意规模实验设计、Hub 资产市场与完整写作/出图系统。
- 改写 PI 的科学结论语义、绕过人工研究审阅、导入手工/外部运行数值作为科学证据，或将 HF 预算解释为新的 LLM 执行授权。
- 接管 T-154 原有真实供应商验收、预算账本、传输层或既定部署确认。

### Constraints and dependencies
- 复用 EF 的资产、readiness、ExecutionBundle、Run/Attempt、科学验证与既有 relay，以及 PI 的 Evidence Trust Gateway、Closure、Packet、Claim/Dossier；不建立竞争权威。
- 两单元为首期受支持范围，不作为所有科学实验的通用限制；更多单元另行收敛范围。
- T-154 的 `real-canary-acceptance` 和 `named-local-deploy-confirmation` 由 T-154 唯一持有；本任务的本地开发无需等待它们，Phase 5 真实综合验收依赖其通过。
- 原 HF 调用所需账户材料、预算和 named-local 开关授权沿用 T-154 的要求；当前请求不扩展其 `through phase 4` 授权。
- named-local 是既有目标环境；本任务的可运行验证及部署确认不得以“以后环境”名义跳过。任何数据库操作遵循仓库迁移规则及 named-local PostgreSQL 17.x 前提。
- 已确认归入 F-001 / M-001，与 T-043、T-154 一致；通过治理工具更新投影。

## Decision alignment

| Decision question | Options / tradeoffs | Current direction | Status | Owner / required confirmation | Closure evidence | Consequences |
|---|---|---|---|---|---|---|
| 首期实验范围 | 两单元模板 / 通用实验编排 | 一个可复用的两单元 HF 模板 | decided | User, 2026-11-02 | 用户“可以，按这两个边界收敛方案” | 控制准备与验收规模，不新增编排平台。 |
| 自动化与研究权威 | 机械步骤自动 / 自动替代研究决策 | 自动完成机械准备与收尾；研究设计和结论边界显式审阅 | decided | User, 2026-11-02 | 同上，承接上一轮方案的两个边界 | LLM 输出为提案，既有接受与证据保障不可绕过。 |
| 当前行动边界 | 开立并规划 / 开始实施 | 开立子任务、同步阶段和验收关系；不实施 | decided | User, 2026-11-02 | 用户“先规划对齐，暂不实施” | Authorized boundary 为 none。 |
| 项目归属 | F-001 / F-000 暂存 | F-001 Research Lifecycle Governance Core；父任务 T-043 | decided | User, 2026-11-02 | 用户“确认这份规划，归入 F-001” | 治理工具映射至现有 Feature，不新建 Feature。 |
| 规划检查点与接续 | 仅保留草案 / 提交后继续规划 | 提交已确认文档，继续 Phase 1 契约与恢复梳理，暂不实施 | decided | User, 2026-11-02 | 用户“提交文档后，继续第一阶段的契约与恢复机制梳理” | State 为 in-progress；Authorized boundary 仍为 none。 |
| Phase 1 收口与开工 | 继续规划 / 从首个可执行阶段开始 | 提交已确认 Phase 1 收口，从 Phase 2 开始实施 | decided | User, 2026-11-02 | 用户“确认这版第一阶段收口，提交文档，然后按计划开始实施” | Phase 2 可实施；不推断 named-local、HF/LLM 费用或 UI mock 的额外授权。 |

### Assumptions

| Assumption | Risk if wrong | Validation |
|---|---|---|
| 本任务增量约束可由两个窄用途命令回执及现有领域表承载。 | 为恢复目的扩大成通用工作流表或复用错误的科学权威对象。 | Phase 1 已完成源码边界核对；Phase 2/3 用真实持久化约束验证事务、并发与崩溃边界。 |
| 模板的有界 aggregate 输出足以验收本次准备到写作取数链。 | 被误解为 CI、逐样本独立重算或用户论文方法学已得到证明。 | 模板保留明确限制；Phase 2 验证取数/评测契约，Phase 5 如实记录科学出口。 |

### Phase 1 design decisions

| Decision | Evidence / reason | Settled route |
|---|---|---|
| 接受与准备恢复需要命令回执 | 当前 Human helper 在独立事务前消费确认；asset draft/lifecycle 也不是任意安全重发 | PI 原子消费确认并记录 preparation receipt；原生 CAS/receipt 负责子步骤，receipt 不复制运行阶段。 |
| 语义调用需要单独 dispatch fence | ResultAnalysis 先付费调用后写 artifact，唯一 run ID 只在写入时拒重复 | Phase 3 interpretation invocation receipt 在调用前占用；完成重用，外部结果不明则停留，不自动重发。 |
| 预览语义与真实 canonical refs 分层 | 新资产 revision ID 在服务端冻结后才存在 | 只读预览固定语义依赖图，实际冻结后重新投影核对，最终 exact 计划及来源绑定进入 v2 hash。 |
| 新效果显式 opt-in | 旧继续入口原本无创建 Attempt 的权力 | 新总开关默认关闭；接受预览默认 prepare_only，run_when_ready 只在已有 HF 预算内运行首轮。 |
| 模板和客户端范围 | 当前样例只有有界 aggregate 指标，PI 新增预览/trace 为非平凡面板 | 表格导出保留 observation/生成规则来源；逐样本重算与通用图形不在首期；Phase 4 先审阅 HTML mock。 |

## Task relationships

| Task | Relationship from this task | Owned boundary / exchanged contract | Coordination condition |
|---|---|---|---|
| T-043 | derived-from (child) | 父任务保留 EF 总边界；本任务负责本次准备与 PI 衔接切片 | 同步父任务的子任务关系，不从历史 V1 概念表直接开工。 |
| T-154 | sibling; depends-on for Phase 5 | T-154 负责 HF 执行核心、原有 `real-canary-acceptance` 与 `named-local-deploy-confirmation`；本任务负责新增准备、继续、PI 入口与写作交付 | Phase 5 使用两个原验收项的实际通过结果。结果受新基线影响时由 T-154 重核；同一真实运行可分别支撑两任务不同验收事实，不复制开放项或默认为通过。 |
| T-136 | derived-from (archived) | EF 科学验证 → 可信 REU → Closure → Packet/Claim/Dossier 的既有权威边界 | 保留事实、解释和主张的分工；受影响的历史说明在实施阶段标注适用边界。 |
| T-139 | follow-up (archived) | 既有 owner-root 科学继续入口及其显式受限边界 | 扩展现有入口；旧 D-19/PAI 判断和未组合阶段在本任务实现并验证后再更新为已取代。 |

## Implementation plan

### Phase 1 — Contract and recovery alignment
- Outcome: 使后续第一项实现无需重新决定研究来源、接受边界或恢复路线；本阶段只做只读核对与设计文档。
- Approach: 从真实 PI 设计来源出发，逐字段走到 v2 WorkOrder、现有封存结果和 WritingEntryPacket；按完整用户路径审阅。
- Planned changes:
  1. 明确人工/LLM 设计的接受记录、assertion 与 Cycle 来源、预览内容及 exact 版本映射；不强制再补旧 ResearchWorkOrder 的一套执行手续。
  2. 确定准备接受、中途失败、重放和内容变化的持久化落点与业务键；确认是否需要 schema/migration 或接口配对。
  3. 确定 EF 结果收尾的持久触发、恢复和幂等边界；LLM 调用复用规则与预算独立列明。
  4. 明确两单元模板的输出、必要评测检查、支持/反驳/不确定出口与取数来源；规划 PI 最小 UI 接入以及是否触发 HTML mock 门。
- Affected boundaries / entry points: PI design/admission/continuation、EF readiness/materialization/collection/scientific validation、PI result/closure/writing contracts；仅更新任务设计。
- Dependencies: 本次开立、阶段与 F-001 归属已由用户确认；不依赖 HF 充值或 T-154 Phase 5。
- Exit criteria: 上述契约、恢复和验证路径明确，架构及验证记录一致；后续 Phase 2 已细化为可执行阶段。
- Verification: `contract-route-review`。
- Recovery: 保持 kickoff pending 和无实施授权，记录尚未解决的证据问题。
- Result: 技术梳理已完成，接受来源、字段映射、预览语义 hash、两类回执、恢复矩阵、开关和客户端门已记录在 architecture；`contract-route-review` 为源码/设计核对通过，不代表实现通过。用户已确认本次收口并要求提交后开始 Phase 2。

### Phase 2 — Accepted design to prepared executable plan
- Outcome: 一个已接受的 PI 设计可通过模板生成可审阅准备预览，接受后进入既有 v2 物化链；PI 继续判断与 HF 实际能力一致。
- Approach: 在默认关闭的新组合入口中，将人工设计或既有 admitted candidate 规范化为有版本的两单元模板 intent；预览只读，接受回执驱动原生准备服务。
- Planned changes:
  1. shared contracts 定义来源联合、模板 intent/preview、Human reviewed source 覆盖、server-owned preparation binding 和具体阻塞。保持旧请求无新字段时 hash 不变，拒绝 raw HTTP 伪造 binding。
  2. 为 preparation receipt 增加 typed repository 与 additive Prisma migration、唯一/FK/lease 约束和 DB context；事务内创建接受命令并消费确认，终态与 admission/outbox 一起提交。不在本阶段部署 named-local。
  3. 组合现有 asset authoring/freeze/lifecycle/readiness/bundle 服务：稳定 logical/business keys、先读后重放、CAS、依赖顺序、实际图→预览语义投影核对；保留真实 exact refs，不覆写陌生 draft 或复活 revoked 资产。
  4. 在 PI project/Cycle 下接入 preview/accept/read 三个端点，继续入口支持 exact preparation/Cycle/branch 选择并恢复已接受的本地步骤；未选择执行意图不创建 HF Attempt。
  5. 去除 PI 的 D-19 固定数量和 PAI 文案；能力与 available-actions 由同一 EF readiness/现有 HF 授权读取结果推导；新 `PAPER_IMPLEMENTATION_EXPERIMENT_CONTINUITY_ENABLED` 默认 false，不扩大旧入口副作用。
- Affected boundaries / entry points: PI design source reader、experiment admission/spine repository、human-confirmation repository 的事务适配；EF asset/readiness/bundle 组合；shared schemas/hash、OpenAPI、Prisma/DB context 和新 flag 的 app/env composition。生产 Prompt/model 路由不在本阶段修改范围。
- Dependencies: Phase 1 技术梳理通过；用户审阅此次收口 checkpoint 并另行授予 Phase 2 实施授权。无需 HF、LLM 或 named-local 操作。
- Exit criteria: 已接受预览与实际执行规格一致；中断/重放可恢复；变化或缺依赖明确阻断；当前受支持 HF 模板不被旧数量规则误拒。
- Verification: `prepared-plan-lineage`, `continuation-capability-alignment`。
- Recovery: 关闭新组合能力并保留配对 reader/migration；从 preparation receipt 与原生 owner 状态恢复，保留已冻结记录。旧历史路径不成为替代证据写入口。
- Result: completed in the Phase 2 implementation delta after `50a999b4`：preview/accept/read、typed receipt/FK/lease、原生资产和 bundle 复用、已接受语义图核对、WorkOrder binding、exact continuation 与 HF capability 对齐均已实现。`prepared-plan-lineage` / `continuation-capability-alignment` 的本地和隔离 PostgreSQL 检查通过；真实 HF/LLM、named-local 与客户端写作链不在该结果内。Phase 3 保留 provisional，未实施。

### Phase 3 — Recoverable scientific finalization and PI handoff (provisional)
- Outcome: 已收集输出经确定性结果生成与整批验证自动回流，PI 可准备既有解释/收口步骤，并在研究审阅处明确停留。
- Planned changes: 复用现有后台 drain 扫描补齐 sealed source → Result → batch validation → 既有 evidence relay；从权威上下文准备 ResultAnalysis，通过 typed invocation receipt 在外部调用前占用并保存完成来源；外部效果歧义时明确停留。Closure 与 Packet 保持原权威，研究语义接受不自动化。负/不确定、失败/取消、unsupported 与过时记录分别保留身份。
- Dependencies: Phase 2；已有 LLM 执行权限及预算仅在需要真实语义调用时使用，缺少时返回待执行动作；受控 transport 和隔离数据库先验证，无真实云费用。
- Exit criteria: 在 collection/result/validation/relay/closure 边界停止再恢复无重复效果；不完整或不合规来源不能成为证据；既有授权内的语义调用不因重复继续而重复付费。
- Verification: `deterministic-result-recovery`, `scientific-boundaries-and-review`。
- Recovery: 停止自动推进，从已有持久化领域记录恢复；不重建 provider Attempt 或改写结果以“修复”收口。

### Phase 4 — PI operation and writing trace (provisional)
- Outcome: 研究者在 PI 看到当前阶段、具体阻塞与可执行下一步，并从固定 WritingEntryPacket 检查完整来源。
- Planned changes: 复用 lineage/available-actions 的最小客户端接入；已有协议/运行/结果的逐段查看；交付数字或表格数据的源结果、筛选/聚合规则和生成版本。非平凡布局先完成仓库要求的独立 HTML mock 审阅，产物存于仓库外。
- Dependencies: Phase 3；PI 准备预览/trace detail 已判定为非平凡面板，先在仓库外审阅 HTML mock；不新增通用出图器或写作编辑器。
- Exit criteria: 在本任务首次具备该路径的 shipping-configuration 客户端上走查；角色、开关和真实业务状态已说明，受控运行不冒充真实科学证据。
- Verification: `pi-writing-client-walk`。
- Recovery: 关闭新增组合入口并保留后端证据查询；不可退回 legacy scientific writer。

### Phase 5 — Real integrated acceptance and convergence (provisional)
- Outcome: 在 named-local 用真实 HF 结果证明新增准备/接续链到 WritingEntryPacket 可用，核对部署并收敛文档。
- Planned changes: 使用 T-154 已验收的供应商路径运行本任务增量用户路径；记录重放、一个决定性的恢复场景与可回溯取数；按结果如实形成结论和审阅材料；核对影响范围并更新 T-043/相关记录。
- Dependencies: T-154 的 `real-canary-acceptance`、`named-local-deploy-confirmation` 实际通过且适用于候选基线；取得本任务及 named-local 真实执行/费用授权；Phase 4 完成。
- Exit criteria: 增量验收和本任务部署确认通过；证据从写作入口可追溯到接受的设计与原始输出；无平行权威或未关闭的范围内缺陷。
- Verification: `integrated-hf-preparation-to-writing`, `named-local-continuity-deploy-confirmation`；依赖 T-154 上述两项，不在本任务重复登记其原测试。
- Recovery: 关停新增组合能力，已有 HF 作业按 T-154 取消/恢复规约处理；保留历史证据，不通过重跑抹去负结果或失败记录。

## Kickoff gate

- Status: ready
- Authorized boundary: through phase 2
- [x] Decisions: 首期两单元 HF 模板、机械步骤自动化与研究/结论显式审阅、Phase 1 收口及开始 Phase 2 已由用户确认。
- [x] Design: Phase 1 已确定来源映射、只读预览和接受、两类命令回执、领域恢复触发、接口/迁移配对及 UI 审阅门；详见 architecture。
- [x] Route: 设计收口 → 准备与继续判断 → 结果收尾 → PI/写作交付 → 真实综合验收；后续阶段按证据细化。
- [x] Verification: 本任务增量验证与 T-154 唯一持有的依赖验收已区分。

## Risks and recovery

| Risk | Detection | Mitigation | Recovery / rollback |
|---|---|---|---|
| 为自动化另建计划或进度权威 | 同一设计/Run 有独立可写状态或重复工作单 | 预览为既有来源投影，正式接受落入既有领域对象 | 停止组合入口，按领域记录恢复。 |
| 预览和实际执行漂移 | 来源、资产、协议、参数或预算与接受快照不符 | 消费时核对 exact 引用；实质变化重新审阅 | 保留历史版本，拒绝开始新运行。 |
| 恢复导致重复云创建或 LLM 费用 | 相同业务请求产生额外外部调用 | 复用既有去重、持久化完成记录与预算边界 | 停止新增效果，先核对现有作业/调用，不盲目重试。 |
| 协议通过被解释为论文结论成立 | 样例主张或统计边界被扩大 | 分离来源、规则验证和研究解释；保留所有出口与限制 | 阻断 Claim/Dossier 就绪，回到解释审阅。 |
| 两任务相互等待或重复验收 | T-154 原有验收被改为依赖本任务，或同一开放项出现两位 owner | T-154 仍可沿原 API 独立验收；本任务只在 Phase 5 依赖它 | 分别记录原能力与增量路径，重新核对候选基线。 |

## Phase closeout

- Review: 检查用户路径、来源映射、跨事务恢复和费用/研究权威边界；只运行影响范围对应的检查。
- Record update: 状态、当前阶段、架构、验证结果与基线、T-043/T-154 交换边界同步更新；历史未实现边界只有在实现并验证后才标注被取代。
- Checkpoint: 开立与初步规划已在 `05eca913` 提交；Phase 1 收口已获用户提交确认。实施按阶段验证后形成独立检查点；部署、UI 审阅与费用边界保持独立。
