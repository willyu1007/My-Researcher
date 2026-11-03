# Roadmap

## Scope and constraints

### In scope
- T-043 的新子任务，补齐已接受 PI 研究设计到 EF v2 执行规格、已收集结果到 PI 科学收口的交接。
- 首期一个可复用的两单元 HF 模板，沿用 T-154 的 AG News 基线/LoRA 样例验证路径；具体研究问题与主张范围仍须显式审阅，样例结果不代表用户论文获得科学支持。
- 自动完成机械准备、依赖检查、固定版本、现有服务调用和确定性收尾；研究设计、解释及结论边界保留既有接受/审阅要求。
- PI 内最小状态、下一动作和证据追溯接入，以及固定 WritingEntryPacket 和交付数字/表格数据的来源关系。

### Out of scope
- 实施授权仍为 through phase 3；本轮仅确认 Phase 4 范围、验收和证据链，不开始 HTML mock、源码实现、客户端构建验收、named-local 部署或真实 LLM/HF 调用。后续执行仍需对应请求及审阅/费用边界。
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
| 开立时行动边界 | 开立并规划 / 开始实施 | 开立子任务、同步阶段和验收关系；不实施 | decided | User, 2026-11-02 | 用户“先规划对齐，暂不实施” | Authorized boundary 为 none。 |
| 项目归属 | F-001 / F-000 暂存 | F-001 Research Lifecycle Governance Core；父任务 T-043 | decided | User, 2026-11-02 | 用户“确认这份规划，归入 F-001” | 治理工具映射至现有 Feature，不新建 Feature。 |
| 规划检查点与接续 | 仅保留草案 / 提交后继续规划 | 提交已确认文档，继续 Phase 1 契约与恢复梳理，暂不实施 | decided | User, 2026-11-02 | 用户“提交文档后，继续第一阶段的契约与恢复机制梳理” | State 为 in-progress；Authorized boundary 仍为 none。 |
| Phase 1 收口与开工 | 继续规划 / 从首个可执行阶段开始 | 提交已确认 Phase 1 收口，从 Phase 2 开始实施 | decided | User, 2026-11-02 | 用户“确认这版第一阶段收口，提交文档，然后按计划开始实施” | Phase 2 可实施；不推断 named-local、HF/LLM 费用或 UI mock 的额外授权。 |
| Phase 3 的解释触发 | 普通继续/后台自动花费 / 显式既有 ResultAnalysis 执行命令 | 普通继续只准备权威上下文；复用现有 scientific ResultAnalysis POST 显式执行一次，HF intent 不授予 LLM 权限 | decided | User, 2026-11-02 | 用户对这两项收敛点及规划提交回复“确认”；HF standing ledger 与 PI token/context gate 分离 | 不另建持续 LLM 预算账本；新模式覆盖该 preparation 的直达 runtime 入口，不能靠换 run ID 绕过回执。 |
| 新解释模式的实际发送上限 | 延用多层技术重试 / 每次显式命令最多一次 provider 请求 | 首版最多一次实际请求；取消 runtime/gateway 重试和 fetch→curl 隐式再发，只恢复已落库响应后的本地步骤 | decided | User, 2026-11-02 | 用户对这两项收敛点及规划提交回复“确认”；源码已核对三层可能再发送的路径 | 限制只作用于 T-156 新科学解释模式；歧义停留，新的收费尝试须明确区分并重新授权。 |
| Phase 4 产品交付边界 | 仅展示状态 / PI 内最小操作与固定写作交付 / 扩展写作中心 | PI 内完成最小操作闭环、写作包预览与数字表导出；暂不重构现有写作中心 | decided | User, 2026-11-03 | 用户对第四阶段两项收口点回复“认可” | 包含既有 Claim/Dossier/WritingEntryPacket 的必要客户端动作；不以预置完成 Packet 代替完整路径，不新增通用编辑器或工作流状态。 |
| Phase 4 与真实验收的分工 | 等待真实 HF / 受控客户端验收先行 | Phase 4 使用具名 shipping-configuration 客户端、隔离持久化后端和受控 provider；真实运行及 named-local 验收由 Phase 5 承接 | decided | User, 2026-11-03 | 同上，认可真实运行与目标环境验收继续留在第五阶段 | Phase 4 无需等待 T-154 两项真实验收，不替它销项；本次规划确认不扩大 through phase 3 的实施授权。 |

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
- Result: completed in `66fd0c1a` after planning checkpoint `50a999b4`：preview/accept/read、typed receipt/FK/lease、原生资产和 bundle 复用、已接受语义图核对、WorkOrder binding、exact continuation 与 HF capability 对齐均已实现。`prepared-plan-lineage` / `continuation-capability-alignment` 的本地和隔离 PostgreSQL 检查通过；真实 HF/LLM、named-local 与客户端写作链不在该结果内。该结果仅覆盖 Phase 2；Phase 3 结果见下节。

