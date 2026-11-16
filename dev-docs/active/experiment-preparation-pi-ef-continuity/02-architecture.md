# Architecture

## Context and current state

Current source baseline: Phase 2 `66fd0c1a`, 3A `7aa77734`, 3B `16459feb`, 3C `f4ade57e`, disabled-history correction `c1f570cd` and retained-suite checkpoint `4e591d97`. Preparation, deterministic scientific finalization, explicit interpretation invocation recovery and native Closure/Packet handoff are implemented. Backend/API fixed writing delivery is implemented in Phase 4 `04740f25`; real-provider and named-local acceptance remain open in Phase 5. UI is excluded from T-156 by the user's latest instruction.

On 2026-11-03 the user explicitly deferred UI to unified design, superseding the UI/mock/client qualification in `8391796f`. Phase 4 now covers backend/API read-only trace and fixed numeric delivery; Phase 5 qualifies the real HF API path. No UI, mock, renderer work or client build is required here. The user subsequently authorized implementation through Phase 4, then real integrated acceptance on 2026-11-14 with cumulative HF $3 / LLM $1. Read-only inspection and immutable delivery use original owners. Live execution remains conditional on an accepted source and qualified cost bound. The user separately approved the minimal native output-limit/cost preflight and re-pinning after isolated offline verification.

| Boundary | Implemented authority / contract | Remaining boundary |
|---|---|---|
| Accepted design → prepared WorkOrder | Preview/Human acceptance/receipt/materializer/binding reuse native owners | No second plan; new designs require exact acceptance. |
| Collection → Result | Bounded completed-preparation scanner and exact continue feed native identity-only generation; terminal reports replay before validator reads | Only bound effective heads are selected; a later head change preserves historical facts and Gateway rechecks currentness. |
| Complete Result → PI evidence | Native report/candidate/outbox transaction and original Trust Gateway; failed/unsupported remain terminal without eligible evidence | No direct REU writer or inference from execution success. |
| PI context → interpretation | Explicit existing scientific runtime command, invocation receipt/dispatch fence, immutable request and response/audit, same-command local recovery | One actual request; ambiguity stops. HF intent is not LLM authority. |
| Interpretation → Closure | Read-only handoff exposes all proposal IDs/hashes/currentness; researcher explicitly selects through native Closure | Runtime admission is not a separate Human confirmation; no automatic latest-proposal selection. |
| Closure → Packet → writing | Stable server-owned Packet target/native trace; original typed proposal data and materializer recover from immutable Closure | Claim/Dossier/strong-claim Human/WritingEntryPacket retain their owners. The committed writing snapshot and read-only APIs cover Phase 4; actual HF/named-local qualification remains Phase 5. Unified UI consumes these contracts separately. |

Maintained implementation owners are under `apps/backend/src/services/`, shared contracts under `packages/shared/src/research-lifecycle/`, and desktop consumers under `apps/desktop/src/renderer/modules/`. T-154 and the live source supersede historical broad EF V1 designs where they disagree.

## Settled design and boundaries

The user-confirmed [complete-flow organization](artifacts/phase5c-workflow-design.md) maps the existing PI/EF owners to eight stages and three operational modes (static reads, local preparation, controlled execution). These are runbook categories, not new persisted workflow states. Human decisions stay independently bound; exact unchanged acceptances are reused. Global drain requires full queue census, and intake closes before in-flight control/collection ends. T-154 keeps provider/deployment/backup ownership, T-156 preparation/continuation/fixed delivery; this design adds no runtime/API/migration or execution authority.

- 首期一个可复用的两单元 HF 模板，复用 T-154 的供应商和样例；研究设计与结论边界显式审阅，机械准备和收尾可以自动化。
- 当前 named-local 关闭能力候选为 T-154 配对的 6770c412。它另加一个固定 CPU 诊断 preparation 分支，使用现有 source/Human/receipt/materializer 权威，独立于既有 AG News 科学 Cycle/资产/代码 pin；诊断无 scientific_contract，原 collection/source 读为 not_scientific。其执行前置证据不能替代本任务科学/PI/写作数字追溯或新设计的独立接受。原 schema、86 项迁移、配置与双凭据引用不变。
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

Implemented Phase 2 surface (Phase 3 adds scoped next-action/read projections, not a second workflow authority):

| Command | Input / result | Effects |
|---|---|---|
| `POST /paper-implementation/projects/:project/validation-cycles/:cycle/experiment-preparations/preview` | 设计来源、模板、选定材料；返回规范化 intent、材料依赖图、条件/输出/预算说明、blockers 与 `preview_hash` | 只读；无 canonical 写入、token 读取、LLM 或云作业调用。首期输入未给出的 pin 必须先由有界资源解析得到具体版本；不能把解析假设当事实。 |
| `POST .../experiment-preparations` | 原 intent、expected preview hash、business key、Human confirmation ref | 服务端重建预览并核对来源；事务内消费确认并建立接受回执；随后执行可恢复的本地准备。不会创建 HF Attempt。 |
| `GET .../experiment-preparations/:id` | 接受回执、已完成 branch/revision 身份与本地诊断；后续业务阶段由原 continuation/owner 投影读取 | 只读；不另存一份业务阶段。 |
| Existing `POST /paper-implementation/scientific-continuations` | 原 project 入口保留；新增可选 exact Cycle/branch/preparation 选择 | 有界继续已接受的机械命令。多个有效选择须由用户指定；研究/费用边界仍停留。 |

