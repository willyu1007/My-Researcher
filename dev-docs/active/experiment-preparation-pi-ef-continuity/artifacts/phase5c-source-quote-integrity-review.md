# Phase 5C 引用修正版及精确 Human 审阅

状态：**用户已确认版本化修复边界；修正版已规范创建并回读，六条引用全部原生 exact_match；用户已明确接受新的 evidence_landscape 及列明限制，规范决定 201 并回读通过。** 候选仍 `72dfaa7c`，无代码、部署、迁移、开关或 HF/LLM 调用变更，累计 HF $3 / 应用侧 LLM $1 不变。本页是本次数据修正与精确审阅材料，不代替原生回执或 Human 决定。

## 修正内容与核对结果

原六个 source_statement 是此前 Codex 写入的概述，六条原生解析均 quote-integrity 422；段落/document/version/checksum 没有漂移。校验门正确，问题在准备材料的字段使用。原 N7 不改体重试保留原 422 和逻辑身份，未再重试。

用户于 2026-11-15 明确“确认修复边界”。通过既有 `POST /topic-selection/v1a/evidence-maps` **发送一次、201**，创建修正版。六条 source_statement 现在是各自 canonical 完整段落，原概述留在 normalized_statement，原字段与旧单元 ID 留在修正说明中。所有原段落、checksum、角色、目标矩阵/数据依赖反向压力、解释、0.88 extraction confidence 与科学范围不变。machine_checked 仅表示机械核对，不冒充 Human。

原未发送草稿 hash `d962639386a69e127ae40a7e83317cdd23e34a45bbe384984db5075b7072ebcf` 保留；发送前仅修正继承摘要中“所有 Human 尚未记录”的过时状态，明确原链已有接受、新版本待审。实际冻结请求 hash **`a9fd807bc2d43bf3e39e431d169099623815a4e3e82ebc7ef367be19f03e5c97`**。未追加来源或改变科学判断。

六条逐项 `POST /topic-selection/research/evidence-packets/resolve` 均 **200 / quote_integrity=exact_match**；这是只读、零 provider 的原生解析。文献内容/版本不变，三篇原质量确认继续 current、manual_review/high_confidence、score=null。无 claim-level 科学结果因此产生。

## 六条来源的用途与身份映射

下面都是解释性摘要，不能替代 source_statement 原文。完整 canonical 字节、locator、旧/新身份、excerpt hash 与原生结果在私有执行回执中冻结；本表不重排来源或以摘要冒充引用。

| 角色 | 文献 | 允许的解释与限制 | 原段落 / checksum | 旧 → 新单元 ID 后缀 |
|---|---|---|---|---|
| support | LIT-2514 | LoRA 冻结预训练权重、训练低秩增量；仅作方法依据，不证明本次效果。 | `_UMGtdrX` / `5bcabf96…` | `8b5c21ef…` → `2c80b126…` |
| challenge | LIT-2514 | 目标矩阵选择依赖启发式、适配机制理解有限；保留配置选择的反向压力。 | `_qbqHgtT` / `69394c09…` | `bffeb23b…` → `ecea96da…` |
| challenge | LIT-2515 | 模型效果取决于数据与任务；不把既有方法成绩推广到本次设置。 | `_N4nVuNj` / `7200216b…` | `ed0e8187…` → `a9894989…` |
| baseline | LIT-2514 | 原 LoRA 研究的模型与任务背景；不是本次 Qwen/AG News 的匹配实验。 | `_z3EkqYf` / `dbd46e75…` | `fb65fb40…` → `011f38e6…` |
| baseline | LIT-2516 | Qwen2.5 的 0.5B base/instruction 身份；比较对象仍是未作本地适配的 Instruct，旗舰分数不作本次结果。 | `_qwxVZxr` / `3a171ca8…` | `29734381…` → `7353b9f2…` |
| context | LIT-2515 | AG News 四类及 title/description 的来源和原划分背景；原每类 30,000/1,900 不等于本次总量 2,000/1,000。 | `_h5tCcbE` / `09034f2b…` | `6faa28dd…` → `00f5caa6…` |

## 对已接受链的实际影响

