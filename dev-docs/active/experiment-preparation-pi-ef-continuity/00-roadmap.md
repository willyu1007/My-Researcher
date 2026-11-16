# Roadmap

## Scope and constraints

### In scope
- T-043 的新子任务，补齐已接受 PI 研究设计到 EF v2 执行规格、已收集结果到 PI 科学收口的交接。
- 首期一个可复用的两单元 HF 模板，沿用 T-154 的 AG News 基线/LoRA 样例验证路径；具体研究问题与主张范围仍须显式审阅，样例结果不代表用户论文获得科学支持。
- 自动完成机械准备、依赖检查、固定版本、现有服务调用和确定性收尾；研究设计、解释及结论边界保留既有接受/审阅要求。
- 规范 API 的只读阶段/阻塞/下一动作与证据追溯，以及固定 WritingEntryPacket、数字表和来源清单的确定性交付，供后续统一 UI 消费。

### Out of scope
- 用户明确先不做 UI、后续统一设计。本任务不做界面、HTML mock、renderer 接入、桌面构建或客户端走查；这些不再作为本任务开工或完成的前置。用户随后明确授权实施 through phase 4；Phase 4 的后端/API-only 边界不授权部署或费用；后续 Phase 5 以已记录的精确部署授权和 HF $3 / LLM $1 综合验收授权为准。
- 通用工作流引擎、第二套进度数据库、多供应商、自动超参搜索、多节点训练、任意规模实验设计、Hub 资产市场与完整写作/出图系统。
- 改写 PI 的科学结论语义、绕过人工研究审阅、导入手工/外部运行数值作为科学证据，或将 HF 预算解释为新的 LLM 执行授权。
- 接管 T-154 原有真实供应商验收、预算账本、传输层或既定部署确认。