### Phase 3 — Recoverable scientific finalization and PI handoff
- Outcome: 已封存的真实两单元输出可恢复地成为 Result/report/可信 REU；研究者可显式取得一次可追溯的解释提案，接受后复用既有 Closure → Packet。事实、解释、审阅与外部调用不混成一项完成状态。
- Approach: 自动确定性收尾 + 一次显式解释执行 + 显式 Closure 接受；复用既有领域服务与后台唤醒，不引入通用 workflow 或第二证据入口。
- Planned changes:
  1. 增加有界 finalizer read port，从完成的 preparation binding 和当前 effective head 取缺失的 source-bound Result/report。复用现有 `generateExperimentResult` / `validateScientificBatch`；逐 source 精确键，batch 键绑定 Run manifest、protocol、按序 Result 与 validator profile。先复用已存报告（包括 failed/unsupported），不因升级 validator 重算旧报告。
  2. 复用现有 scheduler 补齐本地缺项及原 evidence relay；单 Run 阻塞不饿死其他候选。`prepare_only` 仅限制自动 HF 开始：该 Run 若后来已被显式启动并合法封存，同样可做零新增云费用的确定性收尾；无 binding 的 T-154 手动运行不自动接管。
  3. 在现有 ResultAnalysis scientific 模式加入窄用途 invocation receipt；准备输入不调用模型。只有显式 runtime 执行命令可以占用一次调用；按项目/Cycle/closure watermark/解释用途绑定稳定 subject，并保存已解析模型/参数、实际 Prompt/schema、上下文及 request hash。调用前占用和 fence，实际 transport 前持久 dispatch，返回后先持久响应，再记录原 role/final/admission。
  4. 新模式每条显式调用最多发送一次实际 provider 请求，禁用所有会再发送的重试/transport fallback；上下文和输出限制沿用原有 typed gate/native 参数，不创建美元预算承诺。已提交响应只恢复本地记录；dispatch 后无可核对响应为 `ambiguous_external_effect`，不因租约过期或换 run ID 再调用。保持独立调用/费用诊断，失败或新的研究输入不能伪装成旧命令重放。
  5. 扩展现有 exact continuation/available-actions/read projection，分别报告：等待 collection、科学来源/协议阻塞、等待 evidence relay、可生成解释、解释歧义、提案待审/过时、Closure/Packet 待投影、历史完成。普通 continue 不调用 ResultAnalysis、不自动选择提案关闭 Cycle；显式原 Closure 命令重验 watermark/唯一主要比较事实后，原 relay 自动补齐 Packet。
  6. 配对 shared/HTTP/readers、typed repository、additive receipt migration、DB context 与默认关闭能力；复用 `.ai/llm` 既有路由/Prompt，不新设模型或 Prompt 权威。保留旧无 binding 请求、控制 drain/取消与完成历史的读取边界。
- Implementation sequence (one phase, three reversible units):
  1. **3A — Facts reach PI**：finalizer/read port → 原科学服务 → 既有 relay/Trust Gateway；先验证没有 LLM/HF 创建。
  2. **3B — One interpretation survives restart**：显式调用契约、receipt/fence、实际 transport 一次发送及响应后本地恢复；失败/歧义与完成重放分开。
  3. **3C — Reviewed closure remains traceable**：exact continuation/下一动作、人工显式接受与旧 Closure/Packet 恢复；补齐正/负/不确定和所有阻塞出口的组合验证。
