# Phase 5C 原生 preparation preview 与精确 Human 审阅

状态：**用户已独立接受本包 `6a6d78d9` 并授权本地落地。精确 preview 重核一致，Human 确认/接受均 201；原生 receipt `0a6962d4` 完成两格 WorkOrder。原配置已恢复，重启及关闭 continuity 后的精确重放返回同一结果。未 drain relay 或调用 HF/LLM。** 本页保存审阅内容与冻结身份；产品对象与任务主体文件仍各持其权威。

## 已接受与本次拟操作

用户已明确“接受该 PI Cycle 框架并继续准备”。原 Cycle `601dd438` 的 admission 请求 `7bdf623b…` 返回 HTTP 200，读回 `admitted / not_started / human_confirmed / confirmed_by=human`。原 frame、target、criteria、context、budget 和 input snapshot 均未改变，未重建 Cycle。

当前提案使用已有人工设计分支 `source.kind=human_authored`：内容由 Codex 准备，现已由用户精确接受；它仍不是 runtime artifact，也不表示普通 PI LLM 提案自动化或科学结论已验收。

规范 `POST .../experiment-preparations/preview` 为无持久化、无 provider 的计算。先前单开关启动拒绝及其恢复见 verification.md。本次用户明确确认完整三开关窗口，在同候选 **8b47c17c** 上仅临时启用 continuity、v2 admission、asset authoring，原 cutover/durable pairing 不变，后台和 HF intake/control/authorization 始终关闭。精确请求 d21279e2 返回 **200**；原生 source/preview/template/semantic-plan hash 及 schema 已核对，原 Cycle 不变。随后恢复原配置字节并受控重启，49 项 GET 状态+正文与窗口前完全一致；无资产、WorkOrder、Run/Attempt/Job 或 provider 效果。

**用户明确“接受，进入本地准备落地”**，接受具体两格 preparation、固定材料及限制，并授权同候选、同三开关本地写入窗口。执行前重读原生 preview，source/preview/template/plan 与本包完全一致。随后通过原规范 API 创建精确 work_order_admission HumanConfirmationRecord，接受 prepare_only preparation。原生 materializer/admission 完成资产版本/结构 readiness/ExecutionBundle 与 PI WorkOrder；下表配置已原样恢复。没有手写业务库或 bypass。结构 readiness/location 声明仍不能证明真实 HF 挂载、访问或科学资格。

| 开关 | 原配置 | 已完成本地准备窗口 | 结束时 |
|---|---|---|---|
| PAPER_IMPLEMENTATION_EXPERIMENT_CONTINUITY_ENABLED | false | true | false |
| PAPER_IMPLEMENTATION_EXPERIMENT_V2_ADMISSION_ENABLED | false | true | false |
| EXPERIMENT_FOUNDATION_V2_ASSET_AUTHORING_ENABLED | 未设置，默认 false | true | 恢复未设置 |

本地准备窗口已独立获准并完成。候选、代码、迁移、双 token 引用和 cutover 不变；临时配置 hash 77e6e467…，结束时恢复精确原 hash 4c211f0f…并重启读回。后台、HF intake/control/authorization、模拟和自动采集关闭。**没有 drain relay、EF Run/Attempt/Job、HF/LLM 调用或费用 envelope；没有接受科学结论。** 这次本地接受不推断后续运行窗口批准；恢复始终读取原 receipt/key，不重建 Cycle 或新换 key。

| 已读回原生对象 | 身份/结果 |
|---|---|
| HumanConfirmation | pi_human_confirmation_da409b9e-4fc8-41a4-8f9b-75a6939c1797；201 / active / human，已由本 preparation 消费 |
| Preparation | pi_preparation_0a6962d4-883d-4fb6-8d2f-c54482455f2b；201 / completed / blocker=null / lease 已释放 |
| Branch | pi_experiment_branch_v2_a24df6e9-f443-4547-bac2-a8db7eef2df3 |
| WorkOrder revision | pi_experiment_revision_v2_8744a51d-4f6d-4c3a-a6ab-ff8199aee6b1；sequence=1 / current / cell_count=2 |
| Revision hash | sha256:831c9c79ba2841f2816aea8b43f366d1fb02317061aa49e5c112352be51c4d8d |
| 重启/关闭能力重放 | receipt 与响应相同；一条 confirmation / branch / revision，无重复效果；30 历史读取契约未变 |
| 当前接续 | scientific-state=experiment_materialization，EXPERIMENT_MATERIALIZATION_PENDING；尚无 acknowledged EF Run |

## 固定两单元设计提案

主要目标是**稳定、可恢复、可追溯的 EF→PI 工作流**；准确率提升不是工程通过条件。固定问题及科学限制沿用已接受 Cycle。