### Constraints and dependencies
- 复用 EF 的资产、readiness、ExecutionBundle、Run/Attempt、科学验证与既有 relay，以及 PI 的 Evidence Trust Gateway、Closure、Packet、Claim/Dossier；不建立竞争权威。
- 两单元为首期受支持范围，不作为所有科学实验的通用限制；更多单元另行收敛范围。
- T-154 的 `real-canary-acceptance` 和 `named-local-deploy-confirmation` 由 T-154 唯一持有；本任务的本地开发无需等待它们，Phase 5 真实综合验收依赖其通过。
- 原 HF 调用所需账户材料、预算和 named-local 能力沿用 T-154 的约束。2026-11-14 用户授权真实综合验收，固定本次 HF 累计 $3 / LLM 累计 $1，并要求先做功能闭环、暂缓 Jobs token 轮换；不将该授权推断为具体研究接受或候选补丁已获确认。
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
| Phase 4 产品交付边界 | 当前阶段同时做 UI / 先闭合后端与 API，UI 统一设计 | T-156 负责规范 API、固定写作交付和逐数字追溯；UI/mock/客户端操作入口排除 | decided | User, 2026-11-03 | 用户最新指令“先不做UI，后面UI会统一设计”，取代 `8391796f` 的客户端/mock 范围 | 保留 Human 与科学门、固定来源和恢复要求；不再要求客户端按钮或禁止 HTTP 验收。路线收窄时先重置实施授权；随后用户明确授权 through phase 4。 |
| Phase 4 与真实验收的分工 | 等待统一 UI / 无 UI 的受控 API 验证先行 | Phase 4 用实际 HTTP 入口、隔离持久化后端与受控 provider；Phase 5 用真实 HF API 及 named-local 验收 | decided | User, 2026-11-03 | 同上，结合已确认的 Phase 4/5 真实运行分工 | 两阶段均不等待统一 UI；T-154 原供应商/部署验收仍由其唯一持有，受控结果不冒充真实科学证据。 |
| Phase 4 后端/API 开工 | 仅规划 / 实施第四阶段 | 按调整后的 4A/4B/4C 实施并在验证通过后提交；不做 UI | decided | User, 2026-11-03 | 用户明确“开始实施 T-156 第四阶段，只做后端/API、固定写作交付和证据追溯，不做 UI，验证通过后提交” | Authorized boundary 更新为 through phase 4；不授权 Phase 5、真实费用或 named-local 部署。 |
| Phase 5 验收路线与费用 | 就绪核对、配对部署、真实链路与恢复 | 独立 AG News 两格真实运行和一次显式解释；累计 HF $3 / LLM $1；Jobs 轮换暂缓 | decided | User, 2026-11-14，承接 2026-11-04 规划 | 用户授权真实综合验收，并确认费用、独立验收线及先做功能闭环 | T-154 保有原两项验收；具体 Human 接受、真实源及费用资格仍须满足，不以运行授权代替。 |
| N8 有界复评入口 | 原 CLI 额度/credits / 最小已有 N7 Codex-assisted HTTP 桥 | 仅补齐 N7 debate-admission support；离线验证、提交、重定候选后继续原有界复评 | decided | User, 2026-11-14 | 明确“按最小方案补齐…离线验收通过后提交并重新固定候选，再继续 N8 有界复评” | HF $3 / LLM $1；补齐期间不部署、不启用开关、不提交真实作业；Human 与风险门保持。 |
| 本次真实验收的成功标准 | 追求训练改善 / 验证稳定 EF 相关工作流 | 工作流稳定性优先；正/负/不确定科学方向均如实保留，准确率提升不作为工程验收条件 | decided | User, 2026-11-15 | 明确“目标是搭建稳定的EF相关的工作流，训练本身的效果不是重点”，授权继续新源绑定、前置满足后按计划真实验收、验证通过提交 | 原科学设置、来源门、Human 门和 HF $3 / LLM $1 均保留；不新增调参/追求正向分数的付费运行。 |
| 引用字段版本化修复 | 原地改已接受旧单元 / 现有 API 创建修正版并核对受影响 Human 链 | 后者；原文进 source_statement，概述保留 normalized_statement，保留旧证据/失败 | decided | User, 2026-11-15 | 用户明确“确认修复边界”，接受既定 d9626393 创建/原生引用核对及必要 Human 重审准备 | 授权至创建修正版、六条原生核对和受影响接受链/Human 材料准备；不自动接受新 checkpoint，不改代码/部署/开关/provider。 |
| 独立文献质量审阅入口（新范围） | 为解锁借用/新建采集 Topic / 在现有文献域补只读上下文与无虚构分数的 Human 确认 | 建议后者，复用原质量 owner；先补齐并停在真实 Human 审阅前 | decided | User, 2026-11-14 | 明确“确认并授权到 Human 审阅前”，确认最小方案与停止点 | 无新状态机/迁移/UI/provider；提案确认不等于三篇质量接受；后续配对部署仍归 T-154。 |
| 新候选运行切换 | 更新 capability-off 后端 / 保持现部署仅准备材料 | 切换 a3d17f16 → adcdb4b5 并继续原 N7/N8 | decided | User, 2026-11-14 | 明确“允许上述切换并继续 N8” | capability-off 启动/重启/历史读取已通过；N7 在来源质量门 422 拒绝，未新增 N7/N8 效果；无迁移、开关或 HF/LLM 调用。 |
| 原生输出约束与候选 | 延用 a3 / 最小隔离补齐后重固定 | 默认 ResultAnalysis max_output_tokens=8192、标准计费档；实际冻结输入/报价/剩余额度核对，保留 once fence | decided | User, 2026-11-14 | 用户明确“同意最小补齐并重新固定候选”；原隔离候选 ffb4d4b4 已由本次 N7 桥候选 adcdb4b5 继承 | 原生约束离线通过；原生约束已随 72dfaa7c 配对部署，真实输入费用资格仍开放，不能借其他模型选项放行。 |
| 精确分数修复候选切换 | 保持旧运行 / 切换隔离 8b47c17c | 固定 successor 配对、恢复原 N8 的 N9，准备 package/promotion，Human 处停 | decided | User, 2026-11-15 | 明确“允许切换并继续 N9 准备”；实际启动/重启/历史读取与 N9/N10/N11 通过 | 运行 8b47c17c；86 项迁移/配置/双引用不变，能力/后台仍关闭，无 HF/LLM；value-review-recovery 已通过。 |
| 带条件 promotion 与五组归属 | 保持草稿 / 仅进入 bridge 与 PI 准备 | 接受 promote_with_conditions；五组 owner 为当前用户，Codex 在原任务边界机械核对，科学/工程分别判定 | decided | User, 2026-11-15 | 明确“接受带条件 promotion 与五组归属”；规范决定 201/readback、checkpoint 3078d3e8 decided | 不接受 PI 设计、结论或 provider/开关效果；进入现有人工 PI 准备后，精确 Cycle/frame 05917cd1 单独审阅。 |