| 权威 | 核对事实 | 恢复边界 |
|---|---|---|
| 文献级质量 | 三篇内容/版本未变，原质量决定继续有效 | 无需重复接受，不扩大为实验效果或分发授权。 |
| evidence_landscape | 旧 checkpoint `5499d0c0…` 为 superseded，原决定保留；新 checkpoint `93d8e6d8…` 为 decided | 本页精确 Human 决定已记录；旧接受未复制到新 hash。 |
| Need / 切片 | 旧 ValidatedNeed、workflow 节点/attempt 保留原身份；Need 仍引用旧 map/六条旧单元，切片仍绑定原 Need | 保留原接受事实；不能因 stage manifest 的 current/decided 指针就声称已迁移至新源。 |
| N7 / N8 | 原 N7 packet 与切换前原始 packet **完全一致**；仍绑定旧 map/单元，原 N8 T1/T3 feedback 和所有 attempt 保留，未新增 support/readmission/复评 | 接受新图景后，先按 owner API 核对/重新准备受影响来源与必要 Human 材料；不改原 Attempt 体、不复制旧接受、不把旧反馈直接嫁接到新合同。 |

本包接受前，原生 research-status 为 required_checkpoint_kind=evidence_landscape、next_authorized_transition=null；新 packet 的 policy_result=eligible_for_human_review、policy_issues=[]、open_objections=[]。这只证明可提交人工审阅，不证明链已恢复或科学结论通过。后续已通过分别的 Human 决定形成新 Need/切片/N7 绑定，见后续材料；本包自身不代表后续链或科学/真实执行通过。

## 本次已确认的精确 Human 内容

只接受本次修正后的证据图景、有限的近邻/背景核对与两条反向压力，并允许进入后续受影响来源准备。科学设置仍为固定 Qwen2.5-0.5B-Instruct / AG News 2,000 train、1,000 test / seed 42，未本地适配 Instruct 对比 LoRA r8，LoRA−基线 exact-match 差值以 ±20,000 ppm 分类；无新科学测量。

仍仅核对三篇原始来源，近期研究覆盖未验证、近重复风险未排除，近邻覆盖 partial；不作新颖性、最佳机会、LoRA 必然有效、显著性、泛化、多 seed、full-finetuning 等价、延迟或性价比结论。三篇 rights UNKNOWN、不授予分发权；污染不明，截断 Qwen 去污染段仍不用。完整段落保留解析格式瑕疵，段落中的旗舰/原分类器成绩不用于本次结论。材料由当前 Codex 顺序整理，并非独立评审。

本次决定只写入 **新的 evidence_landscape checkpoint**。不是重新接受三篇文献质量，不接受或重绑定 Need/切片/N7、promotion、PI 设计或科学结论，也不启用开关或调用 HF/LLM。后续精确 Human 边界仍分别展示。

- 修正版：`evidence_map_aaa0b54b-bc0f-476a-a2c1-5af129f9139d`，version=`t154-agnews-primary-landscape-literal-v2`。
- checkpoint：`research_checkpoint_93d8e6d8-80ec-4d80-8306-382fd0fb4c18`；状态 decided，decision=advance。
- snapshot：`e7a7d48257bea4c7d1caaf784e85a266fb2b4453312f521b39565911f5b29972`。
- packet：**`25893cf8ea088f1de81f9b7b5f0580a95905d3d468e407cea3f28f6c216069fc`**。
- 已接受并发送的 Human 请求 hash：`b4e9478eb473658f38a026bf666bfa0205d94b5ed60b6c915a0dcbb58447f1ed`；实际 decision=advance，绑定上述 snapshot。回执为 `research_checkpoint_decision_1829103c-7f38-4a60-bb53-fc63c67e6fd0` / `human_decision_d62c8830-73cc-4172-a10b-56cda6e8e13c`，三项语义 review 在用户明确接受后记录。
- actor=`human:current-user` 仅代表当前聊天中作决定的研究者，不声称 HF 或应用登录身份映射。

## 回执与恢复

私有 `state/phase5c/source-quote-repair-execution.json` 保存单次创建请求、响应与前后 owner 回读；`source-quote-repair-native-verification.json` 保存六条原生 exact_match；`source-quote-repair-human-prepared.json` 已为 human_accepted_and_recorded，含完整原生 packet、提交正文及 lineage 核对；实际 201/回读在 source-quote-repair-human-confirmation.json。旧 d962 草稿仍保持未发送事实，并指向实际冻结请求。创建接口没有服务端请求去重承诺：本次先确认版本不存在，只发送一次，201 后读取确认；未来响应丢失须先按版本发现已创建 map/checkpoint，不盲目重发。

用户已明确回答“接受修正版证据图景及列明限制”。新源 Need／切片／N7 绑定核对及各自独立接受见 [后续材料](phase5c-repaired-source-need-review.md)。无代码探针、临时调试开关或脚本残留；旧引用失败和旧 Human 决定保留，不直接改业务表。
