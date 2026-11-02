# Architecture

## Context and current state

Baseline: `05eca913` (application source unchanged from `3ba89e93`), read-only source inspection on 2026-11-02. The design below is the Phase 1 planning result, not implemented behavior or named-local/HF acceptance.

| Boundary | Existing authority | Gap relevant to this task |
|---|---|---|
| PI design → execution | `paper-implementation-experiment-planning-runtime-service.ts` outputs candidates for the legacy ResearchWorkOrder; its bridge records motive/assertion/proposal refs | No production composition was found that deterministically maps accepted design content into the v2 executable WorkOrder. Shared project/Cycle identity alone does not prove that mapping. |
| Preparation → Run | EF v2 authoring, readiness, bundle freeze and materialization already exist | The canary README still requires manual dependency-order authoring and reference filling. |
| Scientific continuation | `paper-implementation-scientific-continuation-owner-state-reader.ts` and stage resolver derive state from owners | Reader still checks D-19's 23 dependencies / 17 metrics; resolver names PAI despite T-154's HF execution path. |
| Collection → validation | Real-provider worker seals scientific sources; EF exposes source-identity result generation and batch validation | Scientific continuation reports this boundary as not composed; the worker does not itself drive these scientific commands. |
| Evidence → writing | Trust Gateway, relay, ResultAnalysis, Closure, Packet, Claim/Dossier and WritingEntryPacket exist | Continuation stops at multiple handoffs. Desktop does not expose the full new workflow; complete article figure/number binding is not shipped. |
| Human acceptance → durable command | `HumanConfirmationRecord` supports `work_order_admission`, reviewed refs/hashes and single-use consumption | Existing `consumeHumanConfirmation` deliberately consumes before a separate authority write; failure can burn the confirmation. New preparation acceptance must bind confirmation and command atomically. |
| Repeated ResultAnalysis | Runtime accepts a stable run ID; artifacts have a unique runtime identity | `run()` invokes the provider before writing artifacts; duplicate artifacts return 409. A stable run ID or prompt cache alone does not prevent repeat charges. |
| Preparation replay | Asset freeze has business/content replay, lifecycle uses projection CAS, bundle freeze is atomic | Draft create rejects an existing identity and lifecycle commands have no general business replay key. A composition must reread and verify native state before retrying. |

Maintained implementation owners are under `apps/backend/src/services/`, shared contracts under `packages/shared/src/research-lifecycle/`, and desktop consumers under `apps/desktop/src/renderer/modules/`. T-154 and the live source supersede historical broad EF V1 designs where they disagree.

## Settled design and boundaries

- 首期一个可复用的两单元 HF 模板，复用 T-154 的供应商和样例；研究设计与结论边界显式审阅，机械准备和收尾可以自动化。
- PI 拥有研究意图、assertion、设计接受与解释/主张；EF 拥有可执行协议、固定输入、实际运行、收集和科学比较事实；两边通过 exact 引用和现有事件衔接。
- 预览从 PI 已接受设计与选定模板/资产推导；正式接受落在现有领域权威，不新建平行计划或工作流状态。
- 单一生产科学证据入口继续是 EF 来源封存/验证及 PI Evidence Trust Gateway；真实运行身份、固定版本、消费时 readiness 校验、完整批次、服务端 hash、head/currentness 和 Closure 水位检查保持有效。
- 技术执行成功、协议合规、支持/反驳/不确定分别判定。运行代码和评测实现的正确性、数据划分及模板所需统计检查单独验证，真实 provider 与 hash 不替代它们。
- 解释可由既有 runtime 提议，LLM 不创造科学数值或覆盖比较事实；研究设计、解释接受、Claim 边界与既有强主张确认不得被继续命令推断。
- HF 持续预算授权只覆盖约定的 HF 效果；LLM 执行需独立具备权限/预算。无新费用授权时可准备输入并返回明确下一动作。
- 恢复从已持久化资产、接受记录、Run/Attempt、collection、Result、validation 和 PI authority 重建；对已完成效果重用，不依赖内存回调作为唯一交接凭据。

### Preparation responsibility

| Preparation | Automation boundary | Evidence safeguard |
|---|---|---|
| Assets and pins | 查找并复用已确认项，解析具体版本、校验摘要和实际依赖 | 多个实质方案由研究者选择；不能自动补写未知数据权利。 |
| Protocol and cells | 根据已接受设计与模板生成预览 | 主要比较、指标、分析规则和出口的来源明确；实质变化重新审阅。 |
| Freeze and readiness | 自动调用既有 authoring/freeze/lifecycle/readiness 服务 | CAS、幂等、服务端 hash 与 validator capability 校验保留。 |
| Execution and scientific finalization | 授权内提交/恢复，来源封存后生成 Result、整批验证并 relay | provider 去重、预算、超时、来源一致性和完整性不得降级。 |
| Interpretation and writing delivery | 准备权威上下文、复用已完成语义调用、组装固定交付引用 | 负/不确定和失败身份、Claim ceiling、forbidden overclaims 与历史范围保留。 |