- Affected boundaries / entry points: EF scientific read/generate/validate、PI scoped continuation、现有 ResultAnalysis scientific POST、scientific context/Closure/Packet、feature-local LLM runtime/gateway dispatch 与 relay/scheduler。无桌面布局、真实 provider 操作或新增通用 coordinator lane。
- Dependencies: Phase 2 已通过；本轮两项决策及规划检查点已由用户确认；用户已明确授权 through phase 3，从 3A 按序实施。实现验证用受控 transport 和隔离 PostgreSQL；真实 LLM/HF 或 named-local 需其各自授权，T-154 两项原验收不转移。
- Exit criteria: 每个持久边界中断后可从领域 owner 恢复，重复 continue 不增加外部请求或 canonical 证据；新模式正常路径一次实际调用，dispatch 歧义零自动补发，已落响应/role/final 的恢复零再调用；review 只产生提案，不自动接受研究解释。一次通过和失败的报告均忠实保留。
- Verification: `deterministic-result-recovery`, `scientific-interpretation-once`, `scientific-boundaries-and-review`。
- Recovery: 关闭新组合能力停止新增收尾/解释效果，既有 HF 控制及已提交 relay 独立 drain；保留 receipt/响应与历史 owner。只在尚未 dispatch 的命令上允许租约接管；不重建 Attempt、不修改结果、不删除失败/歧义记录。

- Result: 3A 在 `7aa77734`、3B 在 `16459feb`、3C 在 `f4ade57e` 提交；联合复核及 `deterministic-result-recovery` / `scientific-interpretation-once` / `scientific-boundaries-and-review` 的受控与隔离 PostgreSQL 验证通过。普通 continue 零 LLM/零新增 HF 创建；显式提案接受后原 Closure/Packet 恢复，正/负/不确定和过时身份保留。实施质量复核在 `c1f570cd` 修正关停时的历史读取/重放门，`4e591d97` 精简重复测试并保留原生恢复核心；对应最终检查见 verification。真实费用、客户端写作链与 named-local 尚未验收。

### Phase 4 — PI operation and writing trace
- Outcome: 研究者在现有 PI 项目页完成最小操作闭环，取得来源固定、数字可追溯的 WritingEntryPacket；执行成功、协议通过与研究结论分别可见。
- Approach: 客户端消费原 lineage/available-actions 和领域 owner；补齐必要操作、只读追溯与确定性导出，不建立第二套进度或科学事实权威。
- Planned changes:
  1. 以明确 project/Cycle/preparation/branch 为范围，接入准备预览与 Human 接受、当前阶段/阻塞/下一动作；区分 prepare_only、已有 HF 授权内的执行意图和独立显式 LLM 命令，不自动选择 latest 或扩大费用权限。
  2. 接入显式解释及原命令恢复、提案选择/审阅、Closure 和既有 Claim/Dossier/WritingEntryPacket 所需的最小动作。保留强主张 Human、ready-only 与 currentness 门；写作包预览/下载留在 PI 内，现有写作中心不重构。
  3. 以固定 WritingEntryPacket 为根展示接受设计、协议、WorkOrder revision、Run/Attempt、封存输出、Result/report/可信 REU、解释回执/提案、Closure 与 Claim/Dossier 的 exact 身份及限制；引用缺失明确显示，不能替换为最新结果。
  4. 从既有 owner 生成两单元指标及已验证差值表和来源清单，绑定 observation/comparison fact、Result 内容 hash、单位/精度、选取与转换规则、生成版本/hash。不得从 LLM 文本或调用方 packet_payload 产生科学数字；不扩展逐样本重算、通用统计或出图平台。
  5. 完成最早可行的 shipping-configuration 客户端走查：具名候选构建、隔离持久化后端及受控 provider，记录配置/开关/角色和业务状态；覆盖完整路径、一次决定性恢复及少量关键阻断，复用现有领域测试，不复制状态全排列。
- Implementation sequence (one phase, three reversible units):
  1. **4A — Review the operation and evidence surface**：仓库外 standalone HTML mock 审阅，确认操作范围、固定交付与数字来源的查看方式；审阅通过前不实施非平凡 UI。
  2. **4B — Operate and inspect a fixed writing delivery**：最小客户端动作、必要的领域读取/确定性导出配对完成；不新增平行科学 writer 或通用进度表。
  3. **4C — Qualify the client path and recovery**：完整路径、刷新/客户端重开/一次后端重启后的原身份恢复、关键拒绝与旧交付不漂移得到实际证据。
