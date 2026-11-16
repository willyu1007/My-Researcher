# Phase 5C：真实 HF JobInfo 兼容失败与修复

状态：首次真实 CPU 验收发现兼容缺陷；外部作业已完成/取消，原失败记录保留，运行配置已回到静止。隔离修复候选 **`adab0086ab64dfcb2b3dbb7dc550c5c9b33daec2`** 已提交、离线通过并在 named-local 配对；55 项 GET 前后相同、重启通过，无迁移/新 HF Job，静止配置 SHA 保持 `4c211f0f…`。受控原生复验仍待完成。T-154 真实验收未通过，不将外部观察写成原生成功。

## 当前范围恢复与实际启用

- 执行前新完整归档为 `/Volumes/DataDisk/Data/Backups/My-Researcher/t154-pre-hf-20261116T152845/named-local.dump`，**8,481,456,608 字节**，SHA-256 **`696e02d963736c2476833532b67e36c0664e6bd6180092adce795cf6e4f9e062`**。覆盖 86 migrations / 272 tables；本次有界恢复 **119 张 PI/EF 表**并匹配行数/有序 JSON 抽样摘要，两条 preparation/revision 与 12 份外部来源通过。临时 DB 已删除。
- 本次有界恢复不加载 post-data 约束和其他表数据，不声称再次完成全库恢复；此前相同 86 项迁移 schema 的完整 272 表恢复证据独立保留。新归档捕获提交 HF 前的准备范围，不覆盖随后产生的 Job/Attempt/output；这些实际效果另由原生记录及受限操作证据持有。
- 启用前再次 census：仅科学/诊断两个已接受 WorkOrder 事件待 relay，无无关 outbox/provider command/文献恢复任务。后台物化科学 Run **`0d908e99`** / manifest **`ab7e8dbc…`** 和诊断 Run **`3f63c7b4`** / manifest **`aa0f863d…`**，均保留原 WorkOrder，未产生额外科学设计。
- 原生 envelope **`38be4cfc-de7b-41c6-8d00-72ad236ea0a9`**，同一 P512 / namespace WillYu1007、上限 **3,000,000 micro-USD**、cpu-basic/t4-small、并发 2、最大 3,600 秒、到期 `2026-11-16T19:45:19Z`。HF Billing 页面刷新仍 $10 / usage $0；双 token/私有固定材料与当前价格重新核实。授权无实际调用时用量读回 0。

## 首次 CPU 实际结果

| 单元 | 原 Attempt | 实际 HF Job | 结果 |
|---|---|---|---|
| upload-roundtrip | `ef_v2_real_attempt_b4a2cd65d9cf059658a52a168e70d27e23ae255b` | `6afab4aa23985fb9cd8454dc` | HF COMPLETED；产品 failed/provider_response_invalid，未原生收集 |
| cancel-wait | `ef_v2_real_attempt_1aa7c873b5f4dd2a3310c6246bfe33d638caf444` | `6afab4a929dd05ff0369d705` | HF 实际 RUNNING；产品已 failed。原生取消返回 409/EXECUTION_ATTEMPT_STATE_CONFLICT；为终止失管等待，仅对精确匹配原标签的这一 Job 经官方 HF API 应急取消，读回 CANCELED |

只有这两个 Job，没有重复 create。两条原生 Attempt 都保留真实失败终态；应急取消**不是原生取消验收通过**。原科学 Run 尚无 Attempt/Job。原生预算将两项完整预留 **6,680 micro-USD（$0.00668）**转为保守终态记账，active_reservations=0、remaining=2,993,320；未按外部时钟退款或重写账本。

writer 的实际上传/精确读取获得部分证据：私有 Dataset 的 commit **`da73a6993133a292726fe5fdf107490bb92292f4`**，路径 `attempts/58ed4bc579f5fe1502b30fa26bc9a232/result.json`，**1,127 字节** / raw SHA-256 **`7e27281aeebef3f77f0e271ec6a6e58254e3631ae956224a75909d4fe920cfed`**。独立 writer 按该 commit 读取，Run/Cell/TaskSpec/bundle 绑定及 34-byte fixture/摘要匹配。这是外部审计，**未伪造 CollectionAttempt、科学 Result 或 REU**。

## 根因、最小修复和验证

真实 JobInfo 返回 `timeout=1200`，不含 `timeoutSeconds`；每个 volume 增加 `configuredByUserId`。镜像、command/environment 摘要、参数、flavor、标签和固定挂载来源均吻合。旧匹配器对原请求字段/volume 对象做原样 deep equality，因此拒绝已创建的 Job，worker 将不可重试错误终态化。2xx create 的响应正文解析失败也会发生同类过早终态。

修复仅修改 transport 及对应测试：将已观察的 timeout 字段归一化，并只移除该已知 volume attribution；timeout 双字段冲突、只读权限、revision、未知 volume 字段等 authority 仍严格拒绝。成功 POST 的正文无法消费时只用既有精确 label/spec discovery，找不到时保留 create 栅栏，不再次 POST。没有修改请求/payload hash、原生终态规则、provider budget、凭据、schema/migration、模板、科学门或 LLM。

两个复现分别经历 red→green：真实 JobInfo 形状、成功 POST 的坏 JSON；严格源/timeout 漂移拒绝和秘密不回显也覆盖。相关 **23/23** 测试和 backend typecheck 通过；独立只读代码审查无未解决 Must/Should，另跑 transport **11/11**。此前两个旧基线全套限制不因此变成通过。

旧终态不会因修复而重开。后续软件复验在用户任务闭环授权及同一个累计 $3 账本内，最多另用一个固定两格 CPU 诊断分支；原 branch/失败历史不替换、不删改，每个新 Run 单元仍最多一次 Attempt、runtime retry_budget=0。它用于验证软件修复，不为科学效果补种子/调参/重训。配对已完成，后续先完成原生独立绑定，再显式执行；不反复自动购买失败作业。

原始受限证据位于运行根目录 `state/phase5c/controlled-hf-acceptance/`：恢复资格、启用 census、materialized-lineage、envelope、diagnostic-start/progress、外部 effect audit/containment、JobInfo authority shape、exact output audit、correction qualification。未记录 server secret 字段的值；原生错误/结果不含凭据。临时下载 cache 和控制窗口配置备份已删除，HF/continuity/background 静止配置恢复，当前配对 PID `91150`。本事件保留为失败证据，完整 HF/PI/固定写作验收仍开放。
