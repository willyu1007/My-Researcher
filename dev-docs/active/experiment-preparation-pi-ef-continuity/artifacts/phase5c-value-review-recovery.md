# Phase 5C 新源价值复评与精确分数恢复

用途：保存本次新源 N8/N9 的精确身份、诊断与最小候选切换边界；任务状态与验收仍由主体文件持有。**运行已在精确授权下切换为 8b47c17c；配对/重启/历史读取与原 N8 的 N9 恢复通过，value-review-recovery 已关闭。**

## 本次价值判断

主目标是稳定的 EF→PI 工作流：授权与双 token、提交去重、重启恢复、精确输出读取、科学资格及固定数字追溯。准确率提升不是工程通过条件。科学问题、两格设置、±20,000 ppm 分类和全部禁止过度声明沿用已接受 N7。

九维分数为 significance 50、originality 5、answerability 90、feasibility 60、claim_ceiling_fit 95、reviewer_risk 55、effort_to_value_fit 85、strategic_fit 95、negative_memory_check 60。均值 66.111111… 减残余决策风险 5，提交总分 61.1111，confidence 0.65。这是主观有界评价，不是统计概率或独立同行评审。没有为推进抬分。

新 N8 初评原生要求 T1/T3 复评。N7 桥在真实合格来源上消费该新反馈，保留同一已接受合同、checkpoint 和 Human 决定。一次四角色有界复评后 N8 admitted_with_warnings，推荐仅进入 package 准备。四角色均由当前 Codex 顺序撰写；措辞/范围异议得到回应，不表示真实执行风险已经解决。

保留 high 执行风险、medium 基线/范围风险、partial 近邻覆盖、rights UNKNOWN、目标矩阵/数据依赖、标签解析与污染不明；不作新颖性、泛化、多 seed、显著性或 full-finetuning 等价结论。promotion、PI 设计、科学解释与结论仍独立接受。

## 精确恢复身份

| 对象 | 身份 |
|---|---|
| workflow | `t154-agnews-literal-v2-8ce17621-81a1-41d5-a0b4-a6380354d2d3` |
| 已接受 N7 | `topic_question_contract_0f3ad15b-43f7-4d86-bea3-27141afcd035`；checkpoint `807dce4d`；decision `16d6e823` |
| 新 N8 初评反馈 | `artifact_ref_77c5f2d5-e958-4feb-98f1-4d01f758c246` |
| N7 readmission | `t154-agnews-literal-v2-n7-readmission-ce7c4b96-7725-4329-ac3f-60a6056d6aa4`；handoff `artifact_ref_854e97ce-f3ff-4410-837d-6285f5efd459` |
| 有界 N8 attempt | `node_attempt_t154-agnews-literal-v2-8ce17621-81a1-41d5-a0b4-a6380354d2d3_assess_topic_value_v1_2` |
| 实际 assessment | `topic_value_assessment_c8db81e7-f2fc-40c4-bcb6-1503a9825cc7` |
| N8 authority hash | `3778e143b5d10a5c1302833e3b5828ec50a6fa738d4cbc13a1884b08e96467f6` |
| N8→N9 handoff | `artifact_ref_3795579c-56ee-4d7e-b7f1-9d36e7f86119`；checksum `60cebc8e296b8fb37c9a6f88a81b3db3ccf8ec7dfb7a84e12cf5d372c6659143` |
| 被拒绝 N9 attempt | `node_attempt_t154-agnews-literal-v2-8ce17621-81a1-41d5-a0b4-a6380354d2d3_decide_value_disposition_v1_1`；trace `trace_snapshot_7e322e23-de13-4917-ad75-063994afebd1` |

旧 N8 反馈只留历史，没有嫁接到新源。有界 N8 与首次 N9 均单次发送并读回；该被拒绝 N9 没有产生 disposition/package。后续在修复后的候选上仅显式恢复 N9，不重跑 N8。

## 根因、最小修复与验证