| 项目 | 冻结内容 |
|---|---|
| 上游 | PI `d075de1a`；Cycle `601dd438`；CoreMotiveVersion `bb974e5b`；核心 assertion `d467eb5a` |
| 模板 / branch / 意图 | `hf-ag-news-lora@v1` / `agnews-fixed-acceptance` / **prepare_only** |
| 两格 | `base-zero-shot`：同一 Qwen2.5-0.5B-Instruct 未作本地适配；`lora-r8`：规定适配。均 seed 42、repeat 0 |
| 样本 | AG News 固定 train 2,000 / test 1,000；按各 split 排序后的分片读取，固定 seed 的 shuffle 后取前 N 条 |
| LoRA | r8、alpha 16、dropout 0、q/k/v/o_proj、bias none；1 epoch、lr 0.0002、batch 4、累积 4、constant LR、weight decay 0 |
| 评分 | 两格同一提示、fp32 权重/eager 评测；贪心生成 ≤8 token、batch 8；NFKC/casefold/空白与边缘标点规范化后严格匹配四标签，不作模糊匹配，无法解析计错 |
| 科学分类 | 完整两格且整批科学合格后，LoRA−未适配 accuracy 差值按 ±20,000 ppm 分类；不完整/未合格不作有符号效果判断 |
| 资源提案 | `t4-small`，每格 ≤3,600 秒，max_attempts_per_cell=1；不新增 seed、调参或自动付费重试 |
| 权利策略 | rights UNKNOWN；open 仅描述公开可访问，不代表许可。禁止再分发新闻原文及商业使用，不把策略对象当作权利清关 |

两格的技术成功、科学资格/方向与工程验收分别记录。负、不确定、失败和取消如实保留。partial 近邻覆盖、数据/任务与目标矩阵依赖、标签解析、instruction 能力及污染不明不变；不作新颖性、显著性、泛化、多 seed 或 full-finetuning 等价结论。

## 材料与可核实程度

| 材料 | 固定身份 |
|---|---|
| AG News | `fancyzhx/ag_news@eb185aade064a813bc0b7f42de02595523103ca4` |
| 模型 | `Qwen/Qwen2.5-0.5B-Instruct@7ae557604adf67be50417f59c2c2f167def9a775` |
| 私有代码 | `WillYu1007/my-researcher-canary-code@d012c5f361df33b19832b968c6798895a910a259`，子路径 `workloads/hf-ag-news-lora-canary` |
| 镜像 | `docker.io/pytorch/pytorch@sha256:c8268a92a69bd500f8be0e665b2630ee006dadaf7bfbc24249141b15ff622755`，linux/amd64 |
| 依赖锁 | `sha256:fb71bcc0e6cd683c147b48302abf011e9eaa0c53c4a361345efb0676f860d205` |
| 私有输出 | 既有 `WillYu1007/my-researcher-canary-results`；本次没有访问或写入 |

train 分片 `data/train-00000-of-00001.parquet`：18,585,438 bytes，SHA256 `fc508d6d9868594e3da960a8cfeb63ab5a4746598b93428c224397080c1f52ee`。test 分片 `data/test-00000-of-00001.parquet`：1,234,829 bytes，SHA256 `71de87ec66bc5737752a2502204dfa6d7fe9856ade3ea444dc6317789a4f13fb`。各 manifest 的 aggregate 是有序 entries 的规范 JSON SHA256，分别为 `424397c6a5d4be2be1bf736da702f0e44205f97819cec173dce5842cceb636cc` / `97b60943902789c574e55a99708b6db018dc1cc13a33308fa5b2b8a64e61deb0`，并非直接复制文件 checksum。

本轮复用 2026-11-14 的材料核实记录和已冻结代码来源，没有新 HF 请求；未独立核对模型每个权重文件。本地映射不能证明私有挂载、writer 上传/精确读取、GPU 时限或 HF 计费。实时价格、预算 envelope、当前源备份/恢复、受控全局 drain 及独立诊断仍由 T-154 在真实执行前核对。原观察价格不是当前价格证明。

## 请求与证据身份

已完成的精确 preview 正文见 [phase5c-preparation-preview-request.json](phase5c-preparation-preview-request.json)。本轮在独立 Human 接受后发送了以下冻结确认/接受请求，各一次，并做了一次关闭能力后的已完成请求精确重放。

