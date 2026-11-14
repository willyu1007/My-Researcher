# Phase 5C 研究问题与评价计划审阅

状态：**用户已接受本 N7 研究问题、评价计划及列明限制**。原生决定 `research_checkpoint_decision_56bd3df5-ae44-4602-81d2-10ea5b1b0e4a`，Human authority `human_decision_742dc3d0-2f95-4c35-b12b-0be8776fdb41`；研究需要和 N5 切片亦已分别接受。本页为规范 API 冻结对象的审阅摘要，不代替原生决定。策略结果 `eligible_for_human_review`，无 policy issue、required action 或 open objection；这不证明真实执行前置已通过。

## 已接受的具体问题

在固定版本 **Qwen2.5-0.5B-Instruct、AG News 2,000 train / 1,000 test、seed 42** 下，规定的 **LoRA r8** 相对同一检查点未作此次适配的 Instruct，产生多大的、有何方向的 exact-match accuracy 差值？合格成对结果对应哪一种 ±20,000 ppm 协议分类？

这是一个固定设置的描述性测量问题，不预设正向效果。工程子问题是每个数字能否保留设计、协议、Run/Attempt、封存输出与 EF→PI→固定交付的追溯；工程通过与科学方向分别判定。

| 评价项 | 冻结边界 |
|---|---|
| 模型与数据 | `Qwen/Qwen2.5-0.5B-Instruct@7ae557604adf67be50417f59c2c2f167def9a775`；`fancyzhx/ag_news@eb185aade064a813bc0b7f42de02595523103ca4`。 |
| 比较 | 两个科学单元：未适配 Instruct（单元名 base-zero-shot）与规定 LoRA r8；相同固定 test、prompt、取数规则；无调参搜索、full-finetuning 或额外消融。 |
| 指标 | 原规则计算每格 `exact_match_accuracy_ppm`；服务器计算 LoRA 减基线。≥+20,000 ppm 为协议支持，≤−20,000 为协议反驳，其余不确定；不是统计显著性检验。 |
| 资格 | 两格真实来源均封存，整批科学验证合格后才报告差值；不能用运行成功代替协议合格。 |
| 失败出口 | 固定材料/权利不允许、指标或来源不合格、无法在已批准费用/时限内执行时，保留失败并停回原审阅边界；不静默替换模型/数据，不自动重付费。负或不确定的合格结果仍是有效结果。 |
| 费用 | 整条验收线累计 HF $3 / LLM $1；不是新的额度。真实解释只在 EF 合格结果后冻结实际输入并通过剩余额度核对，保留一次发送及歧义不重发。 |

## 证伪、风险和主张上限

- **价值评估前的硬条件**：逐项核对问题与 proposed claim 是否符合已接受 Need、切片和原始反向证据。若预设 LoRA 改善，或声称新颖性、普遍有效、显著性或更大范围，必须先缩小问题/主张；仍不匹配则停下。这项条件绑定实际 slice/challenge refs 和 `main_question`、`expected_claim`、`max_claim_strength`、`prohibited_claims`、评价设置字段。
- 后续仍检查固定材料可得性、完整成对结果的评分与来源资格、预算/时限可行性，以及负差值对改善主张的反驳；不是一次 Human 接受就将这些条件记为已满足。
- 执行风险 high：HF 私有代码挂载、writer 上传/精确读取、训练时限和恢复去重仍待真实验收。基线/范围风险 medium：目标矩阵启发式、数据/任务依赖、标签解析、Instruct 既有能力和污染不明仍可能影响差值。本轮不分离全部机制。
- 仅检查一个预选工程框架，近期/近重复研究覆盖 partial。不能据此声称算法创新、领域空白、全局最优、泛化、多 seed 稳健性、full-finetuning 等价、效率或成本效益。原来源权利仍 UNKNOWN。
- 问题草稿通过原生 Codex-assisted N6 角色链整理；四份角色输出均由当前 Codex 顺序撰写，不声称独立研究者审阅、模型多样性或外部付费生成。

## 精确接受目标与恢复

- Checkpoint：`research_checkpoint_114f34d8-5cb5-4d15-9a09-12d351158629`，kind `question_contract`，已决定 advance。
- Target snapshot：`5740027fb5eaf821f7fcf37f078351fc296362bcd0e819fedde8b9ffd4faef15`。
- Review packet：`4f5570c381bc376fcbc49bcfa4d3104cf630f32412d76d9f0c6b33963b7bf3eb`。
- Contract：`topic_question_contract_dd01022d-7584-417f-b624-15061c807b7f`，版本 `v_dd01022d-7584-417f-b624-15061c807b7f`；N7 authority hash `b03fa9b86fa975bac7bb7ba697b7c10693c4bc7dcaa6a933b01c2887fd3b6a49`。该 hash 与审阅 snapshot 的用途不同，不能互换。
- Question：`topic_question_1718c711-4bb1-4d0c-8214-6c2a3bb4f7f1`；answerability plan：`topic_question_answerability_plan_f0375f09-ddfd-4692-8d04-c57f87d88cd5`。
- 当前候选池：`topic_question_candidate_set_06a326e4-3bdc-4283-8613-ada592b0bc4e`；候选：`topic_question_candidate_17ebf837-f4a0-4b89-8363-fb79f97f3209`，key `fixed_agnews_lora_r8_delta`。
- 原先缺少 pre-value 检查条件的 pending 检查点 `research_checkpoint_83682b68-e24c-40f4-a175-d6a78a2c3b9e` 已由原生机制 supersede；没有接受旧包，也没有降低策略门。
- 接受前重读 `GET /topic-selection/checkpoints/research_checkpoint_114f34d8-5cb5-4d15-9a09-12d351158629/packet` 和 currentness；若内容/hash 变化，重新展示。

用户明确回答“接受 N7 问题、评价计划及列明限制”，已按原 snapshot/packet 记录。该确认只接受具体研究问题、评价计划、证伪条件与列明限制，并允许进入价值/可行性准备。promotion、PI 设计和结果结论仍分别审阅。候选仍为 `ffb4d4b4`；named-local 仍运行 `a3d17f16`、相关开关关闭。本轮没有真实 HF Job、外部 LLM 请求或部署；已报告 LLM $0.00908427，$0.15 来源处理保守预留继续保留。