## Interfaces and contracts

### Design source and executable mapping

- 输入明确指定 project、admitted Cycle、branch key、模板版本，以及设计来源；不按“最新一条”自动选择 Cycle/研究分支。
- 设计来源使用判别联合：`admitted_experiment_design` 指向既有 passed/admitted final runtime artifact、admission、候选 ID 与内容 hash；`human_authored` 携带有界的人工设计正文。后者也经过同一准备预览和 Human 确认，不伪造 runtime artifact。
- PI 读取 Cycle 的 validation frame、context 与目标 assertion 正文/版本，重新计算相关语义快照 hash。选中 assertion 必须属于该 Cycle；runtime candidate 的研究对象、设计正文与当前目标相容，blocking critique/未解决异议不能在转换中消失。
- `admitted` runtime 仅证明运行产物通过产品校验，不代表 Human 已接受研究设计。首次准备接受必须有显式 Human 记录；后续继续不再逐节点请求确认。

| Source meaning | Executable target | Required check |
|---|---|---|
| Cycle、assertion、设计来源/候选及研究范围 | 准备回执的 immutable source binding；WorkOrder 的 `preparation_binding` | 同项目/Cycle、精确正文与版本、Human 覆盖；不仅比对 UUID。 |
| 有界研究目标与 primary/baseline 角色 | `branch_frame`、WorkOrder `title/objective`、按序 exact cells | 模板规定两单元角色；不能将比较方向或结论边界反转。 |
| 数据、模型、代码与环境选择 | Dataset/Policy refs、ExecutionBundle v3 repo pins、镜像和锁摘要 | 必须是可定位版本；未知/有歧义时阻断，不回退到 mutable main/latest。 |
| 指标、划分、分析与三种研究出口 | Metric/Benchmark/EvaluationProtocol 及 result contracts | 只编译已有 exact validator 支持的规则；不擅自删除不支持的规则。 |
| 硬件、时限、尝试上限 | resource/run policy → TaskSpec | 使用 T-154 intake 的实时价格与预算预留；预览费用为估计，不能授予新预算。 |

- 首个模板固定为 AG News 的 baseline/LoRA 两单元分类比较，模板和映射器均有版本与内容 hash。参数有显式允许范围；不将任意 LLM JSON、shell 或任意指标规则直接编译成执行计划。
- 不强制创建旧 ResearchWorkOrder。现有设计候选可提取其研究正文与来源，旧 bridge DTO 不再作为新准备路径的必需执行对象。

### Read-only preview and accepted preparation

Planned HTTP surface (not yet implemented):

| Command | Input / result | Effects |
|---|---|---|
| `POST /paper-implementation/projects/:project/validation-cycles/:cycle/experiment-preparations/preview` | 设计来源、模板、选定材料；返回规范化 intent、材料依赖图、条件/输出/预算说明、blockers 与 `preview_hash` | 只读；无 canonical 写入、token 读取、LLM 或云作业调用。首期输入未给出的 pin 必须先由有界资源解析得到具体版本；不能把解析假设当事实。 |
| `POST .../experiment-preparations` | 原 intent、expected preview hash、business key、Human confirmation ref | 服务端重建预览并核对来源；事务内消费确认并建立接受回执；随后执行可恢复的本地准备。不会创建 HF Attempt。 |
| `GET .../experiment-preparations/:id` | 回执身份及从领域 owner 读取的实际结果/阻塞/下一动作 | 只读；不另存一份业务阶段。 |
| Existing `POST /paper-implementation/scientific-continuations` | 原 project 入口保留；新增可选 exact Cycle/branch/preparation 选择 | 有界继续已接受的机械命令。多个有效选择须由用户指定；研究/费用边界仍停留。 |