| 精确 PI Cycle/frame | 保持 proposed / 原对象 Human 准入 | 接受 05917cd1 并仅准入已有 Cycle；继续具体设计/preview 准备 | decided | User, 2026-11-15 | 明确“接受该 PI Cycle 框架并继续准备”；admission 200/readback human_confirmed，frame/input 不变 | 不接受 preparation、科学结论或开关/费用效果；具体提案和配置前置已整理。 |
| 单开关只读 preview 窗口 | 保持关闭 / 临时仅开启 continuity 后恢复 | 用户已确认并执行一次；启动缺 admission/asset authoring 而拒绝，未发送 preview，原配置已恢复 | decided | User, 2026-11-15 | 用户“确认”；source-rebind-continuity-preview-window.json，49 GET 不变 | 单开关方案不能启动；不得重试或自动扩大启用范围。 |
| 修正 preview 依赖窗口 | 保持关闭 / 临时启用完整三开关闭包 | 三开关只读窗口获确认并完成：preview 200，原配置/49 GET 恢复 | decided | User, 2026-11-16 | 明确“确认”；source-rebind-continuity-preview-three-flag-window.json，原生 preview 60576ad1/source b2b10278 | 只读窗口结束；不据此接受 preparation 或执行其写入。 |
| 精确 preparation 与本地准备窗口 | 保留提案 / 接受 prepare_only 并原生物化 | 用户接受 packet 6a6d78d9 并授权本地落地；同三开关窗口内完成精确确认、原生准备、恢复配置及关闭能力重放 | decided | User, 2026-11-16 | 明确“接受，进入本地准备落地”；两项 POST 201，receipt 0a6962d4、branch a24df6e9、revision 8744a51d，两格/无 blocker | 本地步骤完成；不 drain relay、不启动 HF/LLM、不签发 envelope、不接受科学结论；同 owner/key 恢复。 |

| 整套 EF→PI 流程组织 | 沿现有领域服务收敛 / 新建通用编排层 | 沿已确认原生 owner 路线，按八阶段、三种运行模式、独立 Human 决定与最小验收集合组织；不新增产品状态机 | decided | User, 2026-11-16 | 用户明确“确认方案”；artifacts/phase5c-workflow-design.md，只读落地检查无重要未决问题 | 该次确认仅提交规划；具体 6a6d78d9 已在独立决定中接受，见本地准备行，不推断后续执行/费用/结论授权。 |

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
| 模板和交付范围 | 当前样例只有有界 aggregate 指标；用户后续明确 UI 统一设计 | 表格导出保留 observation/生成规则来源；逐样本重算与通用图形不在首期。原 Phase 4 HTML mock 计划已退出，先提供后端/API 契约。 |


## Task relationships

| Task | Relationship from this task | Owned boundary / exchanged contract | Coordination condition |
|---|---|---|---|
| T-043 | derived-from (child) | 父任务保留 EF 总边界；本任务负责本次准备与 PI 衔接切片 | 同步父任务的子任务关系，不从历史 V1 概念表直接开工。 |
| T-154 | sibling; supplies accepted preparation and depends-on for provider qualification | T-154 唯一负责原 `real-canary-acceptance` 与 `named-local-deploy-confirmation`；本任务负责接受的准备源、解释费用资格与固定写作交付 | a3d17f16 的 hosted intake 已强制本任务 continuity、completed preparation 和 confirmed N7 source；先建立合格输入，再由 T-154 记录其原验收结果，最后本任务完成固定交付。两任务可引用同一合格 Run/Invocation，各自标准分别核对，避免循环等待或重复付费；不转移验收 owner。 |
| T-136 | derived-from (archived) | EF 科学验证 → 可信 REU → Closure → Packet/Claim/Dossier 的既有权威边界 | 保留事实、解释和主张的分工；受影响的历史说明在实施阶段标注适用边界。 |
| T-139 | follow-up (archived) | 既有 owner-root 科学继续入口及其显式受限边界 | 扩展现有入口；旧 D-19/PAI 判断和未组合阶段在本任务实现并验证后再更新为已取代。 |
| T-158 | sibling; supplies contracts to later unified UI | T-156 提供准备/接续、只读状态、固定交付及追溯 API；统一 UI 的布局、接入、mock 和客户端验收不属本任务 | 统一 UI 规划须将对旧 `pi-writing-client-walk` 的依赖改为本任务的后端/API 交付，并在自己的验收中接入客户端范围；实际接管以其记录为准。本轮不修改对方并行草稿，不声称客户端通过或已完成接管；T-156 不反向等待 UI。 |

## Implementation plan

