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

## Phase 3 planning source review

| Claim / reference | Check / procedure | Latest result | Baseline / source | Evidence / limitation |
|---|---|---|---|---|
| Preparation handoff and remaining gaps | Resume T-156, inspect scientific services/repositories, scheduler/continuation and Closure/Packet owners | observed (read-only) | `54bce413`, 2026-11-02 | Phase 2 已完成、worktree 开始时干净；Result/validation/relay 的原子性和 exact replay 可复用，缺组合扫描和状态分流。没有运行新实现或真实服务。 |
| Interpretation replay and dispatch | Inspect ResultAnalysis invocation→artifact order, gateway runWithRetry/fetch→curl fallback, live-provider policy | observed (read-only) | `54bce413`, 2026-11-02 | 已确认只加外层命令键不能阻止嵌套再次发送；用户已确认新模式“最多一次实际请求”及显式触发；该条仍只证明源码核对，不是实现通过。 |
| Explicit research acceptance | Inspect scientific context and native Closure transaction/proposal lookup | observed (read-only) | `54bce413`, 2026-11-02 | `accepted_proposal_id` 校验 product/provider passed/admitted final，不等于 Human 确认；普通 continue 不应自动关闭，原显式 Closure/Packet 权威保留。 |
| T-154 dependency ownership | Re-read T-154 roadmap/status/verification | unchanged | Main worktree, 2026-11-02 | 两个原真实验收项仍在 T-154；本阶段受控/隔离验证不替代它们，也不新写 T-154 记录。 |
| Phase 3 planning approval | User confirmation of explicit interpretation activation, at-most-one actual provider request and planning commit | confirmed | Conversation, 2026-11-02 | 两项决策转为 decided，Kickoff ready；仅确认设计和文档提交，实施授权仍 through phase 2；没有扩张真实费用、数据库 apply 或部署授权。 |
| Phase 3 planning coherence | Scoped governance sync preview/apply/lint and git diff check | passed | `54bce413` + confirmed T-156 planning delta, 2026-11-02 | 四份维护文档与已确认方案一致；本检查点只提交规划，不含源码/schema/环境变化。Phase 3 实现验证继续列在 Outstanding verification。 |

## Phase 3 implementation evidence

| Claim / reference | Check / procedure | Latest result | Baseline / source | Evidence / limitation |
|---|---|---|---|---|
| 3A deterministic composition | Native scientific service, exact preparation reader, original EF/PI relay; PostgreSQL report/outbox rollback and concurrent restart | passed for 3A slice | `7aa77734`; marked disposable PostgreSQL 17, 2026-11-02 | prepare_only 后显式 HF transport 执行封存；部分 Result 与 report/candidate/outbox 回滚后重启恢复；1 REU / 1 report，零新增 HF 创建/凭据读取。19 focused unit checks passed；6 relational checks include later 3B delta. 该切片仅证明 3A；phase-wide 结果见下方 Phase 3 closeout。 |
| 3B explicit once + durable local recovery | Actual gateway/HTTP guard and native product/provider runtime; disposable PostgreSQL failpoints | passed for 3B slice | `16459feb`, 2026-11-02 | 受控 provider 9 次请求分别属于显式命令，各命令最多一次；并发只发送一次、过期旧 fence 不发送；dispatch 前失败可恢复，response/role/admission/final/completion 边界恢复零补发；response 未提交与断线停留歧义，schema 错误不重试/修复。FK/CHECK、关闭 Cycle 历史重放和原 telemetry 单身份核对通过。不是实际 provider 费用/论文科学结论。 |
| 3B transport / paired runtime | Focused gateway/orchestrator/ResultAnalysis/telemetry checks, backend TypeScript and DB context | passed | `16459feb`, 2026-11-02 | 90 focused tests passed；实际 localhost 307 只接收一次 POST，旧 feature 重试/fallback 保留。86 migrations 重放与迁移→Prisma drift = 0；未 apply named-local。 |

### Phase 3 review disposition

| Issue / evidence | Severity | Status | Resolution | Verification |
|---|---|---|---|---|
| Clamp 后使用原 limit 重置 finalizer cursor | Should fix | fixed | 查询/结束判断共用 pageSize | 小页推进及 101 个候选的上限测试 |
| fetch 307/308 自动补发绕过一次 fence | Must fix | fixed | scoped request 设置 redirect:error，禁用 fallback/retry | 真实 localhost HTTP POST 计数；reviewer 独立 21/21 gateway checks |
| 未发送错误命令固定 inputHash 后无合法恢复 | Must fix | fixed | 保留原输入，失败且无 holder 时可由显式关联命令申请后继 | 无效 model 零发送，合法新命令恢复；PostgreSQL 路径通过 |
| prepared 后继被旧失败/歧义掩盖 | Should fix | fixed | 活动/response-durable/prepared 优先恢复，提案仍保留全部选择 | PostgreSQL accept→claim 中断、resume action 与原始 command replay |
| 已组合收尾仍报旧 not-composed；head/活动 Attempt 被误报为 relay 等待 | Should fix | fixed | bound 入口分流 source/protocol/readiness 与真正 relay 等待 | 新 resolver 行为、native head race 与 owner projection |
| 关闭能力后仍提示反复继续 | Should fix | fixed | 新事实收尾先判断开关；原 Packet relay 投影独立 | enabled=false + collecting_facts 定向断言 |
| scientific metadata 读取异常遮住已有取消控制 | Must fix | fixed | 阻断新科学动作，保留原 provider controls | red→green action test，真实 reader/原取消路径配对 |
| Packet 提案缺少 native trace / 恢复受新 policy 影响 | Must fix | fixed | 原 TraceKernel ensure 稳定目标，scoped receipt 关联的最终提案固定原 policy；旧模式不变 | 显式选择旧提案、Closed Packet view、policy 变化后恢复及重复读取零插入 |

Root 与一次只读 reviewer 对各实现切片联合复核；所有发现已修复，无已知未解决的本阶段代码发现。

### Phase 3 closeout