- 预览 hash 覆盖研究正文/来源、模板与映射器版本、所选既有 exact refs、新资产的规范化内容与依赖节点、代码/数据/模型 pins、单元、协议、输出、运行限制和 `execution_intent`；排除观察时间与纯展示信息。Phase 2 请求显式传 `execution_intent`，建议默认选择 `prepare_only`；用户可在同一次预览审阅中选择 `run_when_ready`，授权在既有 HF 预算内首轮运行，不另增逐单元确认。
- 新资产尚无 server-generated revision ID，不能假装预览已经拥有所有 canonical refs。预览固定其语义依赖图；准备完成后服务端解引用实际冻结图并按同一语义投影核对，再绑定完整 exact refs。预览语义 hash 和最终 canonical plan hash 分工明确，不能直接把不同 hash 当相等。
- `HumanConfirmationRecord` 使用现有 `work_order_admission` scope；`target_refs` 覆盖当前 Cycle 与准备预览，`reviewed_sources` 必须覆盖 preview hash 和设计来源 hash。记录创建本身不证明覆盖正确；接受端重读、核对 actor=human、active、未消费、scope、具体来源与版本。
- 新增窄用途 `PaperImplementationExperimentPreparationReceipt`：project/Cycle/branch/business key、immutable intent/preview/source hashes、Human confirmation ID、最终 admission/revision ref、命令 lease/fence 与末次诊断。业务键按 project/Cycle/branch 唯一，确认 ID 单次占用；同键异内容冲突。回执记录已接受命令及其结果，不保存运行阶段或研究结论。
- 消费 Human 确认与插入接受回执使用一个 PI 事务；确认 ID 与回执有约束。事务失败均回滚，不能直接复用当前跨调用 consume-before-write helper。完成响应丢失先按业务键找回已接受命令，同内容重放不因确认已消费而再次拒绝。
- 接受和最终 admission 的 PI 事务内重读相关研究源摘要、Cycle 状态与关闭边界；HF/LLM 或其他网络调用不放在事务里。EF readiness 与撤销跨域变化继续由冻结/物化/执行消费时重验，发生变化时允许已接受命令显示 blocker，不通过旧预览放行。
- 回执完成与 v2 admission/revision/cells/outbox 在 PI 的同一事务中提交；适配既有 repository admission 核心，业务服务不直连 Prisma。最终 WorkOrder 增加可选、服务端拥有的 `preparation_binding@v1`，绑定回执、Human 记录、接受来源/preview hash 和实际映射摘要，参与现有 canonical hash。
- raw admission HTTP 不能声明该服务端 binding；旧无 binding 请求保留原 hash/历史读取边界。a3d17f16 的 hosted real intake/首次 submit 强制 continuity、completed preparation 和 confirmed N7 source，不能把旧兼容 admission 当作新 HF 执行旁路。T-154 保持原验收 owner，但其 hosted 验收输入实际依赖本任务的准备链。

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

### Scientific finalization (implemented Phase 3)

- PI 提供完成 preparation 的有界只读候选，既有 lineage 判定当前 exact effective head，EF 从自身 source/Result/report owner 补缺项。receipt、Run、manifest 和 revision 逐项对应，不按最新记录猜测来源。native scientific writer 的 legacy observation 写入保持关闭。
- `prepare_only` 阻止组合自动开始 HF，不阻止已由显式命令合法运行的该 Run 进行无新增云费用的确定性收尾。finalizer 对两种 execution intent 都只处理已实际封存来源；不创建 Attempt、不重新训练、不读取 token，不自动接管无 binding 的 T-154 运行。
- 每个 source 使用既有 `${source_output_id}:generate-scientific-result@v1`。整批键绑定 Run ID/manifest、exact protocol、按序 Result refs/hashes 与 validator profile；每单元唯一 Result、每 Run 唯一 report 继续由原 repository 约束。先读并复用已存完整报告，不能因本地 validator 升级重新解释/覆盖旧报告。
- 新 finalizer 仅组合原 `generateExperimentResult` / `validateScientificBatch` 和 relay；不添加 finalizer 进度表、通用队列或直接写 PI REU 的方法。候选读口支持有界游标推进，某一 Run 缺来源/冲突不能阻断其他候选；阻塞原因从 owner 读取供 exact continuation 解释。
- collection+sealed source、Result、report+candidate+outbox、Gateway inbox+REU、Closure+outbox、Packet 各自恢复，不跨网络/领域做大事务。选中后 head 前移时，旧真实 Result/report 仍是历史事实；Gateway/Closure 重新校验决定它能否成为当前证据，不能借旧 head 支撑新设计。
- `passed` 只表明协议合规；comparison relation 决定支持/反驳/不确定。负/不确定且协议通过可以正常流入 REU；`failed` / `unsupported` 已报告即该验证步骤完成但无科学资格，不反复运行到“变绿”。执行失败/取消/缺单元只保留诊断并返回恢复动作，不编造负向研究结果或自动用 control-only closure 隐藏失败。
- 后台复用现有 scheduler 只驱动确定性步骤；普通 continue 可对 exact preparation 补齐同一工作并 reread owners，仍不自动推进未证明属于该 Cycle 的 coordinator lane。关新开关停止新组合效果，已提交 relay 与 HF control/cancel 的恢复不依赖它。

### Explicit interpretation and invocation receipt (implemented Phase 3)

The user confirmed explicit interpretation activation and the one-request policy. The user subsequently authorized implementation through Phase 3; live-provider spending and deployment remain separate boundaries.