### Phase 1 — Contract and recovery alignment
- Outcome: 使后续第一项实现无需重新决定研究来源、接受边界或恢复路线；本阶段只做只读核对与设计文档。
- Approach: 从真实 PI 设计来源出发，逐字段走到 v2 WorkOrder、现有封存结果和 WritingEntryPacket；按完整用户路径审阅。
- Planned changes:
  1. 明确人工/LLM 设计的接受记录、assertion 与 Cycle 来源、预览内容及 exact 版本映射；不强制再补旧 ResearchWorkOrder 的一套执行手续。
  2. 确定准备接受、中途失败、重放和内容变化的持久化落点与业务键；确认是否需要 schema/migration 或接口配对。
  3. 确定 EF 结果收尾的持久触发、恢复和幂等边界；LLM 调用复用规则与预算独立列明。
  4. 明确两单元模板的输出、必要评测检查、支持/反驳/不确定出口与取数来源；当时的 PI 最小 UI/mock 规划已被用户后续“UI 统一设计”的范围调整取代。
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

### Phase 4 — Backend/API writing delivery and trace
- Outcome: 规范 API 可完成已接受设计到固定 WritingEntryPacket/数字表的受控闭环，并提供可供统一 UI 消费的无副作用查询；每个交付数字都有确定来源，执行、协议资格和研究结论保持分离。
- Approach: 复用原生领域命令、lineage/available-actions/handoff 和 exact owner，补齐只读追溯及确定性导出；不新建通用工作流、科学 writer 或当前阶段的 UI。
- Planned changes:
  1. 明确 project/Cycle/preparation/branch 范围的只读查询，返回阶段、阻塞、可用动作、提案 currentness 和 exact 来源；查询不调用有副作用的 continuation POST，不启动准备/收尾、HF 或 LLM，也不消费 Human 确认。
  2. 对齐准备 preview/accept、exact continue、显式解释及原命令恢复、提案选择/Closure、既有 Claim/Dossier/WritingEntryPacket 的规范 HTTP 命令与读取契约。保留 prepare_only/run_when_ready、standing HF 授权、独立 LLM 执行、强主张 Human、ready-only/currentness 门；不另造客户端或通用 CLI。
  3. 以固定 WritingEntryPacket 为根提供接受设计、协议、WorkOrder revision、Run/Attempt、封存输出、Result/report/可信 REU、解释回执/提案、Closure 与 Claim/Dossier 的 exact 引用及限制；引用缺失明确返回，不能替换为最新结果。
  4. 从既有 owner 生成两单元指标及已验证差值表和来源清单，绑定 observation/comparison fact、Result 内容 hash、单位/精度、选取与转换规则、生成版本/hash。不得从 LLM 文本或调用方 packet_payload 产生科学数字；不扩展逐样本重算、通用统计或出图平台。
  5. 通过真实规范 HTTP 入口、隔离持久化和受控 provider 验证完整路径、后端重启/重放、关键拒绝、只读零效果及旧交付不漂移；记录代码/契约/配置/角色与对象身份及调用计数，复用领域核心，不复制状态全排列。
- Implementation sequence (one phase, three reversible units):
  1. **4A — Read-only trace and command contracts**：明确只读与命令边界、固定来源和所需 shared/HTTP 契约；不制作 mock 或修改 renderer。
  2. **4B — Fixed writing delivery**：补齐 owner-backed 数字表/来源清单及固定交付 API；保留不可变身份和版本，拒绝来源替换。
  3. **4C — Qualify the API path and recovery**：用实际 HTTP 入口与隔离持久化证明完整路径、重启/重放、关键拒绝、无副作用查询及旧交付不漂移。
- Affected boundaries / entry points: 后端准备/科学 continuation/handoff、原 Closure/Claim/Dossier/WritingEntryPacket 服务、owner-backed trace/固定导出、必要 shared/HTTP 契约；不改 desktop/UI、样式或生产 Prompt/模型路由。
- Dependencies: Phase 3 已完成；用户明确 UI 后续统一设计，本次路线不需要 HTML mock/客户端构建或 T-154 原真实验收。用户现已授权实施至 Phase 4；不触碰 named-local 或真实费用。
- Exit criteria: `pi-writing-api-delivery` 的五项标准全部通过：完整 HTTP 路径、只读与恢复、关键拒绝、固定交付/取数、科学语义。不以仅存 payload 或预置完成 Packet 证明闭环；实际 HTTP/数据库记录、配置和基线明确。受控结果不计为真实 HF 或论文结论证据；客户端未验收不能标成通过。
- Verification: `pi-writing-api-delivery`，对应 A6 及受影响的 A8；原 `pi-writing-client-walk` 因 UI 明确出范围而撤出本任务，不是通过或简单更名为 API 通过。
- Recovery: 关闭新增组合效果后保留历史查询/固定交付和既有取消、原回执恢复能力；缺失或不匹配来源明确阻断新交付，不回退 legacy scientific writer。
- Result: 4A/4B/4C 在 `04740f25` 已实现并通过 `pi-writing-api-delivery`；实际 HTTP 的负结果闭环、精确范围拒绝、只读零效果、并发交付、同项目后续 Run/新 head 与独立进程重启重放均验证。A6 关闭；A8 的源码/shared/HTTP/文档部分通过，仍随 Phase 5 的 named-local 配对部署/全任务收敛保持开放。无 UI、真实费用或目标环境改动。

