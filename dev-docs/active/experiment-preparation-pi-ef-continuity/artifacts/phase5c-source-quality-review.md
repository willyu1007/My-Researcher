# Phase 5C 来源质量入口：已确认的最小方案

状态：**用户已确认方案并授权至真实 Human 审阅前；72dfaa7c 已实现、通过离线验收/代码审查并关闭能力部署，停止点已达到**。部署及原生 N7 拒绝的事实已在 `df08c4e9` 收口；本文帮助审阅新增范围，不代替 roadmap，也不代表用户已经接受来源质量。

## 已完成的操作与实际阻塞

- 用户明确授权后，named-local 从 a3d17f16 切换到 adcdb4b5；源码/契约、Prisma client、86 项原迁移、关闭能力的启动/优雅重启/历史读取通过。原 N7 接受包和 N8 反馈保持原样。部署确认仍归 T-154。
- N7 logical attempt `t154-agnews-n7-readmission-47c90528-0292-4efd-b67e-8857e9f804c4` 的冻结请求只发送一次。服务在写 support/提交前返回 422：`LIT-2514` 对应的 EvidenceUnit 来源 `QUALITY_NOT_ACTIVE`。N7/N8 attempt count 仍为 2/1，工作流投影未改变；N8 四角色请求未发送。
- 三篇的七阶段均 SUCCEEDED，不等于质量激活。第一篇未激活是 API 实测；其余两篇的质量 assessment 尚不能通过现有单文献 metadata/processing 读口核实，不把代码推断写成运行事实。
- 当前人工激活只有 `PATCH /topics/{topicId}/literature-activation`：依赖采集 Topic scope，写全局 `manual_review/high_confidence`，缺少分数时回退为 100。四个现有采集 profile 没有本验收线的明确 owner。没有借用/创建 Topic、写入默认分数或直接操作质量业务表。

## 已确认方案

只补文献域的**质量审阅读取与人工确认 HTTP 入口**，复用已有 LiteratureQualityAssessment、仓储和直接证据 readiness。独立 TitleCard 可以审阅其现有文献，不必创建一个仅用于解锁质量门的采集 Topic。

1. 只读审阅上下文：返回当前质量事实、被审阅文献/原文/key-content 的版本身份和审阅 hash；无 provider、索引或业务写入。三篇先逐项读回真实 assessment，而非预设它们都是 needs_review。
2. 人工确认：绑定该文献与原审阅 hash、明确 Human 操作者和理由；通过现有质量 owner 保存 manual_review/high_confidence。**没有实质评分时保留 quality_score=null**，不把处理成功变成默认 100，也不自动补写其他研究接受。已有历史质量记录保留其身份；旧人工激活兼容范围在实施时核对，不借机全量重构。
3. 恢复：同一来源/同一审阅可回读原结果，来源或请求内容变化不能伪装成相同确认；旧审阅 hash 必须在写入前拒绝。审阅失败不激活，也不触发任何自动付费补救。

本入口会改变**文献级全局质量事实**，不只是本 TitleCard 的局部状态；审阅包必须披露这个影响。研究用途/权利/科学结论仍沿用原限制，不能由全局 high_confidence 自动推导。最终精确 HTTP 命名和字段按现有文献域惯例实现，无需另设质量状态机或数据库迁移。

## 三篇需要保留的实际用途

| 文献 | 可接受的原引用用途 | 必须保留的限制 |
|---|---|---|
| LIT-2514，LoRA v2 | 已知低秩适配方法依据、目标矩阵选择的反向压力 | 不证明当前 r8 最优或 Qwen/AG News 会改善；不形成延迟/泛化结论。 |
| LIT-2515，Character-level ConvNets v3 | AG News 数据来源与原任务/划分背景 | 原每类 30,000/1,900 不等于本次总计 2,000/1,000；原分类器结果不是本次生成式结果。 |
| LIT-2516，Qwen2.5 报告 v2 | 0.5B 与 base/instruction 模型身份和评价范围 | 本次比较对象为未适配 Instruct；不以旗舰分数替代测量；截断的去污染段不用于推断。 |

原原文/段落、六个 EvidenceUnit、29 条 dossier 条目及既有 Human 决定见 [原证据图景审阅](phase5c-evidence-landscape-review.md)。三篇 rights_class 仍 UNKNOWN，近邻覆盖 partial；不补授分发权，不制造新颖性、显著性、multi-seed 或普遍有效性证据。真正的质量 Human 确认要在新入口提供的精确版本审阅包就绪后单独提出，**本次确认提案不接受这三篇的质量**。

## 范围、验收与停止点

| 项目 | 最小验收 |
|---|---|
| 读取 | API 回读现有质量事实和精确来源 hash；重复读取零写入、零 provider。 |
| 人工与数值 | 无实际评分保留 null；非 Human/过时上下文拒绝；身份/理由可追溯，不冒充已发生的用户决定。 |
| 持久化恢复 | 在一次性 PostgreSQL 验证同一审阅复用、来源漂移拒绝、重启回读；不重建业务权威或绕过原 quality gate。 |
| 衔接 | 离线证明合法审阅后的同源 N7 request 能走原门；保留原合同/接受/两条风险/原 T1/T3 和低原创性评分，不强制通过 N8。 |
| 部署 | 从 adcdb4b5 隔离补齐，shared/HTTP/OpenAPI 配对、类型检查和聚焦 HTTP/native 用例通过后提交/重新固定候选。named-local 仍按 T-154 原项补证；无迁移、UI、开关、HF/LLM 调用。 |

已确认授权边界：最小 API 补齐 → 离线验证/代码审查 → 提交并重新固定候选 → 以同样关闭能力边界部署/验证 → **停在真实来源质量 Human 审阅前**。预算维持 HF 累计 $3 / LLM 累计 $1；不执行真实作业/模型调用。只有用户之后接受精确来源质量包，才通过规范 API 记录实际确认、读回并恢复原 N7 logical attempt，再发送 N8 max_steps=1 请求。

## 实施收口

实际 GET/POST 为 `/literature/{literatureId}/quality-review`，复用原质量 owner。规范化请求派生审阅 ID，最新精确请求重放，不保留竞争 key 表；过时/后续决定已替代的确认拒绝。来源/assessment 事务内核对，新复核漂移后由原 readiness 阻断；旧无版本质量保持兼容。code/shared/OpenAPI/流程文档配对，无迁移、开关或 provider 变动。原生 PostgreSQL 场景 1/1、内存 HTTP 1/1、相关既有单元 8/8、矩阵一致性 1/1、backend/shared types 和独立审查通过。真实三篇仍 needs_review/null，尚未发送 Human 确认；精确材料见 [三篇来源质量审阅包](phase5c-source-quality-human-review.md)。
