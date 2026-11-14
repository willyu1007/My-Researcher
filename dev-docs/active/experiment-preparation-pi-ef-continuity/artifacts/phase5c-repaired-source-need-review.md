# Phase 5C 修正版来源的 Need／切片／N7 绑定核对及 Need 审阅

状态：**绑定核对已完成；新源 Need 已获用户明确选择，adjudication 和完整 Human confirmation 已记录并读回通过。** 本页只持有本次绑定事实与 Need 审阅材料；任务状态、路线、验收仍由任务主体文件持有。当前候选仍 72dfaa7c，HF 累计 $3 / 应用侧 LLM 累计 $1。

## 验收目的

用户于 2026-11-15 明确继续推进，先完成来源绑定，前置满足后按计划进入 EF 真实验收。成功标准是稳定的 EF 相关工作流：正确双 token 接线、预算与来源门、提交不重复、重启恢复、精确输出收集、科学验证及 PI/固定数字追溯。训练准确率改善不是工程验收条件，不追加调参或为追求正向效果重新付费；负/不确定/失败记录如实保留。

科学载荷仍用于验证同一链路：固定 Qwen2.5-0.5B-Instruct、AG News 2,000 train / 1,000 test、seed 42，未本地适配 Instruct 对比 LoRA r8，exact-match 差值按 ±20,000 ppm 分类。阈值只决定科学方向分类，不代替工程通过与协议资格。

## 来源绑定核对

| 权威 | 实际来源与状态 | 当前结论 |
|---|---|---|
| 文献级质量 | 三篇原版本；全局 Human 质量仍 manual_review/high_confidence、null score/current | 无需重复质量确认。 |
| 修正版图景 | map aaa0b54b、六条 exact_match；packet 25893cf8 已获用户接受，201 并回读决定 research_checkpoint_decision_1829103c-7f38-4a60-bb53-fc63c67e6fd0 | 已完成该图景的 Human 接受，无新模型/作业。 |
| 旧 ValidatedNeed | 09396617… 仍绑定 map 2635d9bf 与六个旧单元；历史接受不改 | 不能把新 map 的 exact_match 当作旧单元合格。 |
| 旧切片/N7 | 旧切片 c0a9c9ab… 绑定原 Need；N7 dd01022d…/packet 4f5570c3 冻结旧 map/单元 | 原 ID/决定保留，不直接换冻结体；新源的独立切片/N7 权威见后续审阅材料。 |
| 原 N8 | 原 61.1111/confidence 0.65/原创性 5、T1/T3 feedback 与 attempt 原样保留 | 不提高分数，不把旧反馈嫁接到新合同。 |
| 新 Need 准备 | 本页下述候选/支持包全部只引用修正版 map 与六条新单元，ready_for_validation / blockers=[]、warnings=[] | 已按用户明确决定完成 adjudication/confirmation，生成新 ValidatedNeed 596cc84b；原候选与历史决定保留。 |

现有 Need 命令从 map 生成新角色束，并按同一 map 冻结 candidate pool；不存在原地改已接受 Need 的规范入口。本次使用既有 API，单次创建候选、单次 readiness、单次支持包，三项均 201，零 provider。三项准备写入自身不启动 v1b/N7/N8；后续新 Need 已由新 v1b 链消费，旧业务对象、决定和失败继续保存。

## 本次已确认的 Need 内容

选择同一预选工程框架：为固定的两格载荷补齐新来源绑定、真实且科学合格的测量及可恢复证据链，主要用于验收 EF→PI 的稳定工作流和固定数字交付。LoRA 是已知方法，训练改善不作为工程通过条件；科学正/负/不确定方向分别保留。新候选只替换来源版本，并明确既有的工程验收优先级，不扩大研究范围。

仅核对三篇来源和一个预选工程需要，没有比较更多研究机会，不声称唯一或最佳。近期研究与近重复覆盖 partial，目标矩阵选择、数据/任务依赖、生成式标签解析和污染不明继续保留；三篇 rights UNKNOWN，不授予分发权。不作新颖性、LoRA 必然有效、统计显著性、泛化、多 seed 稳健性、full-finetuning 等价、延迟或性价比结论。当前 Codex 顺序准备材料，并非独立评审。