### Phase 5 — Real integrated acceptance and convergence
- Outcome: 在 named-local 通过规范 HTTP 完成一条从已接受设计到固定 WritingEntryPacket 的真实 HF 路径，验证恢复和部署配对，收口 A7/A8。范围限定 AG News base/LoRA 两格与现有后端/API。
- 5A — 就绪核对：固定候选 commit、目标环境和验收业务起点。逐项核对 T-154 两项证据对候选版本的适用性，以及 HF 账户、材料、预算、部署清单与恢复方案。产出可审阅的执行条件和待补项。
- 5B — named-local 配对部署：取得目标环境变更授权后，确认 PostgreSQL 17.x、pgvector、数据库身份、备份和迁移状态。配对后端、shared/API、两项 receipt 迁移、运行配置、`.ai/llm` 和版本化模板，回读实际运行进程和加载配置。部署确认同时要求验证历史读取与关停边界。
- 5C — 真实链路与恢复：真实综合验收已获授权；先建立独立 AG News 的真实来源/接受链及本任务的 continuity/preparation 输入，不等待 T-154 完成后才创建其必需来源。T-154 随后验证原供应商/Claim-Dossier 项；本任务消费其适用结果并完成固定 WritingEntryPacket，尽量复用同一条合格两格 Run 和一次显式 ResultAnalysis。首选在 HF Job 外部 ID 已落库、作业尚未结束时重启，恢复原 Attempt/Job；交付后重放原命令并核对 JSON/CSV 与实际调用计数。验收收口再同步 T-043。
- 5C 解释费用前置 — `llm-acceptance-cost-bound`：a3d17f16 只有抽象 output_budget，没有传入原生输出 token 上限，不能证明本次累计 $1。用户已确认的最小补齐是在现有 OpenAI override 类型/schema/允许字段及 `.ai/llm/paper-implementation` 配置中支持明确 `max_output_tokens`，固定 8,192；不新建全局费用系统。以冻结输入的保守 token 上界、执行时报价和已发生 embedding 费用证明一次请求最坏成本低于剩余额度，保留现有一次发送 fence；未知报价/超界/歧义不发送或不补发。先审阅配置影响并固定新候选，再做离线 wire/拒绝核对及真实解释。原生约束已在隔离 a3 基线上通过离线验证并固定候选 `ffb4d4b4`：默认 ResultAnalysis 使用独立 named call，max_output_tokens=8192、service_tier=default；其他模型选项/PI 调用不获得此约束。gateway 与 once fence 不变。实际输入在 EF 合格结果封存后冻结，按当前报价和剩余额度核对后才发送 ResultAnalysis；该核对不前置到首个 HF Job。此项实际费用资格仍开放；原生输出约束已随 72dfaa7c 配对部署，不把输出上限或 fixture 当成 $1 整体验收。
- N7 HTTP 补齐收口：候选 `adcdb4b5512feab8d160bf36c135fba7b6bda4d1`（`codex/t156-n7-support-http`，基于 `ffb4d4b4`）仅增加五个 N7 HTTP/测试/OpenAPI 文件；聚焦内存 HTTP、原生 PostgreSQL 恢复、类型检查与独立代码审查通过。无部署、开关、迁移、HF/LLM 请求。候选不包含 main 后续 T-157 的 N7 v2 改造；此处证据只适用于隔离候选，不推断已完成 main 整合或新政策验收。此候选随后经用户明确授权完成 capability-off 配对部署；原生 N7 因来源质量未激活而拒绝，原 N8 反馈保留为历史；后续质量/引用修复与新源接受已完成，新链使用自己的原生价值输入，不将旧反馈嫁接到新合同。
- 5C 来源质量入口补齐（实施收口）— [最小提案](artifacts/phase5c-source-quality-review.md)：先通过文献域读取/人工复核的现有质量 owner 补齐独立 HTTP 入口，quality_score 可保持 null，冻结来源身份并拒绝旧上下文，离线/审查通过后提交并重新固定候选；按本轮授权，以关闭能力边界配对部署，停在真实 Human 审阅前。确认真实三篇质量后再以原 N7 logical attempt 恢复原 T1/T3 → N8 max_steps=1；不从故障直接跳到 N8，也不自动赋予来源质量或科学接受。此最小范围已获授权，原 budget/provider/Human 边界保持。`source-quality-review-entry` 已在 72dfaa7c 离线/代码审查及 capability-off 部署通过；本单元到实际 Human 前停止。`source-quality-human-acceptance` 随后已获用户明确接受并记录；`literal-source-quote-repair` 与新链 `value-review-recovery` 均已完成，后续 promotion/PI 接受仍单独进行。
- 5C 引用修复结果 — 用户已确认版本化恢复边界，现有 API 单次创建修正版 map aaa0b54b，六条原生 packet resolve 均 200/exact_match。原未发送 d9626393 仅经一次过时 Human 状态摘要修正为实际请求 a9fd807b；原文/角色/范围不变。新 evidence_landscape checkpoint 93d8e6d8 / packet 25893cf8 随后已获用户精确接受并规范记录，旧接受保留；原 Need/N7 仍引用旧源，原 workflow/packet 未改。随后按 owner 检查新源适用性及必要后续重审，不将原反馈/接受自动迁移到新合同。
- 5C 绑定核对结果 — `literal-source-quote-repair` 已通过：旧 Need/切片/N7 保留旧 map/单元身份，新的同一工程需要 8c953ee4 经确定性 readiness/support 和精确 Human 确认形成 ValidatedNeed 596cc84b；新 bundle/N1/N2/N3 通过，N4 草稿与 N5 精确选择形成切片 ad59791d，N6 50491c31 / N7 0f3ad15b 已按新源生成，packet 35832eab 已精确 Human 接受。旧 N8 仅留历史；随后新链 value-review-recovery 已完成，不嫁接旧反馈/接受。工程稳定性为主，训练改善不作通过条件；科学方向仍按固定协议分类。
- 5C 价值衔接收口 — 新 N8 原生返回 T1/T3；N7 HTTP readmission 在真实合格来源上通过，保留同一已接受 0f3ad15b / 807dce4d，随后单次有界复评 admitted_with_warnings，分数 61.1111 / confidence 0.65 / originality 5 不变。N9 因 Decimal(5,2) 往返将分数读成 61.11 而拒绝；未生成 package。既有 payload 已保存精确值，最小 repository 读取修复 8b47c17c（main 073fedb3）已离线验证，不改哈希、分数、schema 或历史记录。用户随后明确授权并完成 8b47c17c 配对/重启/历史读取，显式 retry N9 复用同一 N8 通过，N10/N11 物化后 v1b complete；完成继续零步骤/owner 不变。无重新付费/抬分/重建源链。详见 artifacts/phase5c-value-review-recovery.md。
- 5C promotion 准备 — 新 snapshot e9888cef / hash 1296f782，当前 N2 support 00cbaf27、dossier 8a23009b、N3 gate 8e3abfa2 已原生通过，ready_for_human_decision / promote_allowed=true / blockers=[]。四角色为当前 Codex 顺序准备，不是独立评审。五组条件恰好覆盖 25 material findings + 2 accepted counterevidence refs，用户已精确接受五组归属并记录 promotion fde233eb / checkpoint 3078d3e8；bridge/topic handoff 与精确重放通过。只允许准备 PI，不接受设计/结论或触发 provider，见 artifacts/phase5c-promotion-human-review.md。
- 5C PI 准备 — 不触发缺产物时会调用 LLM 的三个便捷 handoff；使用既有人工写入口（created_by=llm，无虚构 runtime artifact）准备 Motive/Trace/Board/ValidationCycle。首个 primary 仅按原 not_required 政策技术准入，三条断言未检验；六来源 board 是 partial planning support。Cycle 601dd438 的精确 frame/criteria/budget 审阅包 05917cd1 已获独立 Human 接受并原生准入，完整 trace 保留；具体 prepare_only 设计提案已固定，本地映射通过。原生 preview 409 指向关闭的 continuity；用户随后确认单开关只读窗口，但启动因缺 v2 admission/asset authoring 退出，未发送 preview，已恢复原配置并核对 49 GET。随后用户确认的完整三开关只读窗口已返回原生 preview 60576ad1 / source b2b10278，schema/hash/语义图一致并恢复原配置及 49 GET。用户随后明确接受精确 preparation 6a6d78d9 并授权本地写入窗口；确认/接受 201，receipt 0a6962d4 完成两格 WorkOrder，并恢复原配置/核对关闭能力重放。科学状态等待原 relay 物化 EF Run；真实费用/控制窗口仍须原前置，不把本地成功当成真实执行资格。该路线属于已有人工设计准备边界，不新增代码、HTTP 入口或状态机，不声称普通 LLM 编排自动化已验收。
- Dependencies: Phase 4 已通过。T-154 独立持有 `real-canary-acceptance` 和 `named-local-deploy-confirmation`，结果受候选变更影响时由 T-154 补证。共用部署窗口或底层记录时分别确认各项事实。T-156 的真实链从本次接受的设计绑定开始。环境变更、开关、HF 和 LLM 费用按各自授权执行。
- 当前恢复依赖已满足：T-154 **0a02fe51** 的 `named-local-backup-restore` 覆盖已接受 preparation 0a6962d4 / revision 8744a51d 的当前 86 项迁移与外部来源；仅消费这一恢复结果。原 8b47c17c 只有 GPU 科学模板的缺口已由固定 CPU 后继补齐并配对到目标，见下一项；独立诊断的具体 preparation 尚未接受/落地，不能借用科学 binding 或降低来源门。诊断、有效额度/实时余额、全局执行窗口和真实供应商资格仍由 T-154 持有；本任务 A7/A8 与实际输入 LLM 费用项不因此通过。
- 诊断补齐输入：T-154 **9711c7b6** 提供隔离候选 **6770c412** 的固定 CPU 模板离线资格及旧基线失败限制。旧科学四 hash/receipt 不变，诊断原生收集不生成科学证据；其后 **bbfb9a61** 已完成 6770c412 的关闭能力配对/重启/历史、固定三文件上传和 $10 余额/零 Jobs 核对。其后 **30ef6c6c** 记录用户独立接受框架 **d8f2e2cf**、原生 Cycle c0405643 / trace 496d1443，以及 6770c412 三开关只读窗口：preview 916d8225 / source 4e5a3d9c / plan 03ebf0c6 重启相同，53 项读取/原配置恢复通过。用户随后授权任务闭环且不再逐机械步骤停问；T-154 **71b0672e** 已将精确 preparation **c711a151** 落地为 receipt 073cf13c / revision cb9eee4f，确认消费一次、重启/关闭能力精确重放复用原 owner。这些结果不替代 T-154 原真实供应商验收，不关闭本任务 A7/A8、启用后的恢复或实际输入 LLM 费用项。
- Exit criteria: 两个 T-156 验收项均通过。固定交付的每个数字可回溯到合格 Result、协议和原始 HF 输出身份。重启、查询及重放保持原身份与交付，零新增外部调用或重复 canonical 证据。执行状态、协议资格和结论分别记录。负结果或不确定结果可通过链路验收，前提是原科学及写作门均满足。
- Verification: `literal-source-quote-repair`、`value-review-recovery`、`manual-pi-api-contract-alignment`、`llm-acceptance-cost-bound`、`integrated-hf-preparation-to-writing`、`named-local-continuity-deploy-confirmation`，以及上述 T-154 依赖。
- Recovery: 先关新增 intake；continuity 关闭会使尚未首次发送的 submit 在源门失败，不能把它视为可恢复暂停。已发送作业保留 control/background、必要科学封存、reader 和秘密引用，继续发现/取消/收集/结算与 relay，终态后再停止 worker。保留迁移和证据。

