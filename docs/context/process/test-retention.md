# 长期测试保留边界

这份清单定义当前持续执行的核心，不改变产品契约。产品仍有 28 个选题节点、14 个 PI 模型槽位。
测试按实际风险选择；用例数、参数输入数、顺序交互步骤数与独立业务保证分别计量。

## 执行入口

| 入口 | 执行范围与证据能力 |
| --- | --- |
| `pnpm test` | shared 与 backend 的全部现存 `*.test.ts`；不通过 skip、改名或 discovery 排除来隐藏退出矩阵。默认隔离产品凭据。条件项必须另外核对。 |
| `pnpm test:postgres -- --image pgvector/pgvector:pg16` | CI 同款镜像；5 类自有随机数据库，23 文件、63 项原生检查，零跳过门禁；含完整选题 HTTP、应用重建、回读和重放。nonce/COMMENT 校验后才清理，每文件隔离业务数据。含 title-card Prisma 回读及 P1 runtime/admission 的 Prisma HTTP。混合 runtime 文件只精确选中该数据库 case，原始计数/目标另存；其余声明仍由默认入口发现，费用 canary 不在 native 范围。受控 CLI/HF/LLM 回复不是真实供应商验收。 |
| `pnpm ci:prisma-smoke` | 在调用方明确提供的一次性数据库中建 schema、重放迁移、执行默认 backend、删除 schema；不代表其所有业务断言都使用 Prisma。原生事务依据上一入口。 |
| `pnpm ci:prisma-drift` | 必须指定一次性 shadow DB；迁移重放与 Prisma schema 无漂移。 |
| `python3 -B -m unittest discover -s workloads/hf-ag-news-lora-canary -p test_entrypoint.py` | 原 6 项 stdlib 评测：seed/split、标签、整数 ppm、绑定、canonical bytes、合成 fixture。CI 显式运行；不进行模型训练或真实测量。 |
| `pnpm typecheck`、`pnpm db:context:check`、`pnpm llm:config:check` | shared/backend/desktop 类型、DB 主键/唯一约束快照、生产 LLM 配置。LLM check 与 backend 中 2 项重叠。根 `pnpm lint` 执行 `node .ai/scripts/ctl-project-governance.mjs lint --strict`，只检查项目治理记录。 |
| 两个 process matrix checker、slot manifest exporter `--check` | 词汇/场景归属/绑定一致性；不把源码扫描、快照或类型检查当成业务验收。默认只跑必要一致性，显式 self-test 不复制业务矩阵。 |

CI 保留原 4 jobs、runner、镜像、checkout/install/cache 及发布策略。backend job 增加 shared、Python 和原生数据库核心。
默认 suite 与 Prisma wrapper 重复的 backend 次数单列；native 63 项与默认的条件注册/部分内存路径也有重叠，不能相加宣称独立行为数。

## 保留的 41 类行为

表内文件是证据入口；具体固定输入、顺序步骤及断言以测试源为准。服务 mock 不证明提交成功，原生 PostgreSQL 仅覆盖显式 runner 文件。
文献去重/embedding 的服务断言不扩称为真实 DOI 并发竞争或真实向量供应商实测。

