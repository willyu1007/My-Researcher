# Phase 5C 修正版来源切片 Human 审阅

状态：**新来源 Need 已确认；N1/N2/N3 admitted，N4 admitted_with_warnings；用户已明确选择该切片并保留风险，N5 201/admitted_with_warnings 且回读通过。** 运行候选仍 72dfaa7c，HF 累计 $3 / 应用侧 LLM 累计 $1。此页只保存本次精确切片材料，不代替任务状态和原生决定。

## 本次切片

沿用 `fixed_agnews_lora_r8_measurement`：固定 Qwen2.5-0.5B-Instruct / AG News 2,000 train、1,000 test / seed 42，两个科学单元比较未本地适配 Instruct 与 LoRA r8 的 exact-match accuracy，差值以 ±20,000 ppm 分类。**工作流稳定性是主要验收目标，准确率提升不作为工程通过条件。** 两格的科学协议资格与科学方向、工程恢复与数字追溯分别判定；负/不确定及失败如实保留，不为正向效果增加付费训练。

来源为已确认新 ValidatedNeed `validated_need_596cc84b-d3de-4e27-806d-157e216bcb6c`、修正版 map aaa0b54b 与六个逐字绑定单元。新 v1b bundle 保留两条残余风险，N1 来源追溯、已确认约束的机械转录 N2、确定性 readiness N3 已通过；N4 由当前 Codex 提交同一单选框架的新源草稿，经原生 runtime 接收。没有新检索/处理/embedding、CLI 模型 turn 或应用侧 HF/LLM 调用。

## 保留风险和科学上限

- execution_risk=high：真实 HF 私有代码挂载、writer 上传/精确读取、时限内训练、后台 drain 和重启不重复提交仍待 T-154 真实验收。
- baseline_risk=medium、scope_risk=medium：仅固定数据/单 seed，目标矩阵选择有启发式，数据/任务依赖、标签解析与污染不明仍可解释测量差异。
- 仅准备一个已预选工程框架；未比较更多研究机会，近邻覆盖 partial、近期和近重复研究未全面排除；三篇 rights UNKNOWN，不授予分发权。
- 不证明新颖性、LoRA 必然有效、显著性、泛化、多 seed 稳健性、full-finetuning 等价、延迟或性价比；不使用截断 Qwen 去污染段或旗舰/原分类器分数替代本次测量。
- 原生警告为 MISSING_OPTION_TYPE_CARRIED_FORWARD、HIGH_RISK_OPTION_PRESENT、HUMAN_REVIEW_REQUIRED；没有把它们清除来换取推进。当前 Codex 顺序准备，不是独立评审。

本次确认只选择这一新源切片，并接受上述风险作为继续有界工程验收的限制，**不表示风险已解决**。之后只准备新 N7 问题/评价材料；N7、promotion、PI 设计和结论仍分别审阅。旧切片、N7、N8 反馈与 attempt 原样保留；不自动复用旧接受，不启用开关、不提交真实 HF/LLM 调用。

## 精确身份

- workflow：`t154-agnews-literal-v2-8ce17621-81a1-41d5-a0b4-a6380354d2d3`。
- option set：`research_slice_option_set_cd0b2460-5f6f-49d4-b979-b59203e57b9a`；只有一个选项，已明确选择。
- option：`research_slice_option_18822455-ab1b-4f31-bb4c-3baf5213c337`，key=`fixed_agnews_lora_r8_measurement`。
- option-set authority hash：**`d61138a8a1bab8b8e05724b2af5d2c289a9e38347e5dde9376cfcbdabf2aecd4`**。
- option authority hash：**`c588b7dd38ec9a8d14e6453ee613469f008f173eefd0e9cf01a1ea6cbd9558d4`**。
- 已发送选择请求 hash：`da98d92adb54e8a6acbd467e023c4b92680895f20f98243efa794ea609f8e65b`；actor=`human:current-user`，仅指本次聊天决定的研究者。
- 明确保留的两条反向证据：`evidence_unit_ecea96da-c687-404a-b6aa-2d0f3083493b` 与 `evidence_unit_a9894989-85a8-41c1-b0f5-942553e40fd0`；不将其接受为已消除或证明正向效果。

私有 source-rebind-v1b-preparation.json 保存 bundle/N1/N2/N3/N4 请求、原生响应及 handoff/选项回读；source-rebind-slice-human-prepared.json 已为 human_accepted_and_recorded，冻结完整选项/集合及拟选择正文和稳定 nonce。记录成功后按实际新切片 ID 继续，响应丢失先读 owner，不重复创建。

实际用户决定：“选择该新源切片，保留风险和边界”。规范选择回执在 source-rebind-slice-human-confirmation.json；选择决定 `slice_selection_decision_1f323aff-8050-4730-9641-7bed83c843ff`，新切片 `research_slice_ad59791d-f147-44f7-a425-e2cfe560693f`，N5 handoff hash `aaabeb59eecd5568c5805a5999dc03a40a07283c974773df1cd42a4956f6e1bd`。未复制旧切片决定；后续 N7 已按新源准备，精确材料见 [N7 审阅](phase5c-repaired-source-question-review.md)。