- Affected boundaries / entry points: 现有 PI renderer/API、准备与科学 continuation/handoff、原 Closure/Claim/Dossier/WritingEntryPacket 服务、owner-backed trace 与固定导出；仅补足该路径需要的 shared/HTTP 契约，不重构通用写作模块。
- Dependencies: Phase 3 已完成；Phase 4 范围于 2026-11-03 获认可，但 implementation authorization 仍为 through phase 3。后续开始前需执行请求；非平凡 UI 需独立 HTML mock 审阅。受控验收不依赖 T-154 原真实验收，不触碰 named-local 或真实费用。
- Exit criteria: `pi-writing-client-walk` 的五项标准全部通过：完整客户端路径、恢复与重放、关键阻断、固定交付与取数、科学语义；不能用手工 HTTP 补齐本阶段操作或预置完成 Packet 冒充走通。实际候选构建/配对后端及基线明确；受控运行不计为真实 HF 或论文结论证据。
- Verification: `pi-writing-client-walk`，对应 A6 及受影响的 A8；详细标准与证据资格由 verification 维护。
- Recovery: 关闭新增组合效果后保留历史查询/固定交付和既有取消、原回执恢复能力；缺失或不匹配来源明确阻断新交付，不回退 legacy scientific writer。
- Planning result: 用户已确认本阶段范围、验收与双向证据链。仅规划收口；HTML mock、实现和客户端验收尚未执行，A6/A8 保持开放。

### Phase 5 — Real integrated acceptance and convergence (provisional)
- Outcome: 在 named-local 用真实 HF 结果证明新增准备/接续链到 WritingEntryPacket 可用，核对部署并收敛文档。
- Planned changes: 使用 T-154 已验收的供应商路径运行本任务增量用户路径；记录重放、一个决定性的恢复场景与可回溯取数；按结果如实形成结论和审阅材料；核对影响范围并更新 T-043/相关记录。
- Dependencies: T-154 的 `real-canary-acceptance`、`named-local-deploy-confirmation` 实际通过且适用于候选基线；取得本任务及 named-local 真实执行/费用授权；Phase 4 完成。
- Exit criteria: 增量验收和本任务部署确认通过；证据从写作入口可追溯到接受的设计与原始输出；无平行权威或未关闭的范围内缺陷。
- Verification: `integrated-hf-preparation-to-writing`, `named-local-continuity-deploy-confirmation`；依赖 T-154 上述两项，不在本任务重复登记其原测试。
- Recovery: 关停新增组合能力，已有 HF 作业按 T-154 取消/恢复规约处理；保留历史证据，不通过重跑抹去负结果或失败记录。

## Kickoff gate

- Status: pending
- Authorized boundary: through phase 3
- [x] Decisions: 用户已认可 Phase 4 的 PI 最小操作/固定写作交付，以及 Phase 5 承接真实运行/目标环境验收；既有研究审阅和费用边界保留，不推断实施授权。
- [ ] Design: 非平凡准备/操作/trace 面板的仓库外 standalone HTML mock 尚未制作与审阅；通过后再开始生产 UI，消费既有 owner 而非定义新工作流。
- [x] Route: Phase 3 已完成；Phase 4 按 4A mock 审阅、4B 最小操作与固定交付、4C 实际客户端验收推进；Phase 5 继续 provisional。
- [x] Verification: `pi-writing-client-walk` 的五项标准及基线/调用/身份资格已明确，尚未执行；T-154 原真实验收保持唯一 owner，Phase 5 依赖其实际通过。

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
- Checkpoint: Phase 2 实现在 `66fd0c1a`、验证记录在 `54bce413`；Phase 3 在 `065fe423` 规划后获 through phase 3 实施授权，3A/3B/3C 及质量复核已完成。2026-11-03 用户认可 Phase 4 范围/验收/证据链，本次只提交规划；下一动作是按后续请求制作并审阅独立 HTML mock。当前 kickoff pending、实施授权仍为 through phase 3，不含 Phase 4 实现、实际构建验收、真实费用或部署。