| 行为 | 必须观察的结果 | 当前入口 |
| --- | --- | --- |
| L01 文献身份与导入去重 | 保留一篇 canonical work 与多个来源；冲突修改拒绝，原记录可读。 | [literature-service.unit.test.ts](../../../apps/backend/src/services/literature-service.unit.test.ts) |
| L02 七阶段管线与证据资格 | 产物可由领域读取；受限全文不进入深处理，curated dossier 必须可解引用。 | [literature-flow-service.unit.test.ts](../../../apps/backend/src/services/literature-flow-service.unit.test.ts) |
| L03 向量激活原子性与失效 | 失败不替换当前 active embedding；新旧版本与 STALE 身份正确。 | [literature-flow-service.unit.test.ts](../../../apps/backend/src/services/literature-flow-service.unit.test.ts) |
| L04 检索只消费合格、当前且去重的来源 | top-k 前完成 canonical 去重；native vector 错误不悄悄退到旧 JSONB 扫描。 | [literature-retrieval-service.unit.test.ts](../../../apps/backend/src/services/literature-retrieval-service.unit.test.ts) |
| L05 全文下载的预算、取消和崩溃恢复 | 不超出请求预算，取消生效，已成功资产不重复；不只检查 mock 收到调用。 | [literature-fulltext-acquisition-service.unit.test.ts](../../../apps/backend/src/services/literature-fulltext-acquisition-service.unit.test.ts) |
| L06 自动采集不重复导入、不扩大运行 | 先去重再全局 top-k；single-flight/来源 cooldown 保留，避免每个评分数值各测一遍。 | [auto-pull-service.unit.test.ts](../../../apps/backend/src/services/auto-pull-service.unit.test.ts) |
| L07 管线并发锁与孤儿恢复 | 仅一个当前 run；过期 orphan 被关闭并可恢复。现有 8 发并发可评估缩为两客户端，保持真实竞争。 | [prisma-literature-pipeline-lock.e2e.test.ts](../../../apps/backend/src/repositories/prisma/literature/prisma-literature-pipeline-lock.e2e.test.ts) |
| T01 HumanConfirmNeed 是研究权威入口 | 一份内容绑定的人类决定；LLM 建议和旧快捷参数不能代替接受。 | [topic-selection-need-validation-service.unit.test.ts](../../../apps/backend/src/services/topic-selection-need-validation-service.unit.test.ts) |
| T02 研究证据强度与不可抹去的异议 | 未满足科学前提不能晋升；改写问题不能自动清除需 loopback 的异议。 | [topic-selection-research-checkpoint-service.unit.test.ts](../../../apps/backend/src/services/topic-selection-research-checkpoint-service.unit.test.ts) |
| T03 28 个有效选题节点的独有语义 | 节点产物与下一接受边界正确；v1a/v1b/v1c 仍在生产使用，不能按名称整删。 | [topic-selection-v1b-routes.integration.test.ts](../../../apps/backend/src/routes/topic-selection-v1b-routes.integration.test.ts)<br>[topic-selection-v1b-workflow-harness-service.unit.test.ts](../../../apps/backend/src/services/topic-selection-v1b-workflow-harness-service.unit.test.ts)<br>[topic-selection-v1c-promotion-input-service.unit.test.ts](../../../apps/backend/src/services/topic-selection-v1c-promotion-input-service.unit.test.ts) |
| T04 人类 checkpoint 提交的真实事务竞争 | 只形成一份匹配的权威；冲突不消耗第二份研究决定。 | [prisma-topic-selection-research-checkpoint-repository.integration.test.ts](../../../apps/backend/src/repositories/prisma/prisma-topic-selection-research-checkpoint-repository.integration.test.ts) |
| T05 Arena 标记＋HumanConfirmNeed 的部分恢复 | 原 advice label 可找回；defer 不晋升，变更 intent 需新决定，两个写入不伪装成单事务。 | [topic-selection-research-checkpoint-service.unit.test.ts](../../../apps/backend/src/services/topic-selection-research-checkpoint-service.unit.test.ts) |
| T06 有界证据收敛链保留原来源 | 建议保持 support-only，来源身份不漂移；轮数和时间是不同预算，不能为凑数量静默合并。 | [topic-selection-evidence-convergence-pilot.integration.test.ts](../../../apps/backend/src/services/topic-selection-evidence-convergence-pilot.integration.test.ts)<br>[topic-selection-research-arena-codex.integration.test.ts](../../../apps/backend/src/services/topic-selection-research-arena-codex.integration.test.ts) |
| T07 晋升条件与风险接受不可由模型伪造 | claim ceiling、conditions、AcceptedRisk 身份随承诺传递；非晋升不生成 bridge。 | [topic-selection-v1c-human-promotion-decision-service.unit.test.ts](../../../apps/backend/src/services/topic-selection-v1c-human-promotion-decision-service.unit.test.ts) |
| T08 PaperProject 创建结果不明时不重复创建 | 未知创建结果停留；可核对 attachment 时复用同一项目。 | [topic-selection-v1c-paper-project-bridge-service.unit.test.ts](../../../apps/backend/src/services/topic-selection-v1c-paper-project-bridge-service.unit.test.ts) |
| T09 继续 envelope 不创造费用或人类授权 | 应停就停；旧 envelope 必须刷新，不能用普通 continue 越过研究/费用门。 | [topic-selection-research-checkpoint-service.unit.test.ts](../../../apps/backend/src/services/topic-selection-research-checkpoint-service.unit.test.ts) |
| T10 冻结问题与历史研究身份保留 | 保留原 claim 限制和历史，过时材料不获得当前资格。 | [topic-selection-research-checkpoint-service.unit.test.ts](../../../apps/backend/src/services/topic-selection-research-checkpoint-service.unit.test.ts) |
| P01 PI intake 绑定已接受项目与不可变来源 | 同一项目可复用；改 hash/错 owner 在 PI 写入前拒绝。 | [paper-implementation-intake-bootstrap-service.unit.test.ts](../../../apps/backend/src/services/paper-implementation-intake-bootstrap-service.unit.test.ts) |
| P02 14 个模型槽位的独有输出与接受边界 | 结构合格不等于 Human 接受；support-only 产物不能成为 Domain Gate 权威。 | [paper-implementation-slot-parameter-manifest.unit.test.ts](../../../apps/backend/src/services/paper-implementation-slot-parameter-manifest.unit.test.ts)<br>[paper-implementation-runtime-l5-stress.unit.test.ts](../../../apps/backend/src/services/paper-implementation-runtime-l5-stress.unit.test.ts) |
| P03 运行 admission 保留来源、hash 和模式约束 | 拒绝不合格权威，不暴露 prompt/provider payload；同 admission identity 重放复用。 | [paper-implementation-runtime-admission-service.unit.test.ts](../../../apps/backend/src/services/paper-implementation-runtime-admission-service.unit.test.ts)<br>[paper-implementation-result-analysis-runtime-service.unit.test.ts](../../../apps/backend/src/services/paper-implementation-result-analysis-runtime-service.unit.test.ts) |
| P04 当前 Cycle/head 与检索范围 | 旧 Run 不冒充当前结果；失败回退到完整且同项目的结构 lineage。 | [paper-implementation-scientific-continuation-owner-state-reader.unit.test.ts](../../../apps/backend/src/services/paper-implementation-scientific-continuation-owner-state-reader.unit.test.ts)<br>[paper-implementation-semantic-retrieval-v2-service.unit.test.ts](../../../apps/backend/src/services/paper-implementation-semantic-retrieval-v2-service.unit.test.ts) |
| P05 显式 Closure 与 writer 竞争 | Closure/currentness 事务一致；没有自动接受或半个 Closure。 | [prisma-paper-implementation-evidence-closure-v2-relational.integration.test.ts](../../../apps/backend/src/repositories/prisma/prisma-paper-implementation-evidence-closure-v2-relational.integration.test.ts) |
| P06 原 Closure-bound Packet 的恢复 | 复用原 proposal/trace/policy/created_at；已有 Packet 不再插入。 | [experiment-preparation-relational.integration.test.ts](../../../apps/backend/src/services/experiment-preparation-relational.integration.test.ts) |
| P07 Claim/Dossier/WritingEntryPacket 的主张边界 | 仅 ready dossier 可投影 writing packet；结论强度不越 ceiling。规范 HTTP 到固定科学 JSON/CSV、逐数字来源、只读零效果、并发与独立进程重放保留；不证明桌面交付。 | [paper-implementation-result-claim-dossier-service.unit.test.ts](../../../apps/backend/src/services/paper-implementation-result-claim-dossier-service.unit.test.ts)<br>[experiment-preparation-relational.integration.test.ts](../../../apps/backend/src/services/experiment-preparation-relational.integration.test.ts) |
| P08 强主张的确切 Human 确认 | Human 不能由模型 provenance 伪造；确认内容绑定且只消费一次。 | [paper-implementation-result-claim-dossier-service.unit.test.ts](../../../apps/backend/src/services/paper-implementation-result-claim-dossier-service.unit.test.ts)<br>[paper-implementation-human-confirmation-service.unit.test.ts](../../../apps/backend/src/services/paper-implementation-human-confirmation-service.unit.test.ts) |
| E01 资产冻结、撤销与生命周期 CAS | 资产不被覆盖；current fence 才能完成，撤销在消费边界生效。 | [experiment-preparation-template.unit.test.ts](../../../apps/backend/src/services/experiment-preparation-template.unit.test.ts) |
| E02 接受设计到准备的来源与恢复 | 一份回执/WorkOrder；内容变更重新审阅，server binding 不可伪造。 | [experiment-preparation-relational.integration.test.ts](../../../apps/backend/src/services/experiment-preparation-relational.integration.test.ts) |
| E03 取消与 submit lease 的未知结果 | 未发送则零额结算；已 dispatch 保留 durable intent 和预留，不谎称未发生效果。 | [prisma-experiment-foundation-execution-v2-relational.integration.test.ts](../../../apps/backend/src/repositories/prisma/prisma-experiment-foundation-execution-v2-relational.integration.test.ts) |
| E04 共享 HF 预算与并发账本 | 不超 shared ceiling/concurrency；rollback、usage、零额结算可核对。 | [prisma-experiment-foundation-execution-authorization-v2-relational.integration.test.ts](../../../apps/backend/src/repositories/prisma/prisma-experiment-foundation-execution-authorization-v2-relational.integration.test.ts)<br>[prisma-paper-implementation-evidence-closure-v2-relational.integration.test.ts](../../../apps/backend/src/repositories/prisma/prisma-paper-implementation-evidence-closure-v2-relational.integration.test.ts) |
| E05 HF 外部创建去重、凭据与结果不明 | 一个作业；歧义不自动重建，不泄漏 token。 | [experiment-foundation-hf-jobs-transport-v1.unit.test.ts](../../../apps/backend/src/services/experiment-foundation-hf-jobs-transport-v1.unit.test.ts) |
| E06 canonical collection 与科学来源封存 | 只接受真实 collected source 身份；simulation/手工数值不能被模型包装成科学事实。 | [experiment-foundation-hf-jobs-transport-v1.unit.test.ts](../../../apps/backend/src/services/experiment-foundation-hf-jobs-transport-v1.unit.test.ts) |
| E07 协议合规与科学出口分开 | 三者原子提交；failed/unsupported 终态 report-only，不能跑到变绿。 | [prisma-experiment-foundation-scientific-validation-v2-relational.integration.test.ts](../../../apps/backend/src/repositories/prisma/prisma-experiment-foundation-scientific-validation-v2-relational.integration.test.ts)<br>[experiment-preparation-relational.integration.test.ts](../../../apps/backend/src/services/experiment-preparation-relational.integration.test.ts) |
| E08 唯一证据回流入口与 head 漂移 | 同一 report/REU 收敛一次；只保留历史事实而非当前资格。 | [experiment-preparation-relational.integration.test.ts](../../../apps/backend/src/services/experiment-preparation-relational.integration.test.ts)<br>[prisma-paper-implementation-evidence-closure-v2-relational.integration.test.ts](../../../apps/backend/src/repositories/prisma/prisma-paper-implementation-evidence-closure-v2-relational.integration.test.ts) |
| E09 exploration/promotion 不生成未经接受的科学权威 | 探索可恢复但不直接成为科学证据；未通过 readiness 的对象不执行。 | [prisma-experiment-foundation-promotion-v2-relational.integration.test.ts](../../../apps/backend/src/repositories/prisma/prisma-experiment-foundation-promotion-v2-relational.integration.test.ts)<br>[prisma-experiment-foundation-exploration-spec-v2-relational.integration.test.ts](../../../apps/backend/src/repositories/prisma/prisma-experiment-foundation-exploration-spec-v2-relational.integration.test.ts) |
| E10 Python 评测正确性与模板的跨语言绑定 | 计算/划分规则可核对；不把 fixture 当真实测量结果，不能只留下 hash/string 检查。 | [hf-ag-news-canary-authority.unit.test.ts](../../../apps/backend/src/services/hf-ag-news-canary-authority.unit.test.ts) |
| R01 生产 LLM 配置的单一来源 | 路由配对；不能绕过 .ai/llm 或读取任意 prompt 路径。 | [llm-config-loader.unit.test.ts](../../../apps/backend/src/services/llm-config-loader.unit.test.ts) |
| R02 scoped 一次实际发送与普通 retry | scoped 最多一次实际 POST，不能经 curl/redirect/压缩补发；已存响应只补本地步骤。 | [llm-gateway.unit.test.ts](../../../apps/backend/src/services/llm-gateway.unit.test.ts)<br>[experiment-preparation-relational.integration.test.ts](../../../apps/backend/src/services/experiment-preparation-relational.integration.test.ts) |
| R03 MCP 数据范围、工具权限与预算 | 拒绝越权，无数据泄漏，预算不可双花；handler 失败退还预留。 | [topic-selection-mcp-tool-surface-service.unit.test.ts](../../../apps/backend/src/services/topic-selection-mcp-tool-surface-service.unit.test.ts) |
| R04 Codex 子进程/线程与产品工具隔离 | 只开放产品 MCP；不 resume/fork、不过早结束另一个 attempt，配置缺失 fail-closed。 | [topic-selection-codex-cli-runner-service.unit.test.ts](../../../apps/backend/src/services/topic-selection-codex-cli-runner-service.unit.test.ts) |
| R05 Codex attempt 的 durable claim | 同一 attempt 不重复执行；未知外部结果不能因重启被自动重发。 | [topic-selection-codex-attempt-service.relational.integration.test.ts](../../../apps/backend/src/services/topic-selection-codex-attempt-service.relational.integration.test.ts) |
| R06 类型、契约、迁移和实际发布入口 | 权威绑定和外部契约不弱化。删字段排列测试不改 production schema/version；源码字符串不能冒充客户端实测。 | [experiment-v2-openapi-contract-drift.test.ts](../../../apps/backend/src/routes/experiment-v2-openapi-contract-drift.test.ts)<br>[shared-contract-import-boundary.test.ts](../../../apps/backend/src/shared-contract-import-boundary.test.ts) |