## Kickoff gate

- Status: ready
- Authorized boundary: through the already approved repaired-source/Need/slice/N7/value/promotion/Cycle preparation and conditional Phase 5C real integrated acceptance, HF cumulative $3 / application LLM cumulative $1. Exact 6a6d78d9 Human acceptance plus the same-candidate three-flag local preparation/write/restart/replay window are explicitly authorized and complete on 8b47c17c; original configuration is restored. The complete-flow organization is confirmed. Relay/control/provider execution still requires the original current-source recovery, scoped window/envelope and other prerequisites; this local landing adds no automatic execution, new fee, interpretation or scientific-conclusion acceptance. No unrelated code/UI scope. User “继续” subsequently advanced T-154-owned exact 6770c412 capability-off pairing and fixed diagnostic upload, now recorded at bbfb9a61. The user subsequently explicitly confirmed/authorized d8f2e2cf: one diagnostic Cycle/trace/admission and the same-candidate three-flag read-only preview/restart/restore are complete (T-154 30ef6c6c). The user subsequently authorizes task closure without repeated mechanical approval stops; exact c711a151 preparation is accepted and natively complete (T-154 71b0672e). Continue the frozen conditional real acceptance route and necessary controlled operational windows within HF $3 / application LLM $1, keeping original source/design/scientific/currentness/budget/at-most-once/trace guards. Unknown conclusions or material research scope/budget changes are not preaccepted.
- Completed authority: the quality-entry implementation/deployment and exact 6ae91455 Human quality confirmations are complete. HF $3 / LLM $1 standing ceilings persist. The user has separately confirmed versioned accepted-source repair/currentness preparation on 2026-11-15; old frozen N7 inputs and Human decisions remain historical and are not rewritten or automatically copied to new hashes.
- Prior execution authority remains recorded: the bridge and explicitly authorized capability-off adcdb4b5 deployment are complete; cumulative HF $3 / LLM $1 standing ceilings are unchanged. The user separately approved the source-quality route through deployment and pre-Human material preparation, then accepted exact packet 6ae91455. That later decision grants paper-level quality endorsement with null scores; it does not fix literal-source fields or accept a new evidence hash.
- [x] Decisions: 用户已确认并完成独立来源质量 HTTP 路线，随后明确接受精确三篇质量包；用户另已确认引用版本恢复边界；后续精确 Human 决定仍单独取得。
- [x] Design: 质量入口与三篇 Human 确认已通过；六条旧 source_statement 不能满足原引用完整性。通过既有 API 创建源于 d9626393 的 a9fd807b 修正版、逐条原生核对，再核对受影响接受链；保留旧记录，不自动继承 Human 决定，不改校验门或科学范围。
- [x] Route: 先做独立于研究源的最小费用补齐；再完成 AG News 的真实 Human/N7/PI 接受及 preparation，按实际 hosted gate 衔接 T-154 验收和本任务交付。缺源/缺费用资格时不产生真实提交。
- [x] Verification: 新 `pi-writing-api-delivery` 的受控 HTTP/native PostgreSQL 验证已通过；T-154 原真实验收保持唯一 owner。旧 UI 走查未通过，也不作为本任务前置。