- 普通 continue 只读取/准备权威上下文、expected Cycle version/watermark 和可执行下一动作，不调用模型。研究者通过原 `POST /paper-implementation/projects/:project/runtime-slots/result-analysis-scenarios/run` 的 scientific intent 显式请求解释；preparation acceptance / HF `run_when_ready` 不构成 LLM 费用授权。
- 对来自 T-156 binding 的科学解释，直接调用原 runtime HTTP 同样必须经过新 receipt；不能省略某个 caller flag 或换 `run_id` 回退成无回执的旧路径。无 binding 的既有 T-154/历史调用保留原范围，不被自动接管。依然重建整个 Cycle 的合法 evidence scope，不忽略其他 admitted branch；主比较不唯一、来源不足或 watermark 已变时在外部调用前阻断。
- 调用 subject 固定 project/Cycle/preparation、expected pre-closure watermark 和解释用途，初始 execution sequence 固定为 1；`run_id` 只作追踪，不参与发放新调用身份。规范化 request hash 另外固定接受设计/Run/result/report/protocol 来源、调用输入、实际模型/参数、已解析 Prompt 内容与 schema/profile。只有显式新收费尝试命令才能关联旧 receipt 并由服务端分配后续 sequence；普通继续或改 run ID 不能分配。不能以自动变化的模型配置 hash 生成新 subject 来绕过既有调用记录。已完成命令先查回执，不因 Cycle 已关闭或新版 Prompt 而失去历史重放能力。
- 继续沿用原 `.ai/llm` 路由/Prompt、typed token/context gate、schema/admission 和 telemetry。a3d17f16 的抽象 output_budget 未映射原生输出 token 上限；后续候选 `ffb4d4b4` 通过独立 `result-analysis-openai-balanced` call 为默认选项增加 max_output_tokens=8192 和 service_tier=default，类型/schema/allowlist 配对，gateway 直接传递原生参数；已随 72dfaa7c 部署。实际冻结输入/报价/剩余额度的 `llm-acceptance-cost-bound` 仍开放；显式 quality/deep/dashscope 选项没有该配置，不可借默认路由证据放行。HF 美元账本不用于 LLM；token estimate 也不被宣称为美元硬预算。receipt 保存本次不可变审计快照，不成为另一模型/Prompt 配置源；不保存密钥或认证 header。
- 增加单张窄用途 `PaperImplementationScientificInterpretationInvocationReceipt`：稳定 subject/命令唯一键、request/来源/有效调用配置快照 hash、server runtime identity、lease/version/fence、dispatch 事实、已接收结构化响应或其可信 ref/hash、role/final/admission refs 和诊断。与项目/Cycle/preparation 及完成产物有 typed scope/FK/唯一约束；不保存论文阶段或科学结论。
- 首版新模式每条已接受解释命令最多发送 **一次实际 provider 请求**。在 typed runtime/gateway/transport 约束 ResultAnalysis 技术重试、gateway retry 和 fetch→curl 再发送；不能只设置外层 retry=0。确定性上下文准备可复用，超限阻断；不得为压缩、修复 schema 或故障兜底偷偷增加模型/CLI 调用。其他 feature 的原重试策略保持原 owner 管理。
- 调用前持久占用，实际发送前用有效 fence 持久化 dispatch；已 dispatch 的请求即使 lease 到期也不能再发送。响应返回后，在 role/final/artifact/admission 之前先保存结构化响应与原调用审计。保存失败或 dispatch 后崩溃、超时、断线且不能核对响应时返回 `ambiguous_external_effect`，不把“没有收到”当成“没有执行”。
- response 已落库后只重放本地原 runtime 记录；role/final/admission 已落库的重放须核对同一 identity/hash，不能吞所有 409，也不能新建 mock/provider artifact。原调用计数与 telemetry 绑定同一 invocation，不将一次实际费用重复记为新调用。这是同一命令的恢复，不启用通用 provider response cache 或放宽 `provider_required_live`。
- 发送前复查当前 source/输入水位；响应到达后若水位变了，已付费响应和提案保留为该次调用的历史事实，当前接受动作标记过时，不能再自动花费来刷新。已有完整历史响应/产物先复用，再决定是否允许新效果；不直接复用 Phase 2 的“当前模板必须相等”HF 首次执行门来封锁旧运行结果。
- 已知未 dispatch 的基础设施失败可按 lease/fence 恢复；已返回但结构不合格的结果保留失败身份。新的收费尝试须经显式新授权，关联原失败/歧义回执与新的调用身份，普通 continue/改 run ID 不提供强制重发路径；首版不自动查询或假定 provider 支持响应找回/exactly-once。

### Explicit research acceptance and Packet recovery (implemented Phase 3)

- 自动流程到已 admitted 的可审阅解释提案即停留。ResultAnalysis runtime admission 证明产物合规，不能当作 Human 审阅证据；本阶段不新增 Human scope，也不把现有 Closure 请求包装成一个不存在的独立 Human confirmation 记录。
- 研究者显式选择 proposal ID/hash，通过原 Closure 命令接受；原事务重验 expected version/watermark、全部 eligible REU、唯一主要比较事实并提交 Closure+outbox。普通 continue 不调用 `close()`，不自动挑最新提案；提案过时则保留历史并要求新的显式解释/接受，不能修改已封存事实。
- Closure 的 disposition / selected exit 仍由冻结主要比较事实投影，LLM 不能改数值、反转正负关系或放宽 claim ceiling。解释的限制、failed/cancelled/inconclusive refs 与 forbidden overclaims 继续由原 Packet materializer 约束。
- 显式接受后原 `ValidationCycleClosed` relay/Packet materializer 补齐 Packet；已关闭 Cycle 缺 Packet 的恢复不再次调用 LLM 或要求新 Closure。Claim/Dossier/强主张 Human 确认及 WritingEntryPacket 沿既有入口和权威继续，本阶段不新增通用语义 lane；固定数字取数追溯由 Phase 4 API 验证；真实 HF 链由 Phase 5 验证，客户端已退出本任务。

