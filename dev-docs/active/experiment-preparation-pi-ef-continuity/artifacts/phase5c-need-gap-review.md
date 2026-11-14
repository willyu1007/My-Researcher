# Phase 5C 研究需要与缺口选择审阅

本页是规范 API 冻结候选池及支持包的人类可读摘要。状态：**用户已确认该研究需要并选择此候选**。完整原生 adjudication/confirmation 已回读；ValidatedNeed `validated_need_09396617-0eff-47e4-928c-c38955e56d40`，Human authority `human_decision_human_confirm_need_4d1967a3d2ef896d70e44ee78b92bae2e79d9c772179bb5da0f236357048e224`。此前证据图景已按用户原答复接受，不重复请求该决定。

## 已确认的研究需要

本项目在这条独立验收线上，尚缺一条真实、科学资格合格且可恢复追溯的证据链，用来测定**固定 Qwen2.5-0.5B-Instruct 在 AG News 上，经规定的 LoRA r8 适配后，相对未适配 Instruct 的准确率差值方向与幅度**，并将同一合格结果衔接至 PI 和固定数字交付。

这是 `evaluation_gap`，范围为项目自己的真实测量/验收证据缺口。LoRA 方法、数据集、模型和已实现的离线链路均是已有基础，不宣称发现新的算法问题或研究空白。当前没有支持正向结论的新实验结果。

| 实质轴 | 冻结内容 |
|---|---|
| 研究对象 | 固定版本 Qwen2.5-0.5B-Instruct 的 AG News 四类生成式标签分类。 |
| 机制与干预 | 原检查点冻结、规定低秩注意力更新；r8、2,000 条训练数据、seed 42，无调参搜索。不预设改善，也不宣称已解释改善机制。 |
| 比较 | 相同 Instruct 检查点未作此次本地适配的单元；两单元使用相同固定 1,000 test 样本与取数规则。base-zero-shot 是单元名。 |
| 观测与证伪 | exact_match_accuracy_ppm；差值为 LoRA 减基线，≥ +20,000 ppm 对应协议支持、≤ −20,000 对应协议反驳，其他为不确定。阈值是工程协议，不是统计显著性；负/不确定不得被改写成正向改善。 |
| 结果用途 | EF 原始输出封存/科学验证→PI 解释收口→固定数字交付；预算、去重、恢复与追溯另行验收，不由正向效果替代。 |

## 先例、反向压力与机会审查范围

- 最强已核对方法先例是原 LoRA 研究；Qwen 报告确认模型系列，AG News 原文确认基准来源。这些不等于本条验收线已经获得合格运行结果。
- 作者保留目标矩阵选择的启发式，数据规模与任务条件影响方法比较。未适配 Instruct 已具备的能力、规定训练/评测选择及生成式标签解析都可能影响差值；本轮不做额外消融来分离全部解释。
- 本次只检查了一个预选的工程框架，冻结池只有此候选；**没有评审多个研究机会，不声称它是唯一、全局最佳或创新方向**。不制造无依据的备选来填充数量。
- 近期/近重复研究覆盖仍未全面核实；单 seed、缩小样本，无 full-finetuning 对照，不支持泛化、跨 seed 稳健性、效率最优、延迟/成本效益或训练无污染结论。保留原来源权利及解析限制。
- 下一项有界检查是在研究需要通过后，继续准备 N7 的可检验问题与评价计划，再分别接受 N7/promotion/PI 设计；完整实际输入、协议与 HF $3 / LLM $1 总预算仍在原门核对。当前决定不提前接受这些后续内容。

## 已核验的精确目标

- NeedCandidate：`need_candidate_c95a9a8d-adb2-44b5-a87b-31e330a68899`，版本 `t154-agnews-fixed-measurement-gap-v1`，prior art `partial_solution_known`。
- Readiness：`need_readiness_0f3974e2-4b1c-4bc1-ac1d-28bc4f480055`，recommendation `ready_for_validation`，blockers 0；机器通过不等于 Human 接受。
- Support packet：`validation_packet_ab83da96-7405-4e4c-9ae1-c4f0d4e44243`，状态 ready，含原证据图景、六条来源单元及反向压力引用。
- Gap checkpoint：`research_checkpoint_7c88e8ed-5994-4416-89b3-d66dd2e76728`，已记录接受；policy `eligible_for_human_review`，policy issue 0，无 Arena 建议可被误作研究者决定。
- confirmed_candidate_pool_hash：`b81238dd35e1954f2c050f2a80b8c2eea7721dd981f0f558c0be36255b5f53df`。
- packet_hash：`a36da2e2705a929be77c340c300e50bb800612bc47c72e1072e340a9fcdf0ad4`。
- 原景观接受：`research_checkpoint_decision_747ddd00-ab30-4e23-a46d-86cba8d4142b` / `human_decision_6685f049-668b-48d5-8a89-2b13088c50f2`，对应原 snapshot `a59a4a8a61bc2f62c0f122cf26956ec26a8f186526bff361ac2e09bbe70fa029`。
- 规范读取：`GET /topic-selection/checkpoints/research_checkpoint_7c88e8ed-5994-4416-89b3-d66dd2e76728/packet`。决定前须再读 currentness/hash；任何变化须重新展示。

用户已明确回答“确认该研究需要，选择此候选”，按此记录原生接受。该决定确认有边界的项目需要并允许进入下一步准备；N7、promotion、PI 设计与结论继续分别审阅。原生风险覆盖门拒绝过遗漏两条已审阅 challenge 引用的请求；核实未产生接受效果后，仅补齐原用户已确认保留的两条风险引用完成同一确认，没有删除风险、重新裁决或扩大决定。本轮没有新增 HF/LLM 调用、部署或开关变更；总预算仍 HF $3 / LLM $1，LLM 已报告 $0.00908427，保守来源处理预留 $0.15 仍保留。
