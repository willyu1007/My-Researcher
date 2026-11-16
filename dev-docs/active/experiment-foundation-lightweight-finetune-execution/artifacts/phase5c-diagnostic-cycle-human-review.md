# Phase 5C：独立 CPU 诊断框架 Human 审阅

状态：**用户已明确“确认并授权”本包；独立 Cycle c0405643 已原生准入，三开关只读 preview/重启/恢复通过。** 新 preview 916d8225、source 4e5a3d9c，53 项读回前后相同，原配置已恢复。无诊断 preparation/HumanConfirmation 或 HF/LLM 效果；[具体 preparation 审阅](phase5c-diagnostic-preparation-human-review.md)仍待独立接受。原提案 JSON 保留其提出时内容和 hash，不用它替代本次原生状态。

## 已接受的具体决定

用户已接受以下独立 CPU 诊断的问题、目标、评价/停止框架，并授权在同一候选上完成：

1. 通过已有人工 PI API 创建一条 Codex 准备的诊断 Cycle/完整 trace，将本次精确决定绑定到原生 Cycle admission。只复用现有 P512/Need/N7/Motive 来源；若解析后的正文、版本或审阅语义变化则停下，不能推断接受变更。
2. 随后临时开启 **continuity + v2 admission + asset authoring**，只做诊断 preparation 原生 preview、读回/重启核对，并恢复静止配置原字节。HF intake/control/authorization、background、自动采集与模拟始终关闭。

此窗口**不接受 preparation、不 materialize、不发行 envelope、不启动 relay、不提交/取消 HF Job、不调用应用侧 LLM**。精确 native source/preview/semantic-plan hash 具备后再呈现下一项 preparation 审阅。原科学 Cycle/preparation 的接受不借给本诊断。

## 诊断内容与边界

| 项目 | 固定内容 |
|---|---|
| 问题 | 产品原生 Attempt/Job 是否能保持身份，挂载精确私有代码及确定性输入，由独立 writer 上传并按 Dataset commit/path/hash 精确回读，再完成真实鉴权取消？这里只检验工程前置 |
| 来源 | PI `d075de1a`；已 admitted Motive version `bb974e5b`；当前 partial / evidence_ready / fresh Board `97465d20`；已有工作流诊断 assertion `7dc94edc` |
| 单元 | `upload-roundtrip` 完成输入检查、上传/收集诊断 audit；`cancel-wait` 有界等待后进行另行授权的真实取消，不生成成功结果 |
| 资源 | `cpu-basic`，各 ≤1,200 秒、各最多一次 Attempt，retry_budget=0；共两格，不扩 seed/模型/训练 |
| 材料 | `hf-jobs-roundtrip-diagnostic@v1` / template `31029673…`；私有代码精确 commit `5b18ba612c4c7ee999e5fa6010e4b3dc6ddfc059`；唯一 34-byte synthetic fixture（SHA `64052042…`）；上述已固定 Python 镜像 digest |
| 输出身份 | `hf_jobs_diagnostic`；无 scientific-result schema binding / scientific_contract；原 source 服务应读为 `not_scientific`，不产生合格科学 Result/REU/AG News comparison |
| 预算 | 与后续科学线共用 HF 累计 $3；应用 LLM 累计 $1。CPU 当前超时预留估算 $0.00668；余额 $10 不扩大授权，尚无 envelope。本诊断不需要 LLM |

工作流诊断 assertion 原文关注身份保持、精确收集、科学资格和 EF→PI 数字追溯。**本 CPU Cycle 只覆盖其中的执行前置子集**，通过后也不能将整条 assertion 判为充分支持或证明数字交付完成。当前 board 的三篇文献/六段来源仅作规划背景，不作为已发生诊断的经验支持；诊断 Cycle 的 evidence_refs 提议为空。

## 怎样判断

- **通过这个前置**：两格均经独立接受的原生 preparation，产品与 HF 的 Attempt/Job/label/pin 对得上；upload 单元完成并精确收集，cancel 单元实际处于运行/取消就绪后，鉴权取消且终态及账本可读回；重启/重放不增加效果，仍不生成科学证据。缺 writer 和创建响应丢失继续消费已验证的离线故障证据，不额外购买故障作业。
- **失败**：重复 create、身份丢失、挂载/上传/取数或取消失败、source/hash 漂移、秘密泄露、诊断被封存成科学证据。保留失败/取消/不完整真实状态，先控制和核对原 owner，不自动换 Attempt 或重付费。
- **不确定**：外部效果或终态、费用无法确认。保留原 Job/Attempt 并 discovery/reconcile；在查清前停止依赖它的科学执行，取消请求发出不等于已取消。
- **停止**：$3 总额/剩余预留不明、价格/授权过期、未隔离的全局队列、材料/秘密不可用、Human/当前源/时限门未满足。不能靠删记录、换历史来源、改 scientific binding 或新的执行器绕过。

后续真实执行窗口仍须新鲜的全局 census、有效 envelope/价格/余额和可恢复范围。旧当前源备份已合格，但不包含尚未创建的诊断对象/结果。CPU 通过只允许按前置继续准备；T4 两格、科学整批资格、PI 实际输入 LLM 费用、解释/结论及固定写作交付仍由原验收逐项证明。准确率提升始终不是工程通过条件。

## 冻结身份与恢复

- 完整提案：[phase5c-diagnostic-cycle-proposal.json](phase5c-diagnostic-cycle-proposal.json)。含精确 frame/criteria/budget、拟 Cycle request、当前 version/board/旧科学 Cycle 读回摘要和后续 preparation **输入提议**。
- 本地 review packet SHA-256（剔除自身 hash 字段后，以 sorted compact UTF-8 JSON 计算）：**`d8f2e2cf2d6ccb6a1950e8016b66b9600b7afd236517801095812c36f5b843aa`**。
- frame 同算法 SHA-256：`9a61b87c13a4419acba32c074aed1b92ed1ed807e316572d0f2f025e285c9b8b`。这不是原生 preview/source hash；两者尚不存在。
- 候选自己的 shared schemas 校验 Cycle request 与 intent 通过；纯 mapper 的 symbolic semantic plan 为 `03ebf0c6…`。这是有 `planned:` 引用的无持久化检查，不能当作真实 readiness 或原生 preview。
- 当前 API 核对 Motive/Board 的版本、角色和 assertion 成员关系；assertion 原正文来自此前原生准备读回。新的原生 preparation source guard 仍须重新解析并验证当前正文/版本，不能凭本地文档替代。
- 原科学 Cycle `601dd438`、preparation `0a6962d4`、revision `8744a51d` 与 code pin `d012c5f3` 保持不变。独立诊断另有 owner、receipt 和确认；响应丢失先读回同一对象，不盲目重复创建。

当前内容由 Codex 顺序准备，不是独立科学评审或普通 LLM PI 编排验收。partial 近邻覆盖、原科学 rights UNKNOWN、污染不明及全部效果主张限制保留；不从此包取得科学结论或分发权。

原生完成身份：Cycle `validation_cycle_c0405643-edbf-4aff-989d-255d759da2cb`、input `validation_input_snapshot_46b4c7ed-0b23-4c1f-bbd6-857d43af1490`、complete trace `trace_manifest_496d1443-3def-4523-9e7a-d54f240e2fdd`。draft/trace/admission 为 201/201/200，完整 frame/criteria/budget 与冻结提案一致；confirmed_by=human 仅记录这次用户实际决定。该框架不再重复请求接受。