| Durable boundary / interruption | Phase 3 recovery contract |
|---|---|
| collected source，Result 未提交 | 从 exact source identity 生成缺项；无 source 或 source 冲突则明确阻断。 |
| Result 提交，report 未提交 | 按完整有序批次生成原报告；不重建 Attempt 或改 observation。 |
| report/candidate/outbox 已提交，PI 未收到 | 原 relay/Gateway inbox 重放；failed/unsupported 无 candidate 就保留该出口。 |
| 已占用但尚未 dispatch | lease 过期可由新 fence 接管，发送前重验输入与能力。 |
| dispatch 已落库，无可核对响应 | 歧义停留；旧 lease 不能重新发请求。 |
| response/role/final 任一已落库 | 沿原 invocation identity 补本地记录与 admission；零新增外部调用。 |
| 解释过程中水位变化 / 提案过时 | 已付费产物保留为历史；新接受阻断，刷新必须显式新命令。 |
| Closure 已提交，Packet relay 未完成 | 从原 Closure/outbox 恢复 Packet；不再生成解释或再次接受。 |
| 已完成历史 / 关闭新能力 | 历史只读/同命令重用；关闭停止新组合效果，已提交 relay/control 继续。 |

### Template and writing trace

- 第一模板沿用固定 AG News 数据划分/抽样、seed、base/LoRA 对照、exact-match normalization 与整数 ppm 结果。准备明确显示训练/评估分离、基线与微调差异、主要比较方向、三种出口和代码/环境 pins；缺少这些信息即 blocker。
- 保留模板的有界评测资格检查：固定输入的 normalization/accuracy 黄金结果、抽样/划分与两单元映射一致性、产物 schema/source binding。当前样例未要求 CI 或逐样本预测 artifact，只能支持其已声明的有界结论；要求额外统计/工件时必须另立协议版本并具备 validator，不得隐式降级。
- 首期交付的数字表为两单元指标和已验证差值：附 observation/result/protocol/closure/Packet refs、单位/精度、选取/聚合规则和导出器版本/hash。它提供精确取数来源，不宣称能从未保留的逐样本输出独立重算训练结果。
- PI 通过规范 API 提供准备、阶段/阻塞/可用动作和 trace；只读请求不触发 continuation 或其他命令。统一 UI 后续消费这些契约，本任务不设计页面、制作 HTML mock 或安排客户端走查。
- WritingEntryPacket 继续固定 Dossier ID/version/hash 与 claim trace。新增表格来源清单由 owner 结果生成并随固定导出引用；调用方 `packet_payload` 不能变成新的科学数字权威。

### Phase 4 backend/API delivery contract

- Read boundary: 后端提供明确 project/Cycle/preparation/branch 范围的阶段、阻塞、可用动作、提案 currentness、固定交付与 trace 查询，全部来自既有 owner，不存另一套进度或默选最新 Run/提案。查询不得调用有副作用的 scientific-continuations POST，不启动准备/收尾、HF/LLM 或消费 Human 确认；查询前后的对象/调用计数应不变。
- Commands: preview/Human accept、exact continue、显式 ResultAnalysis 与原命令本地恢复、提案 ID/hash 选择与 Closure，以及既有 Claim/Dossier/WritingEntryPacket 都通过原领域服务的规范 HTTP 命令和读取接口衔接。prepare_only/run_when_ready、HF standing authorization、显式 LLM 执行、强主张 Human 和 ready-only gate 保持分离。API 验收允许直接调用这些命令；不得绕过 owner 写数据库、注入科学数字或预置完成 Packet 来伪装闭环。不新增通用 CLI 或桌面客户端。
- Research/acceptance lineage: 已接受设计及来源 hash → preview semantic hash/接受回执 → WorkOrder revision/binding → Run → Result/report/可信 REU → invocation receipt/解释提案及显式审阅 → Closure → ResultInterpretationPacket → Claim/Dossier → WritingEntryPacket。当前资格由 owner 单独判断，已固定交付不随新 head、Run 或 Dossier 的出现替换来源。
- Numeric lineage: 每个表格单元格 → 固定 observation 或 comparison fact → Result 内容 hash → Run cell/Attempt → 已封存输出的版本/位置/内容身份。服务端从固定范围内的既有结果生成数字及来源清单，随固定交付绑定；返回选取原因、协议/单位/精度、筛选或转换规则及生成版本/hash。原始输出位置与身份可查询；引用缺失或不匹配明确返回并阻断受影响的新交付，不从最新结果补空。
- Table: 首期仅 base、LoRA 的指标和既有已验证差值；差值以 comparison fact 为来源，不由展示方重算结论。ppm 转百分比、差值转百分点等只作明确的确定性呈现转换，不能混成相对提升；不从解释文本或自由 payload 取数。当前 aggregate 工件的限制继续保留，不承诺未保存的逐样本重算或额外统计。
- Semantics and recovery: API 分别返回执行终态、科学协议验证状态及支持/反驳/不确定结论；失败、取消、过时和调用结果不明保留其身份。新请求进程及后端重启后按原 ID/key 读取和重放，恢复原回执/响应/交付；普通恢复不新建云作业、不重发解释、不自动接受。功能关闭仍可读固定历史，既有取消/控制和合法原命令恢复服从原服务边界。
- Qualification: `pi-writing-api-delivery` 用真实 HTTP 入口、配对的隔离持久化后端和受控 provider，同时核对固定交付链与取数链。受控来源明确标识，不计为真实科学证据。Phase 5 的真实 HF API/费用与 named-local 综合验收仍依赖 T-154 原项实际通过；两阶段均不等待 UI，也不宣称已验收客户端。
- UI handoff: T-158 的统一 UI 规划消费这些只读/命令契约、精确来源及错误语义；其布局、mock、客户端映射/恢复和实际走查需独立规划验证。实际 UI 验收归属及接入范围以统一 UI 任务自己的规划为准；本任务不冒称客户端已通过或接管完成，也不把 UI 留作隐含完成门。