| Claim / reference | Check / procedure | Latest result | Baseline / source | Evidence / limitation |
|---|---|---|---|---|
| `deterministic-result-recovery` — A3/A8 | Native preparation/scientific/Gateway/Closure/Packet services; controlled HF HTTP; database fault/restart | passed | `f4ade57e`; marked disposable PostgreSQL 17, 2026-11-02 | 部分 Result、report/candidate/outbox、Closure/outbox 与 Packet 中断后恢复；prepare_only 后显式运行；并发重放无重复，游标公平；选中后 head 前移只留历史事实、不注册当前 REU；关闭 Cycle 缺 Packet 用原 materializer 补齐，已存在 Packet 先核对后只读复用。 |
| `scientific-interpretation-once` — A5/A8 | Actual scoped gateway/transport + native provider-mode runtime and typed invocation receipt | passed | `f4ade57e`; isolated PostgreSQL 17 | 普通 continue/输入准备零模型、零新增 HF 创建；每条显式命令最多一次实际请求。并发、旧 lease/fence、dispatch/response/role/final/admission/completion 故障矩阵通过；歧义/响应落库失败不重发，已存响应只补本地原身份；换 run ID/租约过期无绕过。实际 localhost redirect 计数与原 feature retry/fallback 对照通过；schema 错误无 repair/技术补发。 |
| `scientific-boundaries-and-review` — A4/A5 | Native provenance/rule/Trust Gateway/readiness/Closure/Packet and existing Claim/Dossier gates | passed | `f4ade57e` | 正/负/不确定均由 frozen primary comparison 导出；failed/unsupported 无候选，终态报告不重跑；错源、simulation、不完整批次、未知规则仍由原 owner 拒绝。响应期间 watermark 变化保留历史提案、拒绝当前接受。普通继续不选提案/关闭 Cycle；显式选择指定 proposal 后生成 Packet，native Claim/Dossier closed view 保留 ceiling/forbidden overclaims，既有强主张 Human 约束不变。 |
| Paired implementation quality | Full workspace typecheck, shared/backend suite plus final affected tests, LLM config, OpenAPI/DB context, migration status/drift | passed | `f4ade57e`, 2026-11-02 | shared 459/459；backend 全套 3188（3077 passed / 111 conditional skipped / 0 failed），最终受影响检查 49/49，新增隔离 PostgreSQL 10/10，补验最终 Packet 只读重用/closed view。全套与末次定向共同覆盖最终增量；最终 backend tsc 及 Packet 重用定向检查通过。conditional skipped 不计为通过。86 migrations 全重放、status up to date、drift 0；OpenAPI 无重复键、2026 个本地引用可解；LLM config 5/5。 |

隔离环境收尾：核对本轮随机数据库 nonce/comment marker 与容器归属后，已销毁一次性 PostgreSQL 容器；删除本轮临时连接信息、shadow drift 产物与原始测试日志。上述结果和基线保留在本文件，无 named-local 环境变更。

Limits: 本阶段证明产品控制/恢复与权威衔接，不代表真实模型给出有效研究解释或 HF 样例支持论文结论。未调用真实 HF/LLM、未 apply named-local、未启用产品开关，也未完成桌面客户端到 WritingEntryPacket 的实际交付。真实运行/环境仍受后续开放项和 T-154 原验收约束；用户后续把 UI 移出本任务，不把这些历史结果解释为客户端已通过。


## Phase 3 quality review and retained tests

Scope: `54bce413..c6e18735` and the adjacent preparation read/replay boundary, under the confirmed Phase 3 contract. Root and one read-only reviewer found one material issue; the reviewed fix preserves history while rejecting new effects. Fix checkpoint: `c1f570cd`; retained-suite checkpoint: `4e591d97`. The checks below qualify this code baseline; later task-record-only changes cannot reach it. This is a T-156 checkpoint, not Phase 4/5 implementation.

| Issue / evidence | Severity | Status | Resolution | Verification |
|---|---|---|---|---|
| Disabled preparation GET and completed replay returned 409 before history lookup; exact continue could not reach persisted science | Must fix | fixed | GET retains project/Cycle 404 isolation; accept checks the original command; complete resume reuses before the switch; pending claim/new accept still require enabled; advance separately suppresses HF start | Native PostgreSQL + HTTP red 409≠200 and replay red 409≠201, then green. Existing 10-case relational matrix plus final affected history flow pass; disabled new key creates no receipt, pending keeps its lease, run_when_ready cannot invoke the start callback, exact continue returns the original Packet and 9 original model sends remain unchanged. |

No unresolved material review findings. Independent review ran 70 related tests before the fix; final source review accepted the correction and its production-paired disabled-finalizer fixture. Those 70 are overlapping checks, not extra independent product guarantees.

### Pruning inventory

Scope is the current T-156 EF/PI slice. Other project tests, runtime compatibility tracks, CI/cache/image/runner policy, dependencies, pins and release/publication entries are unchanged. No test file or dedicated fixture was deleted; four files were edited (net 83 fewer lines), removing four registered cases and one repeated asset materialization. All three preparation/interpretation fixture modules still have live consumers.

| File under `apps/backend/src/services/` | Cases before → after | Actual pruning / retained evidence |
|---|---|---|
| `experiment-foundation-scientific-source-v1-service.unit.test.ts` | 9 → 8 | Remove the duplicate in-memory positive finalizer pipeline and simulated commit failure; native PostgreSQL retains partial Result/report/outbox rollback and convergence. Existing failed-report flow starts with one committed Result and completes/replays the same terminal report; cursor clamp/fairness and disabled scanning remain. |
| `experiment-preparation-template.unit.test.ts` | 4 → 4 | Remove one full repeated materialization plus hash-format/self-equality assertions. Retain immutable pins/intent identity, changed accepted graph refusal, revocation, foreign draft preservation and concurrent native lifecycle CAS. Durable replay remains in PostgreSQL. |
| `paper-implementation-scientific-continuation-stage-resolver.unit.test.ts` | 9 → 6 | Remove terminal projection, active coordinator and bare-motive-gap duplicates. Service/HTTP flows retain terminal reuse, one-lane advance and bare-project zero-effect behavior; review/paid-start and bound/unbound scientific stops remain. |
| `paper-implementation-scientific-continuation-service.unit.test.ts` | 5 → 5 | Reuse the existing terminal request for next-action/stage/Dossier assertions; no extra call or new variant. |

Coverage deliberately exits direct per-layer hash formatting and the resolver's separate blocked-coordinator-status permutation. The retained service advance uses a created lane; no claim of a full coordinator-status matrix is made. No authorization, transaction, once-only request, unknown-outcome recovery or explicit research-acceptance guarantee was removed. Cases were removed rather than hidden in parameter loops or moved to a new manual/nightly matrix.

### Retained core and execution entries

| Flow / fixed input or bounded steps | Observable result / source |
|---|---|
| Accepted two-cell preparation, wrong Human source, rollback/restart and duplicate command | One exact admitted WorkOrder/binding; no implicit Attempt; native `experiment-preparation-relational.integration.test.ts`. |
| Competing confirmations and expired holders; concurrent native lifecycle CAS | One accepted command/current holder, loser cannot commit, recoverable native assets; relational test plus `experiment-preparation-template.unit.test.ts`. |
| Two collected sources, one Result already committed, report/outbox interruption, replay | Original source-bound Results/report/REU converge once; native relational flow. Fast failed-report/disabled-scanner checks remain in scientific-source unit file. |
| Nine explicitly accepted interpretation commands in the existing fault flow, all original failure/recovery steps retained | Per-command at most one send, durable response local recovery and ambiguous no-resend; actual gateway/native receipt/HTTP guard and relational flow. Outer case count is not a count of independent risks. |
| Head/watermark changes and positive/negative/inconclusive inputs; explicit proposal selection | Historical identities preserved, stale current acceptance refused, original Closure/Packet and claim ceiling; relational flow and native scientific/Closure/Packet suites. |
| Feature disabled after completion; GET, scope mismatch, original POST, new key, exact continue | Original preparation/Packet readable/replayable, 404 on wrong scope, no new receipt/lease/HF/model effect; native relational flow through the real preparation routes. |