## Risks and recovery

| Risk | Detection | Mitigation | Recovery / rollback |
|---|---|---|---|
| 为自动化另建计划或进度权威 | 同一设计/Run 有独立可写状态或重复工作单 | 预览为既有来源投影，正式接受落入既有领域对象 | 停止组合入口，按领域记录恢复。 |
| 预览和实际执行漂移 | 来源、资产、协议、参数或预算与接受快照不符 | 消费时核对 exact 引用；实质变化重新审阅 | 保留历史版本，拒绝开始新运行。 |
| 恢复导致重复云创建或 LLM 费用 | 相同业务请求产生额外外部调用 | 复用既有去重、持久化完成记录与预算边界 | 停止新增效果，先核对现有作业/调用，不盲目重试。 |
| 协议通过被解释为论文结论成立 | 样例主张或统计边界被扩大 | 分离来源、规则验证和研究解释；保留所有出口与限制 | 阻断 Claim/Dossier 就绪，回到解释审阅。 |
| 两任务相互等待或重复验收 | 混淆实际准备输入依赖与原验收 owner | hosted 源门要求本任务先提供合格 preparation；原供应商验收仍由 T-154 记录，再供本任务固定交付使用 | 复用同一合格运行证据，分别判定标准；不增加一次付费 Run 来人为分割任务。 |

