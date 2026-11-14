# Phase 5C 证据图景审阅

这份材料是规范 API 审阅包的人类可读摘要，用于本次明确的 Human 决定。产品回读仍是权威；本文不代替接受记录。状态：**用户已明确接受当前证据图景及列明限制**，原生 decision `research_checkpoint_decision_747ddd00-ab30-4e23-a46d-86cba8d4142b` / Human authority `human_decision_6685f049-668b-48d5-8a89-2b13088c50f2` 已回读通过；接受范围仅为本页原快照。

## 本次需要接受什么

接受以下三篇原始来源、近邻方法与限制，作为**固定设置工程验收**的研究准备输入。仅推进 evidence_landscape；研究缺口、N7 问题、promotion、PI 设计与结论仍在各自的接受边界审阅。

| 已核对来源 | 证据作用 | 不支持的推断 |
|---|---|---|
| [LoRA v2](https://arxiv.org/abs/2106.09685v2)，LIT-2514 | 冻结原权重、低秩更新的实际方法依据；原始 LoRA 实验是选定的近邻方法研究。其作者保留目标矩阵选择的启发式与机制不明问题。 | 不保证当前 r8 配置最优，不保证在 Qwen/AG News 上提高准确率；不能借权重合并构造声称本次实测无额外延迟。 |
| [Character-level ConvNets v3](https://arxiv.org/abs/1509.01626v3)，LIT-2515 | AG News 四类、标题/描述与原始划分的来源；数据规模和具体任务影响模型比较，保留无统一最优模型的反向压力。 | 原文每类 30,000/1,900 的划分不等于本次总计 2,000/1,000；原分类器误差不能变成本次生成式模型准确率。 |
| [Qwen2.5 报告 v2](https://arxiv.org/abs/2412.15115v2)，LIT-2516 | 0.5B 及 base/instruction 系列身份、原评价范围；帮助明确未作本地适配的比较对象。 | 本次 base-zero-shot 是原 Instruct 检查点，不是另一个 base 模型；旗舰及其他基准成绩不能替代本次测量。 |

29 条 focused dossier 条目均带可解析原文段落引用；其中 6 条 source-claim 单元进入本次图景：1 support、2 challenge、2 baseline、1 context。来源判断与 Codex 的实验适用性解释分字段保存，未冒充 Human 意见。

## 必须保留的限制

- 仅核对选定的三篇原始来源；近期直接重叠与近重复工作未被全面检索或排除。近邻覆盖明确记为 partial。不据此提出新颖性、尚未解决的领域难题或无竞争方法的判断。
- 拟检验的是项目在固定设置下缺少合格运行与逐项追溯结果的验收缺口；LoRA 本身是既有方法。当前尚无新实验结果，正、负与不确定结果均可能。
- 模型/数据/代码版本与 seed 固定。拟比较未适配 Instruct 与 LoRA r8，总计 2,000 train / 1,000 test，seed 42；差值为 LoRA 减基线，阈值为 ±20,000 ppm。这些是已选工程协议，不能写成论文推出的参数或统计显著性。
- 单 seed、缩小样本、无 full-finetuning 对照；不支持泛化、跨 seed 稳健性、参数效率最优、延迟或成本效益结论。AG News 是否进入模型上游训练未获证明。
- Qwen 去污染段落的解析存在截断，未使用或重构缺失公式。三篇 rights_class 保持 UNKNOWN；保留引用、仅限既定研究使用，不据此授予原文或数据分发权。
- 七阶段处理及索引成功不等于文献质量得到 Human 背书，也不等于 canonical retrieval-ready 已通过。本次依据真实用户决定记录景观接受，没有根据处理成功伪造文献质量评分；后续消费者仍须经过原就绪门。

## 产品回读与精确接受目标

- API baseline：named-local `a3d17f16`。来源 API/处理实现与后续候选 `ffb4d4b4` 相同；`ffb4d4b4` 仍是唯一拟用于真实 HF/ResultAnalysis 的候选，尚未部署。
- TitleCard：`title_card_a2d5cbd3-7b73-4fa1-8853-14941bc49cf1`。
- EvidenceMap：`evidence_map_2635d9bf-c799-4e3f-b2e0-be61c6239e90`，版本 `t154-agnews-primary-landscape-v1`。
- Checkpoint：`research_checkpoint_5499d0c0-6ea5-4ea2-96e5-659c27550fa3`；policy `eligible_for_human_review`，policy issues 0，open objections 0；已记录 `advance`。
- target_snapshot_hash：`a59a4a8a61bc2f62c0f122cf26956ec26a8f186526bff361ac2e09bbe70fa029`。
- packet_hash：`bc2e45cff341d6f5dcc4c6add76228eeca2341e1dad04332454330f0557f7b27`。
- 规范读取：`GET /topic-selection/checkpoints/research_checkpoint_5499d0c0-6ea5-4ea2-96e5-659c27550fa3/packet`。若 hash/currentness 变化，须重新展示本材料，不沿用旧决定。

用户明确回答“接受当前证据图景及列明限制”后，已对同一精确 snapshot 发送一次 decisions 请求并回读 `advance`。该决定未代替后续研究需要、N7、promotion、PI 设计或结论接受。当前 HF 费用为 0，LLM 累计遥测估算 $0.00908427（4 次 embedding、69,879 input tokens、0 次重试；非账单）；ResultAnalysis 为 0。总上限保持 HF $3 / LLM $1。本轮来源处理的 $0.15 保守预留继续保留到费用核对，后续 LLM 发送前可用上界暂按 $0.84999623 核算，不直接按遥测释放全部额度。
