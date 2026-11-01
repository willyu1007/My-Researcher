# Architecture

## Context and current state

Baseline: `3ba89e93`, read-only source inspection on 2026-11-02. These are repository observations, not named-local runtime or real HF acceptance results.

| Boundary | Existing authority | Gap relevant to this task |
|---|---|---|
| PI design → execution | `paper-implementation-experiment-planning-runtime-service.ts` outputs candidates for the legacy ResearchWorkOrder; its bridge records motive/assertion/proposal refs | No production composition was found that deterministically maps accepted design content into the v2 executable WorkOrder. Shared project/Cycle identity alone does not prove that mapping. |
| Preparation → Run | EF v2 authoring, readiness, bundle freeze and materialization already exist | The canary README still requires manual dependency-order authoring and reference filling. |
| Scientific continuation | `paper-implementation-scientific-continuation-owner-state-reader.ts` and stage resolver derive state from owners | Reader still checks D-19's 23 dependencies / 17 metrics; resolver names PAI despite T-154's HF execution path. |
| Collection → validation | Real-provider worker seals scientific sources; EF exposes source-identity result generation and batch validation | Scientific continuation reports this boundary as not composed; the worker does not itself drive these scientific commands. |
| Evidence → writing | Trust Gateway, relay, ResultAnalysis, Closure, Packet, Claim/Dossier and WritingEntryPacket exist | Continuation stops at multiple handoffs. Desktop does not expose the full new workflow; complete article figure/number binding is not shipped. |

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

- 输入来源是已接受 PI 设计及选定模板/资产；精确接受记录、人工输入路径、assertion/设计版本与 v2 WorkOrder 的字段映射由 Phase 1 源码核对确定。
- 复用现有 v2 authoring/admission、Run/Attempt、scientific result/validation、lineage/available-actions、ResultAnalysis/Closure 与 WritingEntryPacket 合约；Phase 1 确定需要扩展的最小字段和接口配对，不预设一套新 API 家族。
- 准备预览需要显示研究判断、实验条件、版本、输出、预算/授权范围与缺项；接受命令必须核对预览所依据的版本仍然成立。具体持久化和业务键由 Phase 1 收口。
- 科学继续入口的能力判断复用 EF 权威；首期两单元范围保持显式，去掉旧 D-19 数量判据不能放宽 validator 或现有执行限制。
- EF 的确定性收尾由其领域服务负责；触发、重试、重启恢复与跨事务原子性在 Phase 1 确定，不能仅在 collection 成功回调里完成一次性链式调用。
- PI 收口与写作交付继续绑定已关闭 Cycle 与具体 Packet/Dossier 版本。数字/表格数据至少保留源结果引用、筛选/聚合方式及生成版本；不交付通用出图引擎。
- 有多个活跃 Cycle、实质不同设计或来源不明时返回待选择/阻断，不自动挑选研究方向。

## Migration and operation

- 当前检查点只涉及文档与项目投影；未产生 schema/migration、环境开关或外部资源变化，未扩大 T-154 授权。
- 后续产品部署目标为 named-local，新增组合能力的默认启用方式、配置配对、凭据引用和数据库兼容需求在 Phase 1 确定后补入 verification；不得承诺无需迁移。
- 保留历史 v1/PAI 记录所需读取与校验。新路径不要求补全第二套旧执行工作单，不重开 legacy scientific writer；实施时核对实际过渡路径并给出可验证退出条件。
- 桌面复用 `ui/styles/ui.css` 和现有 `data-ui`；非平凡布局必须先有仓库外 HTML mock 审阅。当前阶段不创建 UI 产物。
- 关停新增组合能力后保留权威查询、恢复与作业取消路径；回滚不能改写已冻结证据或丢弃作业和预算记录。
- T-154 的原有供应商验收和部署确认保持原 owner；本任务仅对新增组合/客户端和部署增量负责。