## Phase closeout

- Review: 检查用户路径、来源映射、跨事务恢复和费用/研究权威边界；只运行影响范围对应的检查。
- Record update: 状态、当前阶段、架构、验证结果与基线、T-043/T-154 交换边界同步更新；历史未实现边界只有在实现并验证后才标注被取代。
- Checkpoint: Phase 4 API delivery and repaired-source/Need/slice/N7/value/promotion/PI frame remain qualified at their recorded boundaries. Exact science preparation 6a6d78d9 is independently accepted and complete as receipt 0a6962d4 / revision 8744a51d, restart/disabled replay stable; EF Run awaits relay. Current-source recovery is supplied by T-154 0a02fe51. Its bbfb9a61 now qualifies capability-off 6770c412 pairing/restart/51 unchanged GETs and exact diagnostic code commit 5b18ba61, with current $10 credit and zero Jobs. T-154 30ef6c6c records accepted diagnostic frame/native Cycle c0405643 and native preview 916d8225/source 4e5a3d9c, restart-equal and 53 GET/config restoration stable. T-154 71b0672e then records exact diagnostic preparation c711a151 complete as receipt 073cf13c/revision cb9eee4f with consumed confirmation and restart/disabled replay proof. No live provider effect yet; current recovery/envelope/controlled window follows under user task-closure authorization. Scientific code pin/owners and original configuration remain unchanged. T-156 A7/A8, actual-input LLM/fixed delivery and T-154 original provider acceptance remain open; old-baseline suite limits remain explicit.