## Phase 2 realization

- Shared contract：`paper-implementation-experiment-preparation-contracts.ts` 定义 intent、preview/semantic graph、acceptance、receipt 与 server-owned binding。调用方明确传入 `prepare_only` 或 `run_when_ready`；提供 commit、image digest 和 checksum manifest，不在 preview 中读取 HF token、解析移动分支或调用 LLM。
- `ExperimentPreparationService` / `PrismaExperimentPreparationRepository` 在 RepeatableRead 中取来源，在 Serializable 中原子消费 Human 确认和写接受回执。确认同时覆盖 Cycle、preview target，`reviewed_sources` 分别以 `experiment_preparation_preview:<preview_hash>` / `experiment_preparation_source:<cycle_id>` 绑定对应 hash。runtime admission 单独不算 Human acceptance；预览显示设计 runtime provenance。
- `experiment-preparation-template.ts` 给出带符号引用的完整准备语义图；materializer 在任何资产写入前及实际冻结图形成后，均与**已接受**的 semantic plan hash 比较。实际 exact refs、bundle 和来源 hash 留在 WorkOrder binding；旧无 binding 的 canonical hash 逻辑不变。所有 admission 路径和 raw HTTP 拒绝自行注入 binding。
- Materializer 依原生 dependency 顺序 create/read → freeze → lifecycle CAS → readiness → bundle freeze。稳定内容 logical ID 与 native content/freeze receipts 支持复用；逐依赖 readiness，不覆盖异内容 draft、不复活 revoked/deprecated。相同内容并发的本地 CAS 失败保留可重试码；pending 扫描排除未过期 lease。每步 fence 检查并续期，旧 holder 不能完成 admission。
- 完成 receipt 与 v2 revision/cells/admission/outbox 在同一个 PI transaction 提交。后台复用现有 provider-command scheduler，只补齐本地准备；准备恢复错误不阻断既有 command drain。首轮云执行由 exact preparation continuation 触发，必须已接受 `run_when_ready`；准备 accept 不建 Attempt，失败/取消后的普通 continue 不隐式重试。
- `isEffectiveHead` 由现有 lineage service、continuation reader 和自动首次 start 共用；新 revision 尚未 relay 时不能借旧 Run/result。exact Cycle/branch 选择不会推进没有该范围证明的项目级 coordinator lane。
- HF capability/available-actions 与实际 intake 共用来源和 standing authorization 读取门；首次 submit 再查来源、Human 状态、模板与当前 revision，拒绝发生在凭据/provider 调用前并零额结算预留。已存在 batch/已关闭 Cycle 的历史重放、discovery-only 恢复和取消不受新效果门误伤。`prepare_only`、开关关闭及缺少预算均不产生隐式云执行。
- GET 返回不可变接受事实、原生完成身份与本地诊断；自动科学 finalization 和 interpretation dispatch receipt 已在 Phase 3 实现，固定写作交付/完整 trace API 属 Phase 4，真实 API 综合验收属 Phase 5；桌面入口不属本任务。

## N7 feedback HTTP bridge (isolated Phase 5 candidate)

Candidate `adcdb4b5` extends the existing `codex-assisted-invocations` operation only for N7 `n7_n8_debate_admission_review` on `feedback_from_n8/gate_rejected`. The controller uses the existing workflow mutex. The service validates frozen feedback, original candidate/contract/question, scoped evidence and unchanged accepted risks, then the existing support runtime creates product/codex_assisted/runtime_verified support; the original N7 harness retains domain authority. No new workflow, Human decision, provider call, migration or config is introduced.

Stable request and support receipts pin exact input/response bytes. Completed exact replay reuses the original effect; changed same-attempt content conflicts. A saved support receipt without completion must revalidate original sources before resuming. The original protected commit claim also covers this N7 lane: an interrupted claim without final trace stays at the existing inspection boundary, rather than blindly repeating an ambiguous commit. This is deliberately narrower than automatic recovery of every process crash.

The candidate is retained on `codex/t156-n7-support-http`, independently of main's later T-157 N7 v2 work. Offline evidence does not qualify that integration or target deployment. The bridge was paired at adcdb4b5 under the user’s exact switch authorization and is inherited by the 72dfaa7c quality-entry successor, inherited by deployed 8b47c17c, with relevant switches/background off. Original T-154 deployment/provider ownership is unchanged. The N7 context resolver retains the original direct-evidence quality gate; its historical QUALITY_NOT_ACTIVE refusal was resolved by exact source-quality and repaired-source Human decisions. New-source readmission now passes while preserving the same accepted N7; this does not elevate Codex support to Human authority.

## Standalone source-quality Human review

Deployed quality-entry baseline `72dfaa7c` adds GET/POST `/literature/:literatureId/quality-review` above adcdb4b5. GET reads the existing assessment plus exact bibliography/source/asset/document/key-content identities without paths/raw provider payloads, in a read-only consistent snapshot. POST strictly validates Human fields and the prior review hash; unscored confirmation stays null and updates the original LiteratureQualityAssessment ID. No Topic, workflow, migration, UI, provider or parallel quality authority is created.

The server derives review identity from the normalized frozen request. Latest exact replay reuses the original result/timestamp; changed or superseded contexts conflict. Sources/current assessment are checked under a local Serializable transaction with source-row fences; only local transaction conflicts are retried. The existing core store owns the single quality write. Source-bound receipt integrity/source hashes are checked by direct/retrieval readiness and automatic-processing quality filters; drift returns QUALITY_REVIEW_STALE. Existing unversioned auto-pull/manual quality retains its compatibility semantics; the old Topic-based activation route was not globally redesigned.