N8 对精确 61.1111 生成哈希；既有 `ResearchRecord.payload` 原样保存该数值。Prisma reader 却用 `TitleCardValueAssessment.totalScore` 的 Decimal(5,2) 列覆盖它，重读为 61.11，N9 因而返回 `N9_VALUE_ASSESSMENT_HASH_MISMATCH`。只读诊断中仅还原这个值，重算就与原 handoff 完全一致。

隔离候选 **`8b47c17c6273042a32456cbae6a6bb2084c94494`** 是 72dfaa7c 上的两文件修复；main 对应 **`073fedb31dc4a2ad83e6321ac0b4481d546260ce`**。既有 mapper 优先使用 payload 的精确 total_score，缺失/null 时仍回退旧列。没有改评分、哈希规则、schema、迁移、配置或历史数据，也没有新入口。候选排除 main 后续 T-157 改造。

扩展现有事务测试，没有增加测试数量。原生 PostgreSQL 控制 red 复现 61.11 != 61.1111；修复后事务套件 6/6、零跳过，覆盖回滚重试、find/list、原 authority hash 及 legacy fallback。86 项迁移重放的隔离数据库已核对 marker 并移除。后端 no-emit typecheck 通过；现有 harness 15 通过、2 条件跳过、0 失败；独立只读代码审查无未解决 Must fix/Should fix。未跑 build，未增加临时脚本或 instrumentation。**实际 N9 HTTP 恢复随后已通过：原 N8 authority hash 原样匹配，分数未改变。**

## 已完成的切换与恢复

- 用户明确“允许切换并继续 N9 准备”。8b47c17c 固定导出/依赖/client 配对、启动及优雅重启通过。30 个历史 GET 保持原状态/正文；39 个 scoped GET 在 successor 重启前后一致。两处预期读差异仅为精确 total_score 与其 research-status 投影 hash；N8 authority hash 单独核对，与原 handoff 相等。runtime.env hash、双 secret 引用、86 项迁移、能力与后台关闭边界均未变。旧 72dfaa7c 导出保留为应用回滚点。
- `retry_node_id=topic-selection.v1b.decide-value-disposition.v1`、max_steps=1 在同一 workflow 生成第 2 个 N9 attempt，admitted_with_warnings。原 N8 c8db81e7 / 原分数 / accepted N7/Human 和第 1 个 N9 拒绝均保留，N8 attempt count 仍为 2。
- 新 disposition `value_disposition_decision_d605bc29-1660-4a51-890e-b4c88cf734ee`，N9 handoff `artifact_ref_d54647bc-6c96-46bb-992e-7b5965e588d6`。N10 package `topic_package_54e9465a-ea12-4bcd-9f3e-e155b184e0a6`，N11 bundle `v1b_to_v1c_input_bundle_a4d83667-7e90-4dc0-a24f-f18053fca68b`，均 admitted_with_warnings，v1b complete。
- 完成后继续一次返回 0 steps / run_complete / 同一 owner state；没有重复 package、N8 或 provider 效果。这项本地证据不替代真实 HF 去重/重启验收。
- 后续原生 promotion 支持与 N3 已准备，当前精确 conditional promotion 仍等待 Human，见 phase5c-promotion-human-review.md。本轮没有 bridge、PI 设计接受、能力/后台启用或真实 HF/LLM 调用。

累计 HF $3 / 应用侧 LLM $1 不变；本单元零新增 provider 请求/费用。既往 reported $0.00908427、held $0.15 reserve 保留。真实 EF 仍需 T-154 当前源备份/恢复、具体 HF envelope、材料/报价与受控全局 drain，以及接受后的 PI 准备。

私有证据在 named-local `state/phase5c`：`source-rebind-value-preparation.json`、`source-rebind-n7-readmission.json`、`source-rebind-n8-bounded-review.json`、`source-rebind-package-materialization.json`、`source-rebind-n9-hash-diagnosis.json`、`n9-score-roundtrip-offline-verification.json`；实际部署与恢复见 `value-score-candidate-deployment.json`、`source-rebind-n9-recovery.json`、`source-rebind-value-complete-replay.json`。仓库不保存原始来源段落或凭据。