## 语义门与衔接

选题完整 HTTP 流程保留正常推进、严格 Human 停点、应用重建后项目可读及 exact replay；N3 缺少约束、N9 缺少稳定 finding、v1c 过期 bundle 均保留独有拒绝。模型建议不替代人类确认，反馈仅记录/提出 recheck。

PI 每个槽位保留有界业务输出及独有接受边界：设计候选和 critique 维度完整性、架构候选完整性、skeptic revise clamp、两个下游 consumer 对 PASSED/admitted 但非 proceed 的拒绝、validation 的 admitted lineage、feasibility 的 confirmatory baseline gap、跨板 transfer binding、curation 的可引用来源、拆解新主张的 Human gate、演进的 prior/hash、trace 的来源与finding覆盖、P1 的真实 REU 与 readiness gate、ResultAnalysis 的服务端科学 context。通用 timeout/schema/缺项目矩阵不再逐槽复制。

EF 保留实际 native asset/冻结/CAS、来源绑定接受、费用账本、取消与未知创建结果、canonical collection、科学三种出口、Report/Candidate/outbox 原子性、唯一 Trust Gateway、head/currentness、显式 Closure、原 policy Packet 恢复，以及下游 ready-only WritingEntryPacket。Python 计算与 TS 模板同一合成字节绑定，不能冒充真实实验结果。