- 预览 hash 覆盖研究正文/来源、模板与映射器版本、所选既有 exact refs、新资产的规范化内容与依赖节点、代码/数据/模型 pins、单元、协议、输出、运行限制和 `execution_intent`；排除观察时间与纯展示信息。`execution_intent` 默认 `prepare_only`；用户可在同一次预览审阅中显式选择 `run_when_ready`，授权在既有 HF 预算内首轮运行，不另增逐单元确认。
- 新资产尚无 server-generated revision ID，不能假装预览已经拥有所有 canonical refs。预览固定其语义依赖图；准备完成后服务端解引用实际冻结图并按同一语义投影核对，再绑定完整 exact refs。预览语义 hash 和最终 canonical plan hash 分工明确，不能直接把不同 hash 当相等。
- `HumanConfirmationRecord` 使用现有 `work_order_admission` scope；`target_refs` 覆盖当前 Cycle 与准备预览，`reviewed_sources` 必须覆盖 preview hash 和设计来源 hash。记录创建本身不证明覆盖正确；接受端重读、核对 actor=human、active、未消费、scope、具体来源与版本。
- 新增窄用途 `PaperImplementationExperimentPreparationReceipt`：project/Cycle/branch/business key、immutable intent/preview/source hashes、Human confirmation ID、最终 admission/revision ref、命令 lease/fence 与末次诊断。业务键按 project/Cycle/branch 唯一，确认 ID 单次占用；同键异内容冲突。回执记录已接受命令及其结果，不保存运行阶段或研究结论。
- 消费 Human 确认与插入接受回执使用一个 PI 事务；确认 ID 与回执有约束。事务失败均回滚，不能直接复用当前跨调用 consume-before-write helper。完成响应丢失先按业务键找回已接受命令，同内容重放不因确认已消费而再次拒绝。
- 接受和最终 admission 的 PI 事务内重读相关研究源摘要、Cycle 状态与关闭边界；HF/LLM 或其他网络调用不放在事务里。EF readiness 与撤销跨域变化继续由冻结/物化/执行消费时重验，发生变化时允许已接受命令显示 blocker，不通过旧预览放行。
- 回执完成与 v2 admission/revision/cells/outbox 在 PI 的同一事务中提交；适配既有 repository admission 核心，业务服务不直连 Prisma。最终 WorkOrder 增加可选、服务端拥有的 `preparation_binding@v1`，绑定回执、Human 记录、接受来源/preview hash 和实际映射摘要，参与现有 canonical hash。
- raw admission HTTP 不能声明该服务端 binding；旧 T-154 请求不带此字段仍按原规则运行。它们不被标记为经过新设计映射，也不构成第二科学证据入口。

### Preparation recovery

| Interruption or conflict | Recovery rule |
|---|---|
| 接受事务未提交 / 响应丢失 | 无回执则尚未接受；已存在同键同内容回执则恢复它，不重新消费确认。 |
| 创建 draft 已提交，freeze 未完成 | 使用回执确定的 logical ID 查原生 identity，核对类型/内容/来源，再使用原 CAS 版本和稳定 freeze business key；同 ID 异内容阻断，不能覆盖用户 draft。 |
| freeze 完成，后续生命周期未完成 | 通过原生 freeze receipt/content replay 找到 exact revision；读取 lifecycle projection。已达到预期状态则重用，只对缺少的合法跃迁做 CAS；revoked/deprecated 不自动重新激活。 |
| 下游 Benchmark/Protocol/Bundle 尚未完成 | 依赖顺序继续，使用已经解析的 exact refs。bundle freeze 原子生成 revision/lifecycle/readiness，重放先找已冻结结果。 |
| 准备完成，admission 提交前中断 | 重读源与实际冻结图，重新核对语义映射和 readiness；PI 原子写 admission 和回执结果，relay 接管 Run 物化。 |
| 源设计、模板或研究条件已变 | 在首个 admission 前阻断并要求新预览/确认。已提交结果仍可历史重放，后续新效果另做 currentness/撤销检查，不能改写已接受 intent。 |
| 两个调用并发恢复 | 接受回执短 lease/fence 串行化组合；native CAS、唯一约束和业务 receipt 再兜底。租约过期可重试本地幂等操作，旧 holder 无权完成回执。 |

- 准备不创建云作业；部分完成资产保留可定位来源且按需复用，不在失败回滚中删除可能已被引用的资产。
- provider 提交继续走 T-154 的 start/intake 与预算账本。只有已接受 intent 包含 `run_when_ready`、回执仍有效且现有 HF 授权足够时，继续入口才提交首轮；`prepare_only` 返回下一动作。单元执行失败后的重试或扩大资源不由普通继续请求默默产生。

### Scientific finalization and semantic calls (Phase 3, planned)

