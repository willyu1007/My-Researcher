# Phase 5C 研究切片选择审阅

状态：**用户已选择此切片并保留风险与边界；N5 已准入**。ResearchSlice `research_slice_c0a9c9ab-8feb-472d-90cc-c1b6a441303d`，选择决定 `slice_selection_decision_47203db4-022c-4429-9676-dc482a12a735`。随后 N7 问题/评价已分别接受，见 [问题审阅](phase5c-question-contract-review.md)。这不是重复确认已接受的研究需要，而是选择下一步将具体化的研究范围。规范 API 的冻结选项及其 hash 是权威，本页为人类可读摘要。

## 已完成的准备

- ValidatedNeed `validated_need_09396617-0eff-47e4-928c-c38955e56d40` 已根据用户原回答接受；保留原先例、反向证据及全部限制。
- N1 intake `v1b_intake_snapshot_401ea965-4902-4260-9b90-0fa78e77bd92`、N2 profile `research_constraint_profile_61ecbccc-1876-4310-b369-048869531ca2` 与 N3 readiness `v1b_intake_readiness_39deadc2-db42-4ff4-a71e-6808f1f2865f` 已准入。N2 以 hybrid actor 转录此前已确认的固定设置、HF $3 / LLM $1 及主张边界，记录原用户答复和 Human authority；发表目标、工期与人力预算未指定，没有新设这些偏好。
- N4 通过规范 Codex-assisted 入口生成单个切片，来源是当前 Codex 作者与既有六条证据；不声称独立审阅或外部 provider 生成。没有制造额外备选或新增收费调用。

## 已选择的唯一已准备切片

**固定 AG News LoRA r8 测量与证据链**：在既定版本 Qwen2.5-0.5B-Instruct 上，比较规定 LoRA 适配与未适配 Instruct 的准确率差异，并让合格结果经原 EF→PI 链进入固定数字交付。

| 选择项 | 明确范围 |
|---|---|
| 固定实验 | 2,000 train / 1,000 test，seed 42，两个科学单元：未适配 Instruct 与 LoRA r8；无调参搜索。 |
| 科学取数 | exact_match_accuracy_ppm；LoRA 减基线；≥+20,000 ppm 为协议支持、≤−20,000 为反驳，其余不确定；不作统计显著性解释。 |
| 合格条件 | 两单元真实输出固定来源，经整批科学验证；服务端计算差值；每个交付数字可回溯接受设计、协议、Run/Attempts 和封存输出。 |
| 失败与负结果 | 负或不确定结果保留真实分类；没有合格成对结果或来源时，只报告失败，不给出方向性科学主张。 |
| 预算与技术检查 | 累计 HF $3 / LLM $1；两个科学单元各最多 3,600 秒；执行前仍核对实际报价、HF envelope、双 token、固定材料、备份恢复与部署。 |
| 下游接受 | 选择后准备问题候选与 N7；N7、promotion、PI 设计和结论各自审阅。本次选择不提前通过这些门。 |

## 三项机器提示与必须保留的风险

1. `MISSING_OPTION_TYPE_CARRIED_FORWARD`：只准备了此前预选的工程切片；未准备 multi-seed/full-finetuning/方法搜索方向。不声称全面比较研究机会或选出了全局最佳。
2. `HIGH_RISK_OPTION_PRESENT`：**执行风险 high**。真实 HF 私有代码挂载、writer 上传/精确读取、训练能否在时限完成、恢复/去重尚未通过真实验收；切片可选不等于作业已就绪。
3. `HUMAN_REVIEW_REQUIRED`：基线与范围风险 medium。目标矩阵选择启发式、数据/任务依赖、生成式标签解析和上游训练污染不明均可能影响差值；本轮无额外消融来分离全部解释。

结论只覆盖这一个固定设置；不支持算法创新、泛化、多 seed 稳健性、full-finetuning 等价、参数效率最优、延迟/吞吐或成本效益。保留来源引用与 UNKNOWN 权利状态。provider 恢复/追溯验收与科学结果方向分别判定。

## 精确选择目标

- Option set：`research_slice_option_set_341df4cf-d95b-4b1b-b2f1-a1945eb58839`。
- Option：`research_slice_option_fda9c6ab-f4d0-4d06-87b8-39e8a7a67e86`，key `fixed_agnews_lora_r8_measurement`，审阅时 recommended，requires_human_review=true；N5 后状态 selected，选择以该审阅前 hash 为准。
- Option-set authority hash：`dc0e5b81b964ffd38b9b6223b483d0b2d03720ef4d6a255a18c90c7e332a3130`。
- Option authority hash：`d962a9138364bfc1daa40c080a63a203f7ca4fdf56d2e99c54c83dfa58641038`。
- N4 handoff hash：`4d8c365872bc762772c3ee9ee80930df1e72c7688b9b55de143e92f74759c3e7`。
- Workflow：`t154-agnews-v1b-32e5fdaf-1535-4c54-ae87-08e3500e2bbd`。
- 选择前重读 `GET /topic-selection/v1b/research-slice-option-sets/research_slice_option_set_341df4cf-d95b-4b1b-b2f1-a1945eb58839/options` 与原 N4 handoff；若内容/hash 变化，重新展示，不能沿用旧决定。

用户明确回答“选择该切片，保留风险和边界”；重读原选项/set/handoff 并核对原生 hash 后，已通过 N5 Human 入口记录选择。原两条 challenge 风险随 handoff 传递；真实执行风险仍未通过。候选仍 `ffb4d4b4`，named-local 仍运行 `a3d17f16`、相关开关关闭；本轮无新增 HF/LLM 调用或部署。LLM 已报告 $0.00908427，$0.15 来源处理保守预留继续保留。