| 身份 | 值 |
|---|---|
| 正文 canonical SHA256（无域包装） | `d21279e27ca46f69acd51a6c210d787cca6e9c820b5a535987ab868351c7941d` |
| preparation intent profile hash | `sha256:feaa7834868d30c69e15a46c7dcc31f65ecfba6cdb36a148b367d1322436aad8` |
| 候选模板 hash | `sha256:c76186a7a6bb80cdda88b96f5127bee07f6928519e11983c892fa4c03be8a0a3` |
| 原生 semantic plan hash（图中 refs 仍 symbolic，与本地图一致） | `sha256:b2269480c4f172db1b05e4602c61b59eda84177da77ab37782c2126395913455` |
| 原生 source_hash | `sha256:b2b102784b742fe5e004a79b0e7eff72a0dc874f27bb4a2b6ff2cd0c57f112aa` |
| 原生 preview_hash | `sha256:60576ad13806dad461d216f7b6f58ea188997324a9cef216a2cf818ec5e234e0` |
| 本地 Human 审阅包 hash（非原生 checkpoint） | `6a6d78d9cab8f7bbe7ffe7c40103121f1612acb38623d0aa107fdc91be75cd70` |
| 原配置及已恢复关闭配置 hash | `4c211f0f4e5c2d0ce147b4129854975a7727a8040dce628d100d7a20a4f6072c` |

候选纯模板核对与本次原生 preview 都得到相同的 6 资产、v3 bundle、两格 admission graph 和 semantic hash。计划 refs 仍为 symbolic `planned:`；已有原生完成 receipt 和两格 WorkOrder admission；服务器物化路径已核对实际图与接受语义图相同。当前 receipt/history reader 未逐对象返回所有 exact 资产/bundle/readiness snapshot，因此完整依赖读回仍须结合后续 Run/source projection 核对，不把本次完成响应写成逐对象独立 GET 验证。source hash 由现有 PI/Cycle/assertion/设计及原生 N7 source context 推导；接受/消费时原服务会再次检查来源及版本，不能用本轮成功 preview 替代后续 currentness 或真实 HF 前置。

## 精确确认、恢复与证据链

- HumanConfirmation scope 为 `work_order_admission`，target 精确覆盖现有 Cycle 和 preview `60576ad1…`；reviewed_sources 同时覆盖 preview hash 和 Cycle 对应的 source hash `b2b10278…`。不是重用旧 Cycle/promotion 的接受。
- 已发送确认请求 hash `d987e3a811d63cae8fa193233577f89855d749be5970faac11749c2186d9e6f9`；已发送接受请求 hash `0f88ac152038fc4dc2286905d9ef5fadbb65ec622cb4b16dc4027b72cf439890`。业务 key 为 `t156-agnews-prepare-only-60576ad1-v1`。确认请求的 client-assigned ID 已由 canonical human-confirmations 原生读回，且 consumed_by_ref 精确指向上述 preparation。
- 本次已遵循明确 Human 接受后才发送的边界。先检查拟 confirmation ID 是否已存在并逐字段比对；响应歧义先从 canonical human-confirmations/consumed_by_ref 读取原 preparation，再按同一业务 key 精确重放，不能换 key 重建。恢复不接受新的 source/preview/template/plan；实质漂移须另行审阅。
- 六条修正版来源 → 新 Need `596cc84b` / 切片 `ad59791d` / N7 `0f3ad15b` → 已接受 promotion `fde233eb` → bridge `39229a2e` / P512 / PI `d075de1a` → 已接受 Cycle `601dd438` / assertion `d467eb5a` → 本 preview/hash。原生 receipt/confirmation 及服务端 preparation_binding 已连接接受图与已准入 WorkOrder，随后进入 T-154 的执行就绪；EF Run/Job 等未创建 owner 不预填或虚构。
- 私有 `source-rebind-continuity-preview-three-flag-window.json` 保存先前只读窗口授权、HTTP 原文、启动/恢复和 49 GET；`source-rebind-preparation-human-review-prepared.json` 保留本审阅包及两份冻结请求，并记录实际接受/发送状态；source-rebind-preparation-acceptance-execution.json 和 source-rebind-preparation-materialization-proof.json 保存本次实际操作/恢复证明。先前单开关错误保留在原 window receipt，不覆盖。原生业务对象仍为唯一持久化业务权威。

本次已完成原生 preview、本地 preparation 接受、完成回读、重启和关闭能力重放；HF 的有效权限/挂载/上传/精确读取、预算、当前源备份恢复和受控 drain 仍由 T-154 验收。之后真实解释/结论接受仍独立审阅，不声称普通 LLM PI 编排已经合格。

HF 累计 **$3** / 应用侧 LLM 累计 **$1** 不变；本轮调用/新增费用为零，此前 reported $0.00908427 与 held $0.15 reserve 保留。五组 promotion 条件及全部科学/权利/覆盖限制继续约束本线；不从 preparation 接受推断正向效果或真实执行授权账本已具备。