- EF 新增有界 finalizer read port，只扫描带有效 preparation binding、已接受接续意图的 Run 的已收集 real-provider scientific sources 与缺少的 Result/report；不自动接管旧 T-154 手动运行。复用既有 provider scheduler 的持久 drain 周期装配，不增设外部队列或另一工作流表。collect 完成后的即时唤醒仅用于降低等待，重启/下一 tick 的 owner 扫描负责补齐。
- 每个 source 的结果生成使用现有精确键 `${source_output_id}:generate-scientific-result@v1`。整批按 run ID、manifest hash 和冻结协议形成稳定 validation key；缺单元、重复/歧义来源、非 current head、来源不合规或未知规则返回具体阻塞。
- 不假装将外部收集到 PI Closure 做成大事务。collection+sealed source、每个 Result、validation+candidate+outbox、PI gateway inbox+REU、Closure+outbox、Packet 各用其既有原子提交与幂等边界恢复。
- 已有 passed/failed/unsupported 报告均作为完成的验证事实读取；failed/unsupported 不反复验证或通过重跑“变绿”。负/不确定关系可在协议合规时形成真实证据，和验证失败分别处理。
- 已接受准备回执由继续入口及既有后台 drain 补齐本地步骤。持续开关关闭时不启动新准备/语义调用；HF 控制 drain、取消与现有恢复 API 保持独立。
- ResultAnalysis 需要稳定的 product-owned invocation identity，至少绑定 project/Cycle、closure watermark、源证据/协议、输入快照、模型路由/参数及 prompt/schema 版本；通用继续不能凭相同 run ID 直接再调现有 `run()`。
- Phase 3 增加窄用途 `PaperImplementationScientificInterpretationInvocationReceipt`：唯一 invocation key、规范化请求 hash、dispatch fence、已提交响应/role artifact ref、完成的 runtime/admission refs 和歧义诊断。调用前持久 claim；已完成先返回既有结果；响应已持久化而后续记录失败时只重放本地记录。
- 已标记 dispatch 但无可核对响应/完成记录时按 `ambiguous_external_effect` 停止，不靠租约到期自动重发。人工核对后方可建立显式新尝试并计入独立 LLM 预算。既有有界技术重试仍必须被当前调用预算覆盖；不承诺外部服务具有未提供的 exactly-once 语义。
- ResultAnalysis 草案继续走既有接受机制；Closure 的 disposition 与出口仍由冻结主要比较事实推导。解释/Claim 语义审阅和强主张 Human 确认不能被自动继续伪造。

### Template, client and writing trace

- 第一模板沿用固定 AG News 数据划分/抽样、seed、base/LoRA 对照、exact-match normalization 与整数 ppm 结果。准备明确显示训练/评估分离、基线与微调差异、主要比较方向、三种出口和代码/环境 pins；缺少这些信息即 blocker。
- 保留模板的有界评测资格检查：固定输入的 normalization/accuracy 黄金结果、抽样/划分与两单元映射一致性、产物 schema/source binding。当前样例未要求 CI 或逐样本预测 artifact，只能支持其已声明的有界结论；要求额外统计/工件时必须另立协议版本并具备 validator，不得隐式降级。
- 首期交付的数字表为两单元指标和已验证差值：附 observation/result/protocol/closure/Packet refs、单位/精度、选取/聚合规则和导出器版本/hash。它提供精确取数来源，不宣称能从未保留的逐样本输出独立重算训练结果。
- PI 复用现有项目页增加准备预览/接受、阶段/阻塞/下一动作与 trace detail；这是非平凡面板，Phase 4 生产 UI 前需要仓库外 standalone HTML mock 审阅。准备入口出现的第一阶段即在 shipping-configuration 客户端走查。
- WritingEntryPacket 继续固定 Dossier ID/version/hash 与 claim trace。新增表格来源清单由 owner 结果生成并随固定导出引用；调用方 `packet_payload` 不能变成新的科学数字权威。

## Phase 2 realization

