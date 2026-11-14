# Phase 5C 三篇来源质量 Human 审阅包

状态：**用户已明确接受三篇来源质量及列明限制，三篇规范质量确认已发送并读回通过**。这是来源质量的单独边界。实施方案的批准、先前 evidence_landscape/Need/N5/N7 接受，以及本轮 API 部署均不代替本次决定。

- 运行候选：`72dfaa7c0b4f6e4345691ddef05ac6228eba1223`。packet hash：`6ae91455e3ed7fa7442605fde04fec629cd338b39da1b265a0690bdfcd63735d`。
- TitleCard：`title_card_a2d5cbd3-7b73-4fa1-8853-14941bc49cf1`；原 EvidenceMap：`evidence_map_2635d9bf-c799-4e3f-b2e0-be61c6239e90`。
- 对三篇分别重复读取新规范 API，重启后回读一致。审阅前均为 `needs_review / quality_score=null / source=content_processing`，`review_current=null`。接受后已逐项变为 manual_review/high_confidence、score=null、review_current=true，原 assessment ID 与 source_hash 保持。七个处理阶段仍均 SUCCEEDED；处理本身不授予质量背书。
- 本轮原文 document ID/checksum 与六个原 EvidenceUnit 的冻结来源逐一匹配；标题和 key-content digest 与上一轮回读一致。原 29 条 dossier 和六单元的已审阅内容未被替换。

## 本次精确决定

是否将下列三篇作为已经人工审阅的可信原始来源，支持表中既有引用用途，并通过原质量 owner 记录 `manual_review/high_confidence`？**不作数值评分，三篇均保持 quality_score=null。**

| 来源 | 接受的引用用途 | 保留限制 |
|---|---|---|
| LIT-2514：[LoRA v2](https://arxiv.org/abs/2106.09685v2) | 低秩适配的方法依据与目标矩阵选择的反向压力 | 已知方法；不证明当前 r8 最优、Qwen/AG News 提升、延迟或泛化。 |
| LIT-2515：[Character-level ConvNets v3](https://arxiv.org/abs/1509.01626v3) | AG News 数据来源和原任务/划分背景 | 原每类 30,000/1,900 不等于本次总计 2,000/1,000；原分类器成绩不是本次生成式模型结果。 |
| LIT-2516：[Qwen2.5 报告 v2](https://arxiv.org/abs/2412.15115v2) | 0.5B 及 base/instruction 模型身份、原评价范围 | 比较基线为未作本地适配的 Instruct；不用旗舰分数替代测量；截断的去污染段不用于结论。 |

原引用和反向证据的完整边界见 [已接受证据图景](phase5c-evidence-landscape-review.md)。三篇 rights_class 均为 UNKNOWN，近邻覆盖仍 partial；本次不授予原文/数据分发权，也不证明新颖性、显著性、泛化、多 seed 稳健性或 LoRA 必然有效。Qwen/AG News 固定比较的科学方向仍未知。

## 会产生的效果与边界

- 新确认写入的是**文献级全局质量记录**，不只影响本 TitleCard。high_confidence 表示这次明确的人工来源质量判断，不是经过标定的质量分数或实验可靠性证明；原用途和限制随复核理由保留。
- 三篇逐项处理，沿用各自已有 assessment ID；每个确认绑定当前来源及原质量状态 hash。若确认前任一 hash 变化，该篇停止并重新展示；已完成篇可恢复，不能盲目重复写入或把部分成功说成全部通过。
- 新入口不创建/激活采集 Topic、不重新处理/embedding、不自动提交作业或模型调用、不改变权利标记；其他内容、scope、索引与科学门仍须满足。
- 用户接受后，只记录本包三篇的精确 Human 确认、读回质量结果，并在所有实际来源合格后恢复原 N7 logical attempt `t154-agnews-n7-readmission-47c90528-0292-4efd-b67e-8857e9f804c4` 和原 N8 bounded 四角色/max_steps=1 链。保留 N7 原接受、两条 challenge refs、原 T1/T3、61.1111/confidence 0.65/原创性 5；不提高分数强行通过。
- promotion、PI 设计、实验准备/真实运行及结果解释/结论仍分别经过原门。HF 累计 $3 / 应用侧 LLM 累计 $1 不变，本包不授权真实 HF/LLM 调用或开关启用。
- `human:current-user` 只代表本次在聊天中作明确决定的研究者，不声称 HF 或其他应用登录身份映射。四角色研究内容仍由当前 Codex 顺序撰写，不是独立评审。

## 冻结身份

| 文献 | expected_review_hash | source_hash |
|---|---|---|
| LIT-2514 | `4ac5801b2dbb99d7f00e461982b7e6dd73cac3bdabb47be41544fb8e10c5c5a4` | `df143ad606711f5112ff3a81f6c8fb95df1b8e9e4d4be09823479930fc8ff176` |
| LIT-2515 | `8250f9a4d227f03ce59c29b9f7929d5da38c773fb6cb8afe8d2142d74d484b8a` | `e3bf90e1f9a16e1043d56e25b235c20db01a5a11fd7714b17bf0de5f7b2ef7c8` |
| LIT-2516 | `40087f9914f362b0a72544112a9405c09089eea734f80f408e482706e3ba72ac` | `a0aad917c02c42b1f8829d4cad4c98c3a66ea001f21b1d7595ab2d2426848239` |

只读回读：`GET /literature/{literatureId}/quality-review`。确认命令：同路径 `POST`，body 包含精确 expected_review_hash、Human actor/理由和 quality_score=null。服务端从规范化冻结请求生成审阅 ID，无需调用方制造 key。实际确认正文和完整上下文位于私有运行目录的 `state/phase5c/source-quality-human-prepared.json`，状态已为 `human_accepted_and_recorded`；原生回执位于同目录 `source-quality-human-confirmations.json`，本页不代替它。

## 实际接受与后续阻塞

用户明确回答“接受三篇来源质量及列明限制”。以下原生审阅身份均 HTTP 200 并回读通过，未生成伪造的研究 checkpoint 决定：

- LIT-2514：`quality_review_d19d6c6669ec3217a108b1f992b8e527f7a38639b134987ab12c7bbc8f98e8e9`，score=null。
- LIT-2515：`quality_review_74c8dbd92077dafe952cafd63d13b5076240c80fd14c675a7c3ea92a1180cbd4`，score=null。
- LIT-2516：`quality_review_2165e2fa7e5ad0a52565b0502a9721c8caf65b82c18c21e42228e1936b5f7459`，score=null。

随后原 N7 logical attempt 的不改体重试到达 quote-integrity 门，因旧 source_statement 概述与原文不逐字匹配而 422。三篇质量确认仍有效，不等于六个旧 EvidenceUnit 已合格；N8 有界复评尚未发送。详见 [引用字段核对与修正准备](phase5c-source-quote-integrity-review.md)。