用户明确回答“确认新源 Need，选择此候选”。已记录此候选的 validate adjudication 和同一冻结池的 Human selection/confirmation，生成**新 ValidatedNeed**。然后仅通过 owner API 继续准备相应约束、切片和 N7；这些阶段的必要 Human 决定仍分别呈现。旧接受不被复制，不接受 promotion、PI 设计或科学结论；本次 Need 决定不启用开关或提交 HF/LLM 调用。

- Need candidate：`need_candidate_8c953ee4-ebed-42b3-be78-090f7a467096`，version=`t154-agnews-fixed-measurement-gap-literal-v2`。
- 新源 map：`evidence_map_aaa0b54b-bc0f-476a-a2c1-5af129f9139d`，六条角色 1 support / 2 challenge / 2 baseline / 1 context。
- readiness：`need_readiness_f7c52389-b9aa-42e7-a6b3-c1904b1de4eb`，recommendation=`ready_for_validation`。
- support packet：`validation_packet_fe3f76ea-6c69-4d75-a933-1b0555db3f32`，status=`ready`。
- gap checkpoint：`research_checkpoint_27a1f339-4064-41de-a25c-052b489d1e7d`，decided，唯一一个新池候选；packet policy=eligible_for_human_review，无 policy issues/open objections；无 Arena advisory。
- 冻结池 snapshot：**`70d720099aa77fa9b7d22f5e9cb2e9a4d4d2214c2fc246e518927f9c5433b64e`**。
- 精确 packet：**`d381bcdd802c55d383007f8b2f1fccd46176755585643a3af10ea4cc15be4f9b`**。
- 已发送 adjudication 请求 hash：`2912b82a54780c67fedb86dca4e479807c8879a1d160f1671e7208b5116ff1a0`；原漏传风险引用而被 409 拒绝的 confirmation 请求 hash：`84ce7774841b4c81b3c2d3e788cd38424238d9c6eb6b9b58589e2050309caf8a`。后一请求仅在前一请求返回实际 adjudication ID 后绑定到其路径，不伪造 ID。

## 回执与恢复

私有 `state/phase5c/source-rebind-need-preparation.json` 保存三次规范写入、原生 checkpoint/packet 和请求；`source-rebind-need-human-prepared.json` 保存原完整审阅内容、已发送操作组与有效风险引用补齐请求；实际回执在 source-rebind-need-human-confirmation.json。每步发送前记录状态，收到响应后使用实际 owner ID；未对不支持幂等键的 create 盲目重放。响应丢失先按候选版本/owner 读回。

实际 adjudication `need_adjudication_1236b62e-0789-44ea-999d-dd689374a5e3` 201；首次 confirmation 漏传两条已审阅残余风险引用而 409，未创建新 ValidatedNeed；补齐同两条原生引用后，同一个 adjudication 的 confirmation 201。有效 confirmation 请求 hash `03dbcd0c0f43ac5949963252d5340786ba72a7f226fe86f90ee5045ae941bd1d`。新 ValidatedNeed `validated_need_596cc84b-d3de-4e27-806d-157e216bcb6c`，Human 决定 `human_decision_human_confirm_need_33349175fc2e873fd2b9276c5563f84f5e49cc1b7a240df4bce9eb9d8fd72745`；gap checkpoint decided。Human intent 显式接受两条残余风险；ValidatedNeed.residual_risk_refs 保留它们，accepted_risk_refs 字段继承 adjudication 的空列表，不把这两个字段误说成相同。v1b bundle.risk_refs 已核对继续携带两条。未重复 adjudicate 或创建第二个新 Need。后续新源切片材料见 [精确切片审阅](phase5c-repaired-source-slice-review.md)。HF 原验收、部署、备份与预算验收仍归 T-154；本任务只持有来源重建和后续固定交付。尚无新的 HF Job、LLM 请求或费用。