Discovery: 370 tracked test files (shared 48/backend 322). `pnpm test` discovers shared schema/unit globs and every backend `src/**/*.test.ts`; CI's `ci:prisma-smoke` generates/replays a fresh isolated schema and invokes the same backend runner. `llm:config:check` overlaps five backend cases. T-156's ten relational registrations require `PAPER_IMPLEMENTATION_EXPERIMENT_PREPARATION_RELATIONAL_PRISMA=1` plus the nonce/name/comment-verified public database. They were explicitly executed, not inferred from the default suite's skips. Runtime stress selectors have no references to the removed case names; production schemas/templates and cross-repo pins are untouched.

| Channel | Baseline at `c6e18735` | Reviewed/pruned candidate | Qualification |
|---|---|---|---|
| `pnpm test` | exit 0; 369.35s; shared 459 passed; backend 3189 total / 3078 passed / 111 skipped | exit 0; 354.05s; shared 459 passed; backend 3185 total / 3074 passed / 111 skipped | macOS arm64, same checkout and installed dependencies. Whole-suite pass followed by the history fix; final CI backend and native/focused checks qualify that final delta. Parallel checks/cache/load differ, so the timing difference is not attributed as a speedup. |
| Four edited test files | exit 0; 27/27; 0.86s | exit 0; 23/23; 0.50s | Same bounded file list; one source pipeline and three resolver cases actually deleted. |
| Native PostgreSQL relational matrix | exit 0; 10/10; 16.80s | exit 0; 10/10; 14.44s, plus final production-paired history flow 1/1 at 5.40s | Owned disposable PostgreSQL 17/pgvector; final one-case check overlaps the matrix. Runtime changes and concurrent load prevent a pruning-only comparison. |
| CI isolated Prisma replay + backend runner | No comparable qualified pre-edit run | exit 0; 307.68s; 86 migrations; backend 3185 total / 3074 passed / 111 skipped | Fresh owned disposable PostgreSQL 17 database; original wrapper dropped its schema. This includes generation/replay/backend preparation, not the shared suite; no comparison to the unit-only channel. |
| Workspace typecheck / final backend tsc / preparation HTTP routes / LLM config | Prior phase evidence | exit 0; workspace 24.34s; final backend tsc; routes 3/3 at 1.34s; LLM 5/5 at 0.59s | Final OpenAPI parse has no duplicate keys and 2027 local refs resolve; DB context/type consumers passed. No build requested or run. |

The local execution of the actual CI wrapper passed. No hosted CI jobs, checkout/install/cache/image/publication settings changed, and no hosted timing/cost result is claimed. Other 101 default-skipped conditional registrations were not activated by this T-156 cleanup; live-provider, cross-repo/native or device-specific acceptance outside this slice remains unrun rather than counted green.

Environment closeout: verified this run’s nonce/comment marker and container ownership, then removed the disposable container (both databases), CI artifacts and private connection/test logs. No named-local schema, feature switch, credential or provider resource was changed.

Test setup limitations: the first relational preflight correctly rejected a URL without explicit public schema; a first CI wrapper attempt reused a database whose vector extension was in public, outside the wrapper's single-schema search path, and failed during migration before any tests. Qualified reruns use explicit public identity for the native matrix and a fresh separate database for the CI wrapper. These setup attempts are excluded from passing counts and comparisons.

## Current retained evidence after repository maintenance

The repository-wide cleanup is separate maintenance, implemented at `f03be5c4` (native CI entry at `058606d0`, remaining Prisma HTTP qualification at `6321530d`), not additional T-156 implementation. The preceding pruning counts describe `4e591d97`/`39871b69` only. Current execution boundaries and deliberate detail-coverage exits are maintained in [test-retention.md](../../../docs/context/process/test-retention.md); broad historical matrices are not current guarantees.

| T-156-related evidence | Current result / baseline | Qualification |
|---|---|---|
| Native preparation/science/interpretation/Closure/Packet flow | 10/10, zero skipped, within the 62/62 retained PostgreSQL core qualified by `6321530d`; disposable pgvector PostgreSQL 16 | Original nine explicit interpretation commands, dispatch ambiguity, local recovery, historical head/watermark, positive/negative/inconclusive exits, frozen-policy Packet and flag-off history remain. Controlled HF/LLM transport; no actual provider spending. |
| Fast retained preparation/continuation owners | scientific-source 4, template 4, continuation-stage resolver 1, continuation service 2 registered cases | Other field/status/layer permutations exited; native flow and one-action/selection boundaries retain the core. This is physical pruning, not a new broad matrix. |
| Final default and paired checks | `pnpm test`: 477 total = 407 passed + 70 conditional skipped, 26.53s; workspace typecheck passed, LLM config 2/2, Python 6/6, OpenAPI 2027 refs resolve, DB context and matrix/manifest/governance checks passed | Source `f03be5c4`; macOS arm64. Conditional skips are not passes. The isolated native entry separately executed all 62 selected cases; the mixed runtime file selects its exact Prisma HTTP case and retains raw counts, so non-target paid canaries are not claimed or executed. No build or desktop-client acceptance was performed. |
| Existing CI wrapper and migration drift | backend 474 = 404 passed + 70 conditional skipped; wrapper 30.91s; 86 migrations; shadow drift exit 0 at 1.91s | Fresh owned PostgreSQL 16 databases; wrapper schema and both containers removed. Earlier 307.68s wrapper used PG17, so image/preparation differences prevent a pruning-only speedup claim. |

This maintenance qualifies the recorded Phase 3 slice only. It does not widen implementation, real HF/LLM budgets or named-local deployment, and does not prove a writing-client path. The user's subsequent UI exclusion and the current backend/API acceptance items follow; the old client item is superseded, not passed.

## Phase 4 scope correction — backend/API first