## 已退出的保证

- 各层 DTO/字段/错误码/状态全排列、旧 parser/predicate 哈希黄金值、普通 CRUD/回显、全槽相同 gateway 失败及宽泛压力矩阵退出；部分仍有效的细节不再有逐项回归证据。
- 逐节点/逐槽/逐 provider 的 canary 矩阵退出。保留共享 OpenAI/DashScope gateway 与 PI trace canary、fail-closed、Prisma 和 Codex native/live 的明确入口；这不证明所有槽位在所有模型上持续可用。
- `paper-implementation:runtime-stress`、backend `test:repeat` 及其专用脚本/三份源码 ownership 扫描退出；没有转移到 manual/nightly。slot manifest 不再导出已退出的 stress/canary coverage key；参数/路由/模型/策略绑定仍由原权威产生。
- desktop 历史 `smoke:e2e` 以源码字符串和旧 HTTP 为主，并引用已不在依赖中的 ts-node loader，现已退出。原 desktop typecheck/CI renderer build 保留；本次不运行 build，也不据此宣称实际桌面交付通过。T-156 Phase 4 只验证后端/API，Phase 5 仍持有真实 HF/named-local 增量验收；客户端设计与验收由统一 UI 工作独立规划，不是 T-156 前置。
- 未改生产 schema/version、迁移、provider routing、业务门、真实供应商费用授权、工作负载 pin 或运行材料。所有仍被生产、工具或保留测试消费的 fixture 文件保留；删除的是专用死 helper/输入分支。

## 明确 opt-in 的边界

`pnpm paper-implementation:provider-canary` 只启用保留的 trace canary；`paper-implementation:provider-fail-closed-canary` 与 `paper-implementation:runtime-prisma-smoke` 保留。
`pnpm topic-selection:provider-canary` 覆盖保留的 OpenAI/DashScope 共享边界，替代已经退出的 v1b/v1c 批量 canary 命令。
Codex live、真实材料 qualification 与 near-prod gate 的开关仍见各测试/操作手册；默认跳过必须如实记录，真实收费运行需原有明确授权。
