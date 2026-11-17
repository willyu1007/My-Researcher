# 质量复核与实施清理 — 2026-11-17

范围：T-154/T-156 已交付的准备、真实执行恢复、科学接续、固定写作及当前实现残留；完整持久化检查同时暴露并修复 T-157 的原生回放缺陷。依据三项任务已接受的契约，不增加 UI、实验、费用或通用编排能力。旧真实验收和固定交付保持其原身份。

## 发现与修复

| 问题及证据 | 严重性 / 状态 | 修正 | 验证 |
|---|---|---|---|
| 关闭科学验证但继续 HF 收集时，缺失的 source sealer 被当作无科学契约；两条合格输出永久 collected，却没有科学 source，重新启用也无 collect command | Should fix / fixed | T-154 **26c8ab98**；sealer 是 worker 必需依赖，收集封存独立于后续 Result/validation intake；缺 owner 在任何 provider dispatch 前拒绝 | 缺 owner 回归 RED→GREEN；主线 worker/transport/diagnostic **36/36**；独立实际 sealer 复验科学 collected2/source2、诊断 collected2/source0；关闭验证仍在读 repository 前拒绝新增 Result/report |
| 原生 CLI N6 成功后，Prisma 把省略的 actor_id 读回为 null；JSON hash 比较误判 actor 身份，精确 replay 返回409 | Should fix / fixed | T-157 **5004356e**；actor_type 严格相等，actor_id 按契约将 absent/null 视为同一空值；显式不同 ID 继续拒绝 | 原持久化 HTTP 用例先稳定失败，临时标量探针确认其余 native anchor/hash/target 均匹配，仅 actor 表示不同；移除探针后原例通过，完整矩阵再次通过；独立6组 actor 情形复核 |

作者复核加同一独立 reviewer 续审，无待解决 Must/Should。研究门、确认来源、native hash/ref/owner、创建去重、预算和强度限制均保留。没有把恢复缺陷误报为训练问题，也没有回填或改写旧诊断/失败数据。

## 清理结果与保留依据

- **ac410399 / T-156**：`experiment-preparation-template.ts` 删除重复 CODE_COMMIT/CODE_REPO_ID/IMAGE_REF 绑定，将无外部消费者的 preparationAssetFiles 留作模块内部常量。清理前后两模板的 bindings、完整 semantic graph 及 hash 逐项一致；科学模板仍 `c76186a7…`，诊断仍 `31029673…`。未删除有效测试或增加替代工作流。
- 仓库范围检查依赖引用、脚本/config/plugin/type/peer 角色，没有可证明无用的依赖。未按“没有 import 字面量”误删 TypeScript、`@types/*`、cross-env 或 schema 测试所需 Fastify。
- 唯一非微小 exact duplicate 组是生成的 Codex App Server `NetworkPolicyAmendment.ts` root/v2 两份；各自生成协议入口仍导出，按生成/兼容契约保留。没有手改生成器输出或将版本名称本身视为废弃证据。
- v1 历史读取、旧无 preparation binding 的 immutable hash、诊断与科学两模板，以及 main 的 N7 新契约与已固定部署的来源边界均有明确兼容/发布锚点。保留原验收证据和回滚候选，不清空研究库。
- `DeterministicFakeAliyunPaiDlcTransport` 保留 Pack B 的 workflow_simulation 确定性模拟轨道，由原模拟命令 worker 使用，单测也依赖它；它不是可选真实 provider，HF Jobs 仍是唯一真实执行供应商。保留该模拟轨道，不恢复已删除的 PAI 真实路径。
- 默认 suite 的数据库/真实 provider 条件跳过有现行 native/显式 canary 入口；数据库由独立64项矩阵验证，真实 provider canary 本轮没有执行。没有 `.only`、无主 TODO 测试或可证实孤立的当前任务 fixture 被当作通过依据。
- 本轮阶段探针、debug journal、临时源码副本/单文件矩阵 runner 和 QA 目录在核对后移除；保留受限的精简 RED/GREEN、矩阵摘要及部署凭证，作为本次验收证据。

深审限定在上述任务实际实现文件和两单元模板。全局依赖/重复扫描不等于全仓生产死代码审计；未深扫桌面 `apps/desktop`、`ui`、生成协议、其他后端研究模块、`packages/shared` 其余模块、`prisma`、`env` 其余实现、`ci`、`.ai/scripts`、`.github`、`.codex`、`.claude`、其他 workload、普通文档及 task archives。忽略目录/秘密存储和其他任务改动保留；`.ai/.tmp/` 无不明归属文件被删除。

## 最终检查与部署适用性

- main **ac410399**（包含26c8ab98、5004356e）：`pnpm test` shared **3/3**，backend **608 total / 536 passed / 72 conditional skipped / 0 failed**；`pnpm typecheck` 完整 workspace/DB context、`pnpm lint` 严格治理检查通过。
- 官方 retained PostgreSQL runner：现有 `pgvector/pgvector:pg17` 镜像、随机 nonce/marker 数据库、迁移重放；D19 **34/34**、产品 HTTP **3/3**、Pack B **14/14**、Pack C **5/5**、Pack C PI **8/8**，共 **64/64**，无跳过。owned 容器/库清理通过。
- 隔离候选 **edb71bee26803dbda73a74104b683e5cd0ef34f3** 在356b27c2上仅带 source-sealing 修复与模板清理；未合入 T-157 扩张或 UI。候选 backend **506 total / 427 passed / 79 conditional skipped / 0 failed**、26项定向及类型检查通过。
- named-local 导出2368 blobs、两项声明的 export-ignore、离线锁定依赖、Prisma client/类型配对；初次启动和独立重启后62项状态/内容一致。关闭能力的写作投影及已关闭 Cycle 原解释 completed replay 均返回相同201/内容，telemetry 不增加。
- 原配置 `4c211f0f…`、86 migrations、双 token 引用、原科学设计/结果/交付不变；所有相关开关和后台关闭。119张 PI/EF 表的数量及原有首三行摘要仍与已恢复核验的最终备份一致，故未重复生成10GB数据备份。
- 本轮零真实 HF/LLM 请求、零迁移、零业务数据修正。已验收科学 Run 原有两条 source 完整，不需要回填。该修复防止新的关闭验证分支丢失来源，不声称已恢复任意历史缺失载荷。

受限证明在运行根目录 `state/phase5c/post-closeout-quality/`；任务主体 verification 持有验收状态，本文件只保存质量/清理依据。