| Claim / reference | Check / procedure | Latest result | Baseline / source | Evidence / limitation |
|---|---|---|---|---|
| Current scope | User explicitly requested no UI now and unified UI design later | confirmed | Conversation; `2aac2dc1`, 2026-11-03 | T-156 改为后端/API、固定写作交付与逐数字追溯；UI/mock/renderer/客户端构建走查退出当前任务，不能再作为开工或完成前置。仅规划修订，未授权新实施。 |
| Superseded UI qualification | Inspect `8391796f` and reconcile the original client acceptance label | superseded, not passed | `8391796f` → current planning delta, 2026-11-03 | 旧 `pi-writing-client-walk` 未执行，因用户明确收窄任务 outcome 而撤出本任务，不是通过或用 API 测试冒充客户端。新的 `pi-writing-api-delivery` 尚未执行。 |
| Source and authority gap | Read-only inspection of PI writing owner, scientific observation/comparison contracts and continuation entry | observed | `2aac2dc1`, 2026-11-03 | 固定数字表/来源清单和完整 trace API 仍待补齐。scientific-continuations POST 有副作用，不能作为只读状态查询；数字必须从 owner 结果派生，自由 payload 不是科学数字权威。 |
| UI coordination boundary | Read T-158 opening records and query task identity; preserve foreign worktree changes | observed, coordination open | `2aac2dc1` plus T-158 uncommitted opening draft, 2026-11-03 | T-158 是唯一有效的统一 UI 任务；其草稿仍引用 T-156 的旧 client-walk，需在其规划收口时改为后端/API 依赖并明确客户端验收。本轮未修改/提交对方草稿，不声称范围接管已完成；T-156 不等待 UI。 |
| Real acceptance ownership | Re-read T-154 verification | unchanged | Main worktree, `2aac2dc1`, 2026-11-03 | T-154 原 real-canary-acceptance/named-local-deploy-confirmation 仍为唯一 owner；Phase 5 等待其适用基线的实际结果，改为真实 API 综合链，不增加 UI 前置。 |
| T-156 planning consistency | Scoped sync preview/apply/lint; global sync preview/strict lint; acceptance/ownership/link invariants and diff check | passed (documents only) | `2aac2dc1` plus current replan, 2026-11-03 | 仅修改四份 T-156 任务文档；scoped sync 前后对外部 hub/T-158 草稿逐文件核对，字节不变。API 开放项未通过、A6–A8 保持开放、kickoff ready/Authorized boundary none；结构检查不代表 T-158 的旧依赖已完成语义同步。未运行应用、测试、构建或真实费用操作。 |

上述规划检查点当时没有实施，Authorized boundary 为 none。用户随后明确授权 through phase 4，当前结果见下节；Phase 1–3 的旧记录仍保留其原基线，不扩大为客户端或真实 provider 通过。

## Phase 4 implementation and API qualification

Baseline: Phase 4 implementation `04740f25` (comparison `892e844a..04740f25`), macOS arm64 / Node / pgvector PostgreSQL 16. User explicitly authorized implementation, verification and commit through Phase 4 on 2026-11-03. This replaces the preceding planning-only boundary; no UI, production build, real HF/LLM fees or named-local deployment was authorized or performed.

| Claim / reference | Decisive check / result | Qualification and limitation |
|---|---|---|
| `pi-writing-api-delivery` — complete HTTP path, A6 | New single native case `fixed scientific writing delivery survives HTTP replay and restart without new provider effects`, retained in `experiment-preparation-relational.integration.test.ts`; final file **11/11 passed, zero skipped** | Actual localhost random-port HTTP: human-authored design preview → exact human confirmation → accept/WorkOrder → standing HF authorization/start → native worker collection → HTTP continue/finalization → explicit ResultAnalysis → explicit proposal ID/hash Closure → native relay Packet → Claim/trace gate/ready Dossier → fixed WritingEntryPacket/JSON/CSV. Only admitted project/Cycle/assertion preconditions are seeded; no completed Packet/Result/dossier is preloaded. Worker/relay are original backend owners. Controlled HF transport and ordinary gateway response are explicitly test fixtures, not real scientific evidence. |
| Numeric and research lineage | Assert fixed Dossier/Closure/proposal/report hashes, exact Result/observation and sealed manifests; base **700000 ppm = 70.0000%**, LoRA **600000 ppm = 60.0000%**, native comparison **−100000 ppm = −10.0000 percentage points** | Protocol validation passes while Closure disposition is **negative**. Difference comes from the native comparison fact, never display subtraction or LLM prose. Snapshot includes accepted preview/binding, source Result/manifest, observation refs, protocol, report ref, invocation/model/proposal and generator rules/profile hash/content hash. Preserved upstream identity is `result-manifest://<hash>`; no claim of per-sample replay or a raw HF download URL. |
| Read-only, scope and key refusals | Actual GETs compare domain counts, model sends and price reads before/after; wrong project/preparation, pending receipt, stale head, unscoped branch, stale Closure watermark, no budget, numeric injection and flag-off new delivery refused | Counts cover receipt/consumed confirmation, Attempt, Result/report/REU, invocation, Closure/Packet and writing packet. No GET calls continuation/finalizer or live pricing. Exact pending/stale preparation cannot borrow another branch/revision. Original authorization failure remains HTTP 422; malformed scientific command 400; scope/currentness refusal 409/404. Ready-only/strong-Human/failed/unsupported gates retain the prior focused/native core. |
| Replay and decisive restart | Concurrent initial scientific POSTs and exact repeats converge on one ID/created_at/content; reconstructed backend and an independent OS process/caller return byte-identical JSON/CSV and original packet | Same project gets another Cycle/Run and a changed head; accepted authoring input changes. Existing delivery stays frozen. Continuity-off historical reads and exact packet/interpretation replay preserve the original response. One primary interpretation send; separate explicit lost-response attempt sends once and remains ambiguous on HTTP replay (two total across those distinct commands). Each controlled two-cell Run creates exactly two HF jobs; queries/replays add none. One primary Closure/REU/writing packet remains. |
| Retained PostgreSQL core | `pnpm test:postgres -- --image pgvector/pgvector:pg16`: **63/63**, 23 files, five owned DB identities; all groups passed, zero skipped | d19 33, t153_p5 3, packb 14, packc 5, packc_pi 8. The final explicit report ID/hash projection addition was requalified through the entire affected preparation/science/HTTP file (11/11); unrelated core files are unreachable from that additive snapshot property. Disposable native identities/COMMENT markers are enforced; no named-local database. |
| Default suite and contracts | `pnpm test`: **487 total = 416 passed + 71 conditional skipped**, zero failures; final backend 27.74s. Workspace typecheck/DB context passed; LLM config 2/2, Python 6/6, both matrix self-tests and slot manifest check passed | One new cohesive native case; no restored field/status/layer matrices. Default skips are not passes; native runner separately activates its selected core. OpenAPI YAML and **2071** local refs resolve, recursively expanded delivery schema exactly matches shared; served route census passes. No desktop build/client acceptance. |
| Existing CI wrapper and drift | `pnpm ci:prisma-smoke`: backend 484 = 413 passed + 71 skipped; wrapper 32.03s. `pnpm ci:prisma-drift`: exit 0, 2.07s | Fresh separate owned pg16 smoke and shadow databases; 86 migrations. No new schema/migration/config/secret/Prompt changes. Final additive report-ref field is checked by shared/typecheck/schema equivalence and the affected 11-case native file; it does not reach wrapper schema/migration behavior. |
| Joint review | Root review plus one read-only `review-code` reviewer against `892e844a` and approved Phase 4; no unresolved findings | Exact preparation inspection could borrow another branch or a new revision. Fixed with pending/head-drift refusal and actual HTTP tests. Initial Prisma no-op upsert could race during concurrent first creation; replaced with immutable create/unique-conflict read, confirmed by native simultaneous HTTP requests. Unknown raw scientific fields now return 400 before Fastify stripping. Final source/report integrity uses original native hashes. |