- Shared contract：`paper-implementation-experiment-preparation-contracts.ts` 定义 intent、preview/semantic graph、acceptance、receipt 与 server-owned binding。调用方明确传入 `prepare_only` 或 `run_when_ready`；提供 commit、image digest 和 checksum manifest，不在 preview 中读取 HF token、解析移动分支或调用 LLM。
- `ExperimentPreparationService` / `PrismaExperimentPreparationRepository` 在 RepeatableRead 中取来源，在 Serializable 中原子消费 Human 确认和写接受回执。确认同时覆盖 Cycle、preview target，`reviewed_sources` 分别以 `experiment_preparation_preview:<preview_hash>` / `experiment_preparation_source:<cycle_id>` 绑定对应 hash。runtime admission 单独不算 Human acceptance；预览显示设计 runtime provenance。
- `experiment-preparation-template.ts` 给出带符号引用的完整准备语义图；materializer 在任何资产写入前及实际冻结图形成后，均与**已接受**的 semantic plan hash 比较。实际 exact refs、bundle 和来源 hash 留在 WorkOrder binding；旧无 binding 的 canonical hash 逻辑不变。所有 admission 路径和 raw HTTP 拒绝自行注入 binding。
- Materializer 依原生 dependency 顺序 create/read → freeze → lifecycle CAS → readiness → bundle freeze。稳定内容 logical ID 与 native content/freeze receipts 支持复用；逐依赖 readiness，不覆盖异内容 draft、不复活 revoked/deprecated。相同内容并发的本地 CAS 失败保留可重试码；pending 扫描排除未过期 lease。每步 fence 检查并续期，旧 holder 不能完成 admission。
- 完成 receipt 与 v2 revision/cells/admission/outbox 在同一个 PI transaction 提交。后台复用现有 provider-command scheduler，只补齐本地准备；准备恢复错误不阻断既有 command drain。首轮云执行由 exact preparation continuation 触发，必须已接受 `run_when_ready`；准备 accept 不建 Attempt，失败/取消后的普通 continue 不隐式重试。
- `isEffectiveHead` 由现有 lineage service、continuation reader 和自动首次 start 共用；新 revision 尚未 relay 时不能借旧 Run/result。exact Cycle/branch 选择不会推进没有该范围证明的项目级 coordinator lane。
- HF capability/available-actions 与实际 intake 共用来源和 standing authorization 读取门；首次 submit 再查来源、Human 状态、模板与当前 revision，拒绝发生在凭据/provider 调用前并零额结算预留。已存在 batch/已关闭 Cycle 的历史重放、discovery-only 恢复和取消不受新效果门误伤。`prepare_only`、开关关闭及缺少预算均不产生隐式云执行。
- GET 返回不可变接受事实、原生完成身份与本地诊断；完整 Writing trace、自动科学 finalization、interpretation dispatch receipt 和桌面入口属于后续阶段，当前不宣称具备。

## Migration and operation

- Phase 2 已实现准备组合入口与配对读取契约；新增 Prisma receipt migration、DB context 和默认关闭的 env contract。仅在独立一次性 PostgreSQL 验证，没有 apply 到 named-local、启用产品开关、修改生产 Prompt 或调用真实 provider；T-154 授权与验收 owner 保持不变。
- Phase 2 持久化增量为 `PaperImplementationExperimentPreparationReceipt`，migration `20261102090000_add_experiment_preparation_receipt`；含业务键/确认/完成 revision 唯一约束、项目/Cycle 与确认范围 FK、完成 branch/revision FK、lease 和完成形态 CHECK。全迁移链在一次性 PostgreSQL 17 重放，shadow drift 为零。Phase 3 interpretation invocation receipt 尚未实现；receipt 不存推导业务阶段。
- 新准备 binding 存在现有 WorkOrder JSON snapshot，旧记录缺字段时 canonical bytes/hash 保持原样。shared schemas、存取校验、服务端 hash、事件消费者、OpenAPI 与客户端必须成对升级；不能让新字段被 AJV 丢弃后仍报告接受成功。
- 新总开关 `PAPER_IMPLEMENTATION_EXPERIMENT_CONTINUITY_ENABLED` 默认 false，当前控制新准备与本地接续；Phase 3 语义调用尚未装配。启用要求 durable PI/EF composition、所需新表和 T-154 已有能力就绪；禁用不读取秘密、不创建新效果，现有 HF intake/control/scientific flags 仍各自约束。
- 关停自动化不撤销已接受设计或抹去历史；HF 作业与预算按原控制入口处理。新记录已落库后，完整退回不认识新 snapshot/receipt 的旧二进制并不安全：优先关新开关并保留配对 reader/migration，不做破坏性 down migration。
- 旧 v1/PAI 历史读取/校验与旧无 preparation binding 的精确请求为有界兼容；它们不获新准备审阅资格。T-139 的 D-19 数量限制与 PAI 提示在 Phase 2 被实际 EF readiness/HF 授权读取取代；其其余历史结果不被扩大为本任务写作链验收。
- UI 继续使用 `ui/styles/ui.css` 与 `data-ui`；不重建旧 renderer styles，不扩展通用工作台。
- 目标环境仍为 named-local；T-154 的原有 provider/部署项保持其 owner。本任务 Phase 5 验收上述配对升级、增量恢复和客户端路径，既有环境检查在本任务结束前关闭。