8b47c17c inherits the quality entry and is paired in named-local with unchanged 86 migrations/configuration and relevant capabilities/background off. The user subsequently accepted exact packet 6ae91455 and all three canonical quality confirmations now read manual_review/high_confidence, score=null, review_current=true. The old six EvidenceUnit paraphrases remain preserved as invalid literal-source data. Under the separately confirmed repair boundary, a new canonical map/six units use literal source_statement and separate normalized_statement; all six resolve exact_match. The native checkpoint owner supersedes only the old evidence-landscape checkpoint and the new one is now decided after the separately recorded exact Human acceptance. Original Need/slice/N7 refs and decisions are unchanged; per-stage current/decided pointers do not establish applicability to the new source. T-154 retains original deployment/provider qualification, and the completed implementation unit retained its pre-Human stop before the separately authorized quality confirmations. Main's other N7/N8 changes remain outside the candidate.

The existing Need owner has created a new hypothesis/readiness/support from the repaired map and exactly six repaired unit refs. Its frozen gap pool has one preselected engineering candidate, no policy issues or Arena advisory, and the user subsequently selected/confirmed it, creating ValidatedNeed 596cc84b. Its Human intent accepts both residual refs; ValidatedNeed.residual_risk_refs and v1b bundle.risk_refs preserve them, while accepted_risk_refs retains the adjudication field. The new bundle/intake/confirmed-constraint transcription/readiness and one N4 slice option set are materialized; the user has now selected the new slice ad59791d. New N6/N7 use actual handoff refs/hashes; current N7 0f3ad15b cites the new map/Need/slice and six repaired units, and has its own exact Human decision recorded. The old question checkpoint is superseded with its original decision retained; historical node/attempt records persist, while its next pointer is reprojected from current checkpoints (null during replacement N7 pending) and is not a new persisted attempt. New progression uses the repaired workflow only. Subsequent slice/N7 must consume the actual accepted new owner and preserve historical decisions/attempts. The engineering acceptance prioritizes stable EF/PI recovery and traceability; scientific accuracy direction is independently classified and improvement is not a pass requirement.

## Exact value authority on persistence round-trip

N8 hashes the exact TopicValueAssessment before persistence. The existing ResearchRecord payload stores that complete authority, while the legacy TitleCardValueAssessment.totalScore Decimal(5,2) is a rounded compatibility projection. Isolated successor 8b47c17c reads payload.total_score first in the existing Prisma repository, falling back to the legacy column only when the exact score is absent/null. Both find and list share this mapper. No hash rule, score, schema, Human decision or historical row changes; existing N9 must continue to verify the full original hash. This recovers already stored exact payloads without rerunning N8. The successor is now deployed capability-off; native N9 verified the original assessment/hash and N10/N11 published its package/bundle. Promotion support remains advisory and carries every material finding/accepted ref into exact Human-owned conditions; no condition is an empirical execution pass.

## Current promoted PI preparation authority

The exact five-condition promotion now exists as fde233eb / Human 194a6817; checkpoint 3078d3e8 is decided and the same conditions propagate through bridge 39229a2e, PaperProject P512 and PI d075de1a. Exact completed promotion/bridge/topic-handoff replay reuses all identities. None of those decisions accepts PI design or a scientific conclusion.

This line uses the existing manual PI domain writers under truthful created_by=llm: first CoreMotive bb974e5b passes the native initial-primary technical gate (confirmation_level=not_required), six unchanged repaired sources form a complete-trace Board with partial planning support, and Cycle 601dd438 is admitted/not_started after the separate exact Human frame acceptance (05917cd1). Motive assertions remain untested; evidence_ready is planning readiness, not empirical support. The ordinary provider-backed motive/curation/planning handoffs were not invoked and no runtime artifact or provider provenance was fabricated. The existing typed route schemas own these older manual writes even where the aggregate OpenAPI does not list them; this is not a new API or a gate bypass. Runtime-generated and human-authored experiment design still converge on the same later preview/Human acceptance/source qualification.

Exact Cycle/frame acceptance is a separate Human boundary on packet 05917cd1 / Cycle hash ff84a4aa, after a complete native trace. The existing Cycle admission returned 200 with human_confirmed / confirmed_by=human; frame/target/criteria/context/budget/input remain unchanged. No new Cycle was created. Concrete template/material/preparation acceptance, real-provider prerequisites and later scientific interpretation remain separate. Negative/inconclusive effects do not fail engineering acceptance; technical or unqualified outputs cannot become a scientific direction. No model-backed PI automation qualification is inferred from this manual preparation.

Concrete prepare_only request d21279e2 binds fixed materials, version bb974e5b/assertion d467eb5a and two cells. Exact native preview 60576ad1/source b2b10278, template c76186a7 and semantic graph b2269480 were reread unchanged after the independent 6a6d78d9 Human acceptance. HumanConfirmation da409b9e targets/reviews that Cycle/preview/source and is consumed by native preparation 0a6962d4. The materializer/admission path completed branch a24df6e9 and revision 8744a51d with two cells, recording its graph-integrity and source fences. Original config 4c211f0f/background/provider-off runtime is restored; receipt reads survive restart, and exact completed replay works with continuity disabled. External key t156-agnews-prepare-only-60576ad1-v1 and internal admission key preparation:pi_preparation_0a6962d4-883d-4fb6-8d2f-c54482455f2b retain one owner chain. Source/assertion/Cycle content is unchanged; no relay drain, EF Run, HF Job, envelope or LLM invocation. Scientific-state correctly points to EXPERIMENT_MATERIALIZATION_PENDING. Receipt/revision-history readers expose committed identities/hash/cell_count; per-asset/bundle/readiness exact snapshots are not independently returned there, so full downstream trace qualification stays open. These runtime facts apply to deployed 8b47c17c, not unqualified later main changes. Exact review/frozen inputs and current operation receipt are linked from artifacts/phase5c-preparation-preview-review.md.