Environment closeout: verified the owned container label/nonce and live database COMMENT marker, then removed the disposable container (native preparation, smoke and shadow databases), private connection/test logs and CI artifacts. The retained runner independently removed its five owned databases/container. No named-local schema, product flag, credential or provider resource was changed.

`pi-writing-api-delivery` is passed at `04740f25`: Phase 4 closes and A6 is checked. A8 remains open for target-environment pairing and task convergence; A7, Phase 5 and both target-environment items below remain open. T-154's original `real-canary-acceptance` and `named-local-deploy-confirmation` are still outstanding on re-read; no ownership transfer or real acceptance is claimed. Foreign T-158/hub drafts are preserved; its UI dependency alignment remains for that task's own planning.

## Phase 5 native output-bound follow-up

- Isolated candidate `ffb4d4b42adf7c0007329133d9c006cfcf7c95d4` is `a3d17f16` plus five native-limit/config/test files and this task pair's prior documentation checkpoints. No newer main application change, migration, secret, live switch or provider submission is included. Main integrated it in `b650c7d`; that merge is not the deployment candidate. Named-local remains at a3d17f16.
- Red/green at registry → gateway reproduced the missing native limit, then verified the configured cap reaches both the durable before-dispatch snapshot and actual HTTP body. A second red/green fixed standard service tier so account-level auto-tier selection cannot invalidate the standard-price assumption. Invalid zero/fractional limits and priority tier are rejected; another PI profile retains its prior default.
- Shared/backend TypeScript and `llm:config:check` passed on the isolated candidate; Prisma client generation only, no database connection/migration. Nineteen distinct focused tests passed (16 config/registry/gateway, 3 ResultAnalysis runtime), and all 19 passed again on the main merge. The separately rerun two loader tests overlap the 16 and add no distinct evidence. Existing no-retry, no-curl-fallback and no-redirect-resend checks remain green.
- Root review plus one read-only reviewer found no unresolved patch defect. The reviewer independently reran 16 config/registry/gateway tests and diff checks. The cap qualifies only default openai-balanced ResultAnalysis; other explicit options and unrelated PI calls retain prior configuration.
- Official [reasoning guidance](https://developers.openai.com/api/docs/guides/reasoning#controlling-costs) confirms the native limit includes reasoning and other generated tokens; hitting it can yield incomplete output and still cost money. Retain that result under existing once semantics without automatic retries. The current [API pricing table](https://developers.openai.com/api/docs/pricing) lists short-context standard input/output at $2/$10 per million and cache writes at $2.50 (30m) / $5 (12h); long-context input/output are $4/$15 and writes $5/$10. The 8,192 generated-token allowance contributes $0.08192 at short-context standard rates or $0.12288 in the long-context tier. Input, applicable cache-write terms and prior requests remain additional; do not price a whole call from its output cap alone.
- `llm-acceptance-cost-bound` is **not passed** by this unit. Still obtain the actual frozen input including schema/framing, final option/model/wire, execution-time quote and cumulative $1 remainder after the preliminary embedding estimate. Do not treat characters/4, timeout or fixture usage as an exact billed-input bound. [Token-counting guidance](https://developers.openai.com/api/docs/guides/token-counting) covers exact input counts including request structure. No token-count or interpretation provider request was made by this offline check. Restricted `state/phase5c/llm-native-bound.json` records candidate/code hashes and qualification limits.

## Independent AG News source preparation — 2026-11-14

- Scope is exactly three selected records in TitleCard `title_card_a2d5cbd3-7b73-4fa1-8853-14941bc49cf1`, not a library-wide corpus count or the 2,000/1,000 workload rows: [LoRA v2](https://arxiv.org/abs/2106.09685v2) `LIT-2514`, [Character-level ConvNets v3 / AG News source](https://arxiv.org/abs/1509.01626v3) `LIT-2515`, [Qwen2.5 report v2](https://arxiv.org/abs/2412.15115v2) `LIT-2516`. Versioned metadata, original PDF bytes, parser documents and paragraph checksums are retained by the original product owners. All three remain rights `UNKNOWN`; no redistribution or commercial permission is inferred. An abstract's `user_entered` ingestion label is not a Human research decision.
- Operational baseline is the unchanged named-local `a3d17f16` process. Comparing a3d17f16 with `ffb4d4b4` proves the source-processing/search/checkpoint implementation and schema are identical; the five changed application/config/test files concern the separate default ResultAnalysis route. Candidate `ffb4d4b4` remains the sole authorized future live baseline and is not deployed here. The operator skill lint passed against the deployed export (57 endpoint operations, 7 nodes, 28 policy fields).
- Codex prepared 29 focused, source-scoped dossier items (9/10/10), separating actual paper claims from labeled operator implications. Each request passed the native dry-run without issues or repaired source refs, then the same request bytes were imported once. All 29 items preserve paragraph/document/checksum refs, `curation_source=codex_curated` and item provenance `model_generated`; the import's telemetry confirms zero generation requests. No Human review was synthesized. Empty dossier categories are not assertions that the papers lack those contents; the Qwen decontamination paragraph is parser-truncated and its missing formula is not used.
- Three deterministic chunk-only runs and three explicit embedding/index runs completed. All seven current stage states are SUCCEEDED for each selected source, with 166/85/160 chunks and matching vector counts. Active index version IDs are `480ccdab-3377-4b52-a125-b1e22eae5ef3`, `4f10b1ac-5a0b-47ab-878a-bf7de003cc52`, `725f4813-3eaa-417a-8395-1c41e419af38`. This proves processing/index activation, not a reviewed source-quality status or canonical `EVIDENCE_READY`; those original consumer gates remain required. No topic profile was invented or foreign research scope changed to obtain quality activation.
- The embedding-only scope used the existing `text-embedding-3-large` route at the [current official $0.13/M input-token quote](https://developers.openai.com/api/docs/models/text-embedding-3-large). Frozen input texts yield a conservative UTF-8 byte bound plus per-item margin; configured gateway retry and fetch→curl fallback were included (at most four sends per batch in that direct transport scope), producing an input-cost bound $0.14099020 and a $0.15 preparation reservation within LLM $1. Actual canonical telemetry is three requests, zero retries, 69,850 tokens and $0.00908050. Including the earlier 29-token retrieval request gives **four embedding requests, 69,879 input tokens, zero retries, $0.00908427**. This is a usage/known-price estimate, not an account invoice. Keep the $0.15 source-preparation reservation until charges are reconciled: gateway telemetry does not separately count every fetch/curl network send. Conservative allowance for later LLM preflight is $0.84999623 after this reserve and the earlier retrieval estimate; do not release it merely from reported usage or use it for automatic generation. `source-embedding-budget.json`, per-source run/readbacks and `source-preparation-usage.json` hold the restricted operational evidence.
- The persisted pool `literature_snapshot_1d9d7b64-6809-4159-828f-b66f46f0f651` resolves the original TopicSeed and the three current sources. SearchPlan `search_plan_0d63af89-fd47-4f15-9496-d5bcb35f0d59` and SearchRun `search_run_ab5cccf4-845c-4f88-bcf7-f4b7ecb73fd0` truthfully record an already performed **manual primary-source review**, no new retrieval call, `run_status=partial` and partial exact-setting nearest-work coverage. They do not represent a full-library search or systematic novelty review.
- EvidenceMap `evidence_map_2635d9bf-c799-4e3f-b2e0-be61c6239e90` (`t154-agnews-primary-landscape-v1`) contains six fulltext-backed source-claim units: one method support, two transfer/generalization challenges, two selected method/model baselines, one benchmark context. Source statements and Codex interpretation remain separate. The narrowed purpose is a fixed-setting engineering evidence/acceptance gap, not an invented unsolved LoRA research problem. Published errors and flagship model scores are not copied into canary results; base-zero-shot means the unchanged **Instruct** checkpoint.
- Native checkpoint `research_checkpoint_5499d0c0-6ea5-4ea2-96e5-659c27550fa3` is **pending**, policy `eligible_for_human_review`, policy issues/open objections zero, decision null and no next authorized transition. Target snapshot hash `a59a4a8a61bc2f62c0f122cf26956ec26a8f186526bff361ac2e09bbe70fa029`; packet hash `bc2e45cff341d6f5dcc4c6add76228eeca2341e1dad04332454330f0557f7b27`. [The review summary](artifacts/phase5c-evidence-landscape-review.md) exposes the exact source scope, nearest-work/negative-pressure content and limitations for the user's decision. Recent-overlap and near-duplicate coverage remain unverified. Need creation waits for this exact Human landscape decision; need/N7/promotion/PI design and preparation are not accepted yet. Read packet/currentness before recording any later decision.
- No HF Job or ResultAnalysis was submitted; no code, migration, deployment or switch changed in this preparation checkpoint. All six new scoped processing runs are terminal (`SUCCESS`, each step `SUCCEEDED`), verified through their canonical list/read APIs. The 29-item source-ref/checksum consistency check passed; both known HF credential values were absent from 85 scoped receipt/task files. Auto-advance/background/continuity/HF settings remain at their resting values. The wider PI/EF/global recovery census is the earlier dated T-154 evidence and must be repeated at enablement; terminal selected runs are not a substitute for that census.
- Current backup qualification remains T-154's pre-deployment 82-migration snapshot, excluding new source objects, dossier/vector/checkpoint data and raw files. Consume T-154's refreshed `named-local-backup-restore` qualification before the first irreplaceable run. This checkpoint created no backup and did not change the agreed recovery procedure.

## Outstanding verification

- `integrated-hf-preparation-to-writing` — Phase 5，A7；证明 named-local 的新增准备/接续 API 链以真实 HF 结果到固定 WritingEntryPacket，可完整回溯接受设计与封存输出，并完成增量重放和决定性恢复。Evidence: 后端/契约/配置基线、用户/项目/Run/结果/交付身份、实际 HTTP 与 provider/数据库记录；不要求正向研究结果，也不声称客户端通过。Condition: Phase 4 完成、接受的独立研究源/准备具备、`llm-acceptance-cost-bound` 通过；T-154 先在本任务提供的准备输入上验证并记录其原验收，再消费适用结果完成固定交付。2026-11-14 本次真实综合验收已授权，仍不等待统一 UI。Owner: T-156；原 HF 供应商验证只依赖 T-154，不重复持有。
- `named-local-continuity-deploy-confirmation` — Phase 5，A7/A8；确认本任务新增后端/shared/HTTP、配置与必要迁移在 named-local 配对部署，验证恢复/关停；不重复 T-154 的原部署项。Evidence: candidate HEAD、契约/配置/schema 配对及回滚边界；Condition: 实施完成并取得 named-local 部署授权后在既有环境执行，不要求新 UI；Owner: T-156。当前没有后续任务接管，本项在本任务完成前必须关闭。

- `llm-acceptance-cost-bound` — Phase 5C，owner T-156。证明实际 ResultAnalysis wire 有原生输出 token 上限，冻结输入的保守 token 上界及当前报价与已发生调用累计不超过用户 LLM $1 上限；保留 receipt 的一次发送/歧义不重发，不能用 timeout 或抽象 output_budget 代替金额依据。Evidence: 经确认的新候选/config hash、实际 wire 的离线核对、边界拒绝和实际 usage/费用资格。Condition: 用户已确认隔离补齐并已完成离线 wire 核对；EF 合格结果封存后、真实解释发送前，冻结实际输入并完成金额资格，不阻塞首个 HF Job；当前 a3d17f16 未通过；ffb4d4b4 只关闭原生输出约束子项，实际输入的金额资格仍开放。T-154 原验收消费此结果，不转移其 provider 验收。

用户在本次就绪核对后明确同意 `max_output_tokens=8192`、冻结输入/当前报价/剩余额度核对、保留一次发送与歧义不重发，并要求隔离于当前开发改动、离线验证后重新固定候选。该批准不构成 `llm-acceptance-cost-bound` 已通过。

## Phase 5 readiness record — updated 2026-11-14

The initial 5A review used `main@4591c1f7` with Phase 4 acceptance at `04740f25`. The shared named-local runtime is now pinned to `a3d17f16`. T-154's `786cb118` checkpoint records its capability-off deployment, paired source/configuration and restart/history evidence. Later main commits are outside that deployed export.

| Check | Observed | Gap |
|---|---|---|
| T-154 dependency | Shared capability-off deployment passed at `a3d17f16`; original `real-canary-acceptance` remains T-154-owned. Its new readiness receipts qualify pins, scopes and idle census. | Hosted real intake requires T-156 continuity/completed preparation and a confirmed N7 source first; later consume T-154’s original acceptance for fixed delivery. Ownership is unchanged. |
| Database | PostgreSQL 17.7 / pgvector 0.8.1, `postgres.my_researcher_dev`. All 86 migrations are applied, including both T-156 receipts. T-154 verified preserved historical data, empty new tables and an empty candidate schema diff. Its pre-deployment backup/restore evidence is in `dc50de32`. | T-156 retains its continuity/recovery confirmation. The backup is the 82-migration rollback baseline and must be assessed against subsequent data changes before use. |
| Runtime configuration | Candidate `a3d17f16` is healthy on loopback port 3000 and survived a graceful restart. All six repositories explicitly use Prisma. HF intake/control/authorization, simulation, continuity and background work are off. Shared/OpenAPI/LLM/template sources and generated Prisma client are paired. | Real integrated acceptance is authorized; qualify the remaining T-156 capability/recovery behavior only after source/cost prerequisites hold in the paired environment. Its deployment and integrated acceptance items stay open. |
| HF access | T-154 read-only checks on 2026-11-14 confirmed both token owners/scopes, private output Dataset, exact private code bytes, $10 current credit and zero listed Jobs. | User deferred Jobs rotation; keep existing reference. Actual mount/create/cancel/upload/collection still require T-154’s real check, with no Job submitted this round. |
| Business scope | Recovered prior projects concern SciFact. User selected a separate fixed AG News/LoRA line; product APIs created/read back draft TitleCard `title_card_a2d5cbd3-7b73-4fa1-8853-14941bc49cf1` and TopicSeed `topic_seed_4fb518a4-9e07-45a7-b971-ce727abaf0ec`. | Three sources now completed all processing stages and a native evidence-landscape packet is pending Human decision; no accepted need/N7/promotion/PI project/Cycle/design exists. Resolve the exact review and original quality/readiness gates; do not graft historical owners or seed accepted rows. |

The candidate materials below separate repository facts from inputs that require a choice or external evidence.

| Material | Read-only verification available | Input or authorization needed |
|---|---|---|
| Dataset and model | T-154 records AG News pin `eb185aade064a813bc0b7f42de02595523103ca4` with both actual shard byte hashes; Qwen pin `7ae557604adf67be50417f59c2c2f167def9a775` is public/ungated. | Include these in the exact accepted design/preview; source-terms policy remains research/non-commercial, aggregate output only, with `unknown` license metadata recorded truthfully. Model bytes were not independently hashed this round. |
| Code and container | Workload and authority files are versioned in the candidate. Compare the published code commit with those files and check the image digest and platform. Local `requirements.lock` SHA-256 matches the bundle at `fb71bcc0e6cd683c147b48302abf011e9eaa0c53c4a361345efb0676f860d205`. | Private model repo `WillYu1007/my-researcher-canary-code` published the three workload files under `workloads/hf-ag-news-lora-canary/` at `d012c5f361df33b19832b968c6798895a910a259`. All three remote files match a3d17f16. Registry manifest/config verification pins the CUDA image to `sha256:c8268a92a69bd500f8be0e665b2630ee006dadaf7bfbc24249141b15ff622755`, Linux/amd64. Actual HF startup remains unqualified. |
| Identity and output | T-154 implemented and offline-qualified separate Jobs and Dataset credential routing at `7c5fbcd5`. Candidate `a3d17f16` now carries that split and the independent references into named-local. | Private output Dataset `WillYu1007/my-researcher-canary-results` is configured. Live permission, private code mount, upload and exact readback remain T-154 prerequisites for integrated acceptance. |
| Execution envelope | Checked-in WorkOrder suggests `t4-small` and 3,600 seconds. Use execution-time pricing to calculate the reservation and compare it with the ledger. | User authorized HF cumulative $3 / LLM cumulative $1. Concrete project-scoped HF envelope is not issued. Four cumulative embedding requests report $0.00908427; actual ResultAnalysis remains zero and still needs actual-input `llm-acceptance-cost-bound` qualification after EF results. |

The named-local deployment checklist is ordered by dependency.

1. Reconfirm the candidate and exact database target. Verify the backup and restore procedure and compare migration history before changing the target.
2. The approved migration set was applied under T-154 on 2026-11-14. It comprises `20261023120000_add_execution_authorization_v2` and `20261023130000_add_experiment_foundation_hf_jobs_provider_v1` (T-154), then `20261102090000_add_experiment_preparation_receipt` and `20261102140000_add_scientific_interpretation_invocation_receipt` (T-156). The read-back ledger is 86/86 with zero unfinished entries.
3. Pair backend/shared/OpenAPI, generated Prisma client, `.ai/llm` and authority templates. Verify the running process and effective settings. Check the v2 cutover, admission, asset authoring, closure, scientific validation, standing authorization, continuity, and HF intake/control-drain dependencies against `env/contract.yaml` and runtime composition. Record effective values before and after any authorized flag change.
4. Verify historical and scoped reads, approved shutdown behavior, and the recovery path. Preserve readers, existing reservations and control/relay processing until committed work is terminal.

T-154 completed shared migrations, paired deployment and capability-off recovery. The user now authorizes real integration within HF $3 / LLM $1, while exact source acceptance and cost qualification remain prerequisites. All background/capability switches stay off. Its census finds both outboxes and provider commands terminal, no runnable literature work and no preparation/finalization backlog; repeat it immediately before enabling global workers. Close intake first on stop and retain control/relay, scientific sealing and required credentials until existing jobs settle. Both T-156 acceptance items remain open.

## Phase 5 acceptance and evidence plan

用户于 2026-11-04 确认 5A/5B/5C 路线及 T-154 归属，2026-11-14 授权真实综合验收及 HF $3 / LLM $1 总上限。两项原 T-156 验收和新增费用资格检查均开放；草稿研究起点不等于 Human 接受。

| 边界 | 进入条件与通过证据 |
|---|---|
| 5A 候选与授权 | 记录候选 commit、T-154 两项证据及适用性、实际目标身份、各自操作授权和待补项。真实运行前分别核对 HF 预算和一次显式 LLM 解释费用。 |
| 5A HF 材料与业务起点 | 个人 namespace 与 token owner 一致，核验 Jobs 管理、固定输入读取、既有私有输出 dataset repo 写权限及可用额度。固定数据、模型和代码 commit、镜像 digest、依赖锁、分片 checksum manifest 和数据策略。按执行时报价核定 flavor、timeout、并发、额度、期限和撤销方式。记录有效项目、Cycle、assertion、设计与 Human 确认。凭据只记录脱敏引用。 |
| 5B 部署确认 | 核对授权目标的 PostgreSQL 17.x、pgvector、备份恢复方案和实际迁移状态。保留候选 commit、运行进程、持久化仓储、实际配置、两项 receipt migration、shared/HTTP、`.ai/llm` 及模板版本证据。验证关停 intake/continuity 后历史可读、原 control/relay 可继续处理已提交工作。 |
| 5C 真实运行与交付 | 一条真实 HTTP 链从 preview/accept 生成绑定 WorkOrder，正常路径两个 HF Job 加一次显式 ResultAnalysis。原收集、验证、信任接收和显式审阅生成 Closure/ResultInterpretationPacket，再经 Claim/Dossier 交付固定 JSON/CSV。记录实际调用和账本结算。 |
| 5C 恢复与重放 | 首选外部 Job ID 落库后、尚未结束时受控重启后端，核对原 Attempt/Job 继续收集。按原 key 重放并核对原 packet、JSON/CSV hash、外部调用和 canonical 对象计数。结果不明时保留原回执并停在既有发现或人工判断边界。 |
| 5C 科学资格与收口 | 分别记录执行、协议资格和研究结论。协议合格且原审阅门满足的负结果、不确定结果可完成交付。failed/unsupported 保留失败身份。两个 T-156 验收项及依赖证据齐备后关闭 A7/A8，完成质量和语义收敛。 |

固定 WritingEntryPacket 作为两条追溯链的交点。研究接受链保留设计/确认、preview/receipt、WorkOrder/Run、可信 REU、invocation/提案、Closure、ResultInterpretationPacket 和 Claim/Dossier 的原身份。逐数字链保留 observation/comparison、Result/report、协议、Run cell/Attempt/HF Job、封存 manifest 和生成规则。实际 HTTP、数据库及 provider 记录以同一运行身份关联。原始 HF 输出 commit/path 在受限验收记录中与封存身份核对，API 使用脱敏 `result-manifest://hash`。验收范围为已保存的 aggregate 输出。

## Phase 4 API acceptance — `pi-writing-api-delivery`

| Criterion | Observable acceptance evidence |
|---|---|
| 完整 HTTP 路径 | 从已接受设计开始，经规范 API 完成 preview/accept、推进、显式解释/提案审阅、Closure 及既有 Claim/Dossier/WritingEntryPacket 命令，回读固定写作包与数字表。显式 Human/费用边界可核对；不绕过领域 owner 直接写 DB，不预置完成 Packet。 |
| 只读与恢复 | 阶段/阻塞/可用动作/trace 查询不消费确认、不启动准备/收尾、不创建 HF 或 LLM 效果；查询前后对象/调用计数不变。新调用进程与后端重启后能按原 ID/key 读取和重放，复用回执/响应/交付，不增加外部调用或重复 canonical 证据/Closure/Packet。 |
| 关键拒绝 | 少量固定场景验证过时提案/head 漂移、实际权限/授权不足、外部结果不明、功能关闭时的结构化原因与合法动作；不自动重发/接受或借旧来源冒充当前资格。历史查询与既有控制保持原服务边界。 |
| 固定交付与取数 | 固定 Dossier ID/version/hash 与 claim trace；每个 base/LoRA 指标和已验证差值可反查 exact observation/comparison fact、Result hash、Run cell/Attempt、封存输出与协议。单位/精度、取数/转换规则及生成版本/hash 随交付固定；缺失/不匹配来源不静默补成最新值，新 Run 出现后旧交付仍指原版本。 |
| 科学语义 | API 分别返回执行状态、协议资格与支持/反驳/不确定结论；负结果/不确定结果在原门允许时可以完成审阅与交付，failed/unsupported 不获合格证据身份，强主张 Human 和 ready-only 保障保持。受控样例不证明真实 HF 或论文获得支持。 |

最小验证为一条完整 API 路径（优先负结果或不确定结果）、一次决定性重启/重放、无副作用查询和少量关键拒绝；其余领域保障复用 Phase 3 核心，不复制全层状态矩阵。证据由实际 HTTP、原生持久化/回读和调用计数共同支撑，不要求 UI、截图或桌面构建。

研究/接受链与逐数字取数链按 architecture 的 Phase 4 backend/API delivery contract 核对，在同一固定 WritingEntryPacket 汇合。模板只有 aggregate 工件，不要求或宣称独立重算未保存的逐样本预测。客户端设计/走查属于统一 UI 工作，其依赖记录待自身规划收口，不能记为本任务已通过；真实 provider 和 named-local 事实仍分别由 Phase 5 与 T-154 对应项持有。

## Deployment changes

- 当前实现检查点：准备、确定性收尾、显式 invocation、handoff reader/actions 和原 Closure/Packet 恢复已实现并与 shared/HTTP 配对。2026-11-14 T-154 部署关闭能力的共享候选 `a3d17f16`；真实综合验收随后获授权，continuity/恢复仍待源和费用前置满足后核对。
- Phase 4 已实现只读 scientific-state、固定 writing packet/JSON/CSV 及配对 shared/OpenAPI；科学快照复用现有 packetPayload，无新迁移、开关或秘密。部署 reader/shared/HTTP 必须配对，仍由 `named-local-continuity-deploy-confirmation` 持有，不把隔离 API 验收算作 named-local 部署。本任务不变更 UI，也不把桌面构建或统一 UI 就绪作为部署前置。
- 目标环境为 named-local；`named-local-continuity-deploy-confirmation` 由 T-156 持有。Phase 2 migration `20261102090000_add_experiment_preparation_receipt` 与 Phase 3 migration `20261102140000_add_scientific_interpretation_invocation_receipt` 均已在 2026-11-14 的 T-154 部署窗口应用。Prisma diff 为空，新 receipt 表为空，无初始化数据。配对客户端与源码属于候选 `a3d17f16`，本任务的 capability/recovery 验收仍开放。
- 新能力使用默认关闭的 `PAPER_IMPLEMENTATION_EXPERIMENT_CONTINUITY_ENABLED`；启用需新表、durable PI/EF composition 、v2 cutover/admission/asset-authoring 配对；实际执行另受既有 HF intake/control/authorization 能力约束。它不替代 HF/LLM 费用授权；无新秘密注入路径，复用 T-154 既有引用。
- 新 WorkOrder optional preparation binding 与 shared schemas/hash、snapshot readers、OpenAPI 与实际 API 消费者配对发布；统一 UI 后续按契约接入；旧无 binding 请求 hash 不变。新记录落库后完整退回旧 reader 可能不兼容：回滚先关新组合能力，保留配对 reader 与 additive tables，不能删除已接受命令/证据。
- 部署还须包含 `workloads/hf-ag-news-lora-canary/authority/` 版本化模板，准备 semantic hash 会阻断未经重审的 mapper/spec 变化；不单独更换旧 snapshot reader。
- T-154 两个既有迁移、HF 凭据引用、输出 repo 与原 capability flags 的部署确认继续由 T-154 持有。本轮只新增 draft TitleCard/TopicSeed 及一次规范检索；没有修改秘密、充值、上传代码、启用开关或提交 HF Job。
- Phase 3 已在既有 ResultAnalysis scientific runtime/gateway 接入 scoped 一次发送与恢复；生产 Prompt/模型路由不另设配置源，旧 feature 的重试/response policy 不整体更改。新旧 shared/HTTP reader 与 receipt migration 必须配对；开关关闭先停止新组合效果，保留已提交响应、历史 reader 与 relay/control。
- 后续恢复/回滚要求：保留已存在的作业、预算、不可变结果和历史记录；停用新增自动推进不能剥夺既有取消/恢复能力。若需收窄或破坏性迁移，先重新对齐路线。
