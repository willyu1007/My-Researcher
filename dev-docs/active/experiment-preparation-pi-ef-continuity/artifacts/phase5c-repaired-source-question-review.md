# Phase 5C 修正版来源 N7 问题与评价 Human 审阅

状态：**修正版 map → 新 Need → 新选定切片 → N6/N7 已原生物化；用户已明确接受新 N7 及列明限制，规范决定 201 并回读通过。** 本页只保存本次精确问题/评价与来源审阅；任务状态和验收由主体文件持有。候选仍 72dfaa7c，HF 累计 $3 / 应用侧 LLM 累计 $1。

## 问题、测试载荷与工程目的

固定 Qwen2.5-0.5B-Instruct / AG News 2,000 train、1,000 test / seed 42，测量规定 LoRA r8 相对未作本地适配 Instruct 的 exact-match accuracy 差值，并按 ±20,000 ppm 分类。两格必须来源真实、完整且整批科学验证合格，才可作数值/方向结论。

**主要目标是稳定的 EF 相关工作流，训练改善不作工程通过条件。** 工作流授权/凭据、提交不重复、重启恢复、精确输出、科学验证与 PI/固定数字追溯分别验收。科学方向可以是负或不确定；失败、取消或不合格结果保留真实状态，不能伪造合格双格或为正向效果额外付费。

## 评价与证伪边界

- 两格使用同一固定测试样本、提示和评分规则；base-zero-shot 是未作本地适配的 Instruct 单元名，不是另一 base 模型。
- before_value_assessment：先核对精确问题/主张与新 Need、切片及反向证据是否一致。若预设改善、声称新颖性/广泛有效/显著性或扩大范围，先缩小；不能匹配则停。
- before_promotion：数据/模型/代码来源不可得、权利/范围不符或固定程序无法满足预算/时限，则保留阻塞/失败，不静默换源、扩预算或自动重新付费。
- on_new_evidence：标签/样本/提示/评分/封存数字不能支持完整科学资格时，不作方向结论；过强主张须降低。合格差值 ≤−20,000 ppm 反驳正向改善，绝对值较小为不确定；不是显著性测试。
- high 执行风险、medium 基线/范围风险、目标矩阵启发式、数据/任务依赖、生成式标签解析和污染不明仍在；三篇 rights UNKNOWN、近期与近重复覆盖 partial，不授予分发权。
- 不作新颖性、泛化、多 seed 稳健性、显著性、full-finetuning 等价、延迟或性价比结论；不用截断 Qwen 去污染段、旗舰/旧分类器成绩替代测量。

N6 四份角色输出由当前 Codex 顺序准备，不是独立审阅。新 N6 首次草稿因一个切片 ref 残留旧 version 而被 N6_UNKNOWN_SOURCE_REF 阻断；更正为实际已接受 N5 的 ID/version 后，新逻辑尝试 admitted_with_warnings，失败回执保留，没有改门或科学内容。N7 初始确定性物化 admitted_with_warnings，policy=eligible_for_human_review、issues=[]、open_objections=[]。这不证明真实执行前置已满足。

## 来源与精确身份

- map：aaa0b54b（六条原生 exact_match）；新 Need：596cc84b（已 Human 确认）；新切片：ad59791d（N5 选择 1f323aff 已确认）。
- workflow：`t154-agnews-literal-v2-8ce17621-81a1-41d5-a0b4-a6380354d2d3`。
- N6 candidate set：`topic_question_candidate_set_50491c31-5da2-4e4f-9652-902da22e2cc6`。
- N7 contract：`topic_question_contract_0f3ad15b-43f7-4d86-bea3-27141afcd035`。
- checkpoint：`research_checkpoint_807dce4d-2e45-48bc-9771-4dc3adac90cb`，decided，decision=advance。
- snapshot：**`faf1757cd6633d0b34dfcbde6c9201272cabef56923fff201e3a58e6373b5dce`**。
- packet：**`35832eab87763963e43c9ed28d2f4bec52de50ce4caee1724f9bacb11825af0a`**。
- 已发送 Human 请求 hash：`da9cafc3acbb0fc9621c9cd6b7a86ced788f7c1107520e72ce451fc6ed130c93`，实际 decision=advance，并逐项确认 mechanism/proxy/confounds/falsification/claim ceiling/objections。

本次只接受新来源的问题与评价边界，随后进入真实价值/可行性准备。旧 Need/切片/N7/N8 决定及原反馈留作历史，不迁移其接受或分数；promotion、PI 设计和结论仍分别审阅。本次接受不启用开关或调用 HF/LLM，累计上限不变。

私有 source-rebind-question-preparation.json 保存两次 N6（拒绝/修正）与 N7 原生响应、handoff 和 packet；source-rebind-n7-human-prepared.json 保存本包、已发送正文和确认回执索引。记录前重读 hash，漂移则停止；完成响应丢失先按原 decision key/owner 恢复，不另建问题。

实际用户决定：“接受新源 N7 及列明限制”。规范回执为 source-rebind-n7-human-confirmation.json：决定 `research_checkpoint_decision_16d6e823-d250-46d4-9aeb-627413995cc9`，Human `human_decision_7ce3db2b-b051-4a3e-9db7-9590d682d0d2`。接受记录时后端回读 checkpoint=decided，新 workflow 下一步为 assess-topic-value；该接受单元没有发送 N8 或任何 HF/LLM 请求。后续价值复评结果由 phase5c-value-review-recovery.md 保存。