## Migration and operation

- Phase 2 已实现准备组合入口与配对读取契约；新增 Prisma receipt migration、DB context 和默认关闭的 env contract。初始离线单元仅在独立一次性 PostgreSQL 验证；后续 named-local 迁移/部署由 T-154 授权窗口执行，见下一项。当前能力边界与 T-154 授权/验收 owner 保持不变。
- Phase 2 持久化增量为 `PaperImplementationExperimentPreparationReceipt`，migration `20261102090000_add_experiment_preparation_receipt`；含业务键/确认/完成 revision 唯一约束、项目/Cycle 与确认范围 FK、完成 branch/revision FK、lease 和完成形态 CHECK。全迁移链在一次性 PostgreSQL 17 重放，shadow drift 为零。Phase 3 invocation receipt 在 migration `20261102140000_add_scientific_interpretation_invocation_receipt` 和 DB context 配对，含 scoped FK/unique/CHECK 与 exact owner indexes。两项迁移已于 2026-11-14 在 T-154 的授权窗口应用到 named-local，配对候选为 `a3d17f16`，新表为空且 continuity 关闭。两类 receipt 均不存推导业务阶段。
- 新准备 binding 存在现有 WorkOrder JSON snapshot，旧记录缺字段时 canonical bytes/hash 保持原样。shared schemas、存取校验、服务端 hash、事件消费者、OpenAPI 与实际 API 消费者必须配对；统一 UI 后续按契约接入。不能让新字段被 AJV 丢弃后仍报告接受成功。
- 新总开关 `PAPER_IMPLEMENTATION_EXPERIMENT_CONTINUITY_ENABLED` 默认 false，控制新准备、本地收尾和 T-156 显式解释的新效果；完成历史仍可读取，原 relay/control 独立。启用要求 durable PI/EF composition、所需新表和 T-154 已有能力就绪；禁用不读取秘密、不创建新效果，现有 HF intake/control/scientific flags 仍各自约束。
- 关停自动化不撤销已接受设计或抹去历史；GET 按 project/Cycle 读取已有回执，accept 精确匹配已完成命令可重用，completed resume/advance 不再触发 HF start。新接受及 pending 物化仍在领取 lease/写入前拒绝；HF 作业与预算按原控制入口处理。新记录已落库后，完整退回不认识新 snapshot/receipt 的旧二进制并不安全：优先关新开关并保留配对 reader/migration，不做破坏性 down migration。
- 旧 v1/PAI 历史读取/校验与旧无 preparation binding 的精确请求为有界兼容；它们不获新准备审阅资格。T-139 的 D-19 数量限制与 PAI 提示在 Phase 2 被实际 EF readiness/HF 授权读取取代；其其余历史结果不被扩大为本任务写作链验收。
- 本任务不修改桌面 UI、样式入口或 renderer；统一 UI 的设计与客户端升级另行处理，不作为当前部署确认的前置。
- Phase 4 使用既有 WritingEntryPacket.packetPayload JSON 持久化不可变 scientific_delivery，无新表、迁移、环境开关、秘密或 Prompt/模型路由。新增 shared/HTTP 契约和 reader 必须配对发布，仍纳入本任务 named-local 部署确认；不预设通用进度/科学事实表。
- 目标环境仍为 named-local；T-154 的原有 provider/部署项保持其 owner。本任务 Phase 5 验收上述后端/API 配对升级和真实增量恢复，既有环境检查在本任务结束前关闭；客户端设计/路径验证归后续统一 UI。

## Phase 3 realization

- 3A：`ExperimentScientificFinalizationService` 只组合原科学命令；`PrismaExperimentScientificFinalizationReader` 按 preparation ID 游标分页，并经原 lineage 的 `isEffectiveHead`、完成 revision 和 server-owned binding 核对范围。来源选择读取 EF 已 collected/succeeded real-provider 的 scientific source identities，实际生成服务继续验证 source/hash/protocol。
- 原 provider-command scheduler 追加有界确定性 drain，exact preparation continuation 同步补缺后重读 owner；不增加持久进度、Attempt 或 REU writer。`prepare_only` 后显式运行可收尾。已有 failed/unsupported/passed 报告在解析新协议或 validator 前重用；多个 source 候选明确阻断，不选 latest。新总开关与 scientific flag 均开启才产生新增效果，原 relay/control 不受其关闭影响。
- 3B：单张 `PaperImplementationScientificInterpretationInvocationReceipt` 保留原始接受命令、frozen runtime/request/messages、有效 wire payload hash、dispatch、完整 invocation/audit、role/final plan、admission 引用与完成结果。subject 由 project/Cycle/watermark/purpose/sequence 唯一约束，run ID 仅为 trace；显式 `new_execution` 通过 prior receipt 和稳定 business key 申请唯一后继，已知未发送失败也可显式修正，旧输入不改写。
- runtime 在当前 Cycle/model/Prompt 检查前读取完整历史；response 已提交后只恢复本地原身份。发送前复验完整 Cycle，实际 transport 前写 fence，限定单请求、禁用 gateway/runtime 重试、curl fallback 和 redirect，禁止该模式的 CLI/assisted compression。发送后无 durable invocation 停留歧义，响应落库失败同样停留；未发送错误可重试同命令或显式修正。
- role/final plan 先持久，再按原 ID/hash 核对已有原生 artifact；admission 使用原唯一 identity。实际调用 telemetry 固定 receipt identity，原响应后的恢复不记为新付费调用。scoped scientific 模式不要求调用方预填 Packet/trace：服务器以 receipt 身份通过原 TraceKernel ensure 完整 trace，并固定 Packet 目标及 policy snapshot。`domain_gate_request` 保留为原 Packet materializer 所需的 typed 提案数据，实际写入仍在显式 Closure 后。final payload 标记 invocation receipt，native proposal reader 核对 exact final artifact/admission 关系后才使用其冻结 policy；旧无 binding 模式保留原语义。
- 3C：`PaperImplementationScientificHandoffReader` 只读 native readiness、当前 exact head 的 source/Result/report、invocation 与 Closure/Packet；预备调用输入和逐回执 replay body、提案 identity/currentness 进入既有 continue/available-actions。prepared/response-durable 恢复优先于旧失败，关停不提示无效继续；当前 head/活动 Attempt、source/protocol 阻塞与 relay 等待分开。
- Scientific handoff 的 interpretation_request / invocation.replay_request 是服务端 typed 命令读回；响应 serializer 必须保留对象字段（additionalProperties=true），提交仍由原严格 runtime request schema 校验。此响应契约不接纳调用方科学事实，不扩大执行或 Human 权限。
- 已有真实 Attempt 后 continuation 不再使用当前模板或新 HF start capability 阻断历史事实；新的 HF 效果仍由原消费门校验。科学 metadata 读取异常时 available-actions 阻断新科学动作，同时保留既有取消控制。
- 原 materializer 的 `recoverClosedCycle` 从同一 Closure、proposal、证据和 created_at 重建缺失 Packet；已有 Packet 先核对完整 hash/身份并直接重用，不重复插入。finalizer 和原 relay 均可恢复该投影，不再次调用模型或接受 Closure。


## Phase 4 realization

- `GET /paper-implementation/projects/:implementation_project_id/scientific-state` 复用 continuation stage resolver 和 durable owner reader，不调用 continue。Cycle/branch/preparation 按原 owner 核对范围；未完成 preparation 返回 `EXPERIMENT_PREPARATION_PENDING`，已换 head 返回 `PREPARATION_HEAD_DRIFT`，多 Cycle/branch 未精确选择返回 `SCIENTIFIC_SCOPE_AMBIGUOUS`。只读模式不读 HF 实时报价；新执行仍由原命令完成来源、预算和价格预检，不把只读投影作为授权。
- 固定模式沿用 `POST .../implementation-dossiers/:dossier_id/writing-entry-packets`，新增唯一科学输入 `scientific_delivery: { validation_cycle_id }`。原 ready-only、readiness gate、policy/Claim/Human 门保持；未知科学字段在 Fastify 清除前拒绝。通用旧 projection 继续兼容，其自由 payload 仅置于 `projection_payload`，不作为科学数字来源。
- `PaperImplementationWritingDeliveryService` 从 Dossier 声明的 exact ResultInterpretationPacket/Closure 出发，复用 ClosedPacket materializer、native report/Result/source authority 的完整性检查；核对 frozen revision/preparation binding、已接受 preview 与确认、协议、两格 complete Result、primary comparison、原 invocation/proposal 身份。缺失或漂移阻断新交付，不回填最新 Run。
- `PaperImplementationScientificWritingDelivery@v1` 保存完整 Dossier/接受 preview/binding/Closure、原 Packet 与 validation report ID/hash ref、invocation/model/proposal、两个 source-bound Result 和 sealed ScientificSourceManifest、primary comparison、三行数字与生成规则/hash。源 manifest 的 upstream result-manifest hash 构成已保存的 `result-manifest://...` 脱敏位置；不声称额外保存原 HF 下载 URL 或逐样本预测。原生 JSON/CSV reader 只读此快照并验证 schema/content hash 和外层 packet/dossier 身份，不重新解析当前 head、模板或 live source。
- 表格顺序固定 base-zero-shot、lora-r8、difference。前两行来自 primary comparison 指定的 exact observation，差值直接来自原 comparison.raw_effect；整数 ppm 除 10000，以四位小数分别呈现百分比与百分点。`hf-ag-news-fixed-writing@v1` 的选取/转换规则、profile hash 及交付 content hash 一起固定；不重新聚合或推断研究结论。
- 科学投影的确定性命令 ID 绑定 project、Dossier ID/version/hash 与归一化请求（scope、policy、target、projection payload、actor）。重复请求先复用存储结果，再判断 live flag/source；首次并发由原唯一 packet ID 仲裁，Prisma adapter 复用唯一冲突的已落结果且服务比对固定 content hash，不覆盖原创建时间。未提交的新投影仍受 continuity 开关限制。
- `GET .../writing-entry-packets/:writing_entry_packet_id` 和其 `/delivery?format=json|csv` 按 project 精确读取；CSV 为固定列、行顺序与 CRLF，并携带同一 delivery hash。旧通用包没有此科学快照，返回 `WRITING_DELIVERY_UNAVAILABLE`，不做历史回填。历史读取/相同命令重放不要求项目再次具备新效果资格。
- Phase 4 原生验证用例沿实际 localhost 随机端口 HTTP，从 human-authored 设计的精确人工确认到准备接受、HF standing authorization/start、确定性收尾、显式解释/Closure、Claim/Dossier 和交付。worker/relay 仍直接运行现有后台领域 owner；没有预置完成 Packet/Result。另一个同项目 Cycle 的后续 Run、歧义解释、head 替换和输入变化不改变旧交付；独立 OS 进程重建 backend/caller 后回读及重放原 JSON/CSV/packet。
