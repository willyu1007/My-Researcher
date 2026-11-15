# Phase 5C 具体设计与只读 preview 前置

状态：**Cycle 框架已接受并原生准入；具体设计仍待审。单开关窗口已获授权并尝试，启动校验拒绝后已完整恢复；原生 preview 未发送。三开关依赖闭包窗口待确认。** 本页冻结下一次操作的请求和边界，不是已接受的 preparation 或第二套业务状态。

## 已接受与本次拟操作

用户已明确“接受该 PI Cycle 框架并继续准备”。原 Cycle `601dd438` 的 admission 请求 `7bdf623b…` 返回 HTTP 200，读回 `admitted / not_started / human_confirmed / confirmed_by=human`。原 frame、target、criteria、context、budget 和 input snapshot 均未改变，未重建 Cycle。

当前提案使用已有人工设计分支 `source.kind=human_authored`：内容由 Codex 准备，等待后续 Human 接受；它不是 runtime artifact，也不表示用户已经接受具体执行设计。

现行规范 `POST .../experiment-preparations/preview` 是无持久化、无 provider 的计算，但 route 和 service 均要求 `PAPER_IMPLEMENTATION_EXPERIMENT_CONTINUITY_ENABLED=true`。先前合法请求返回 **409 / EXPERIMENT_CONTINUITY_DISABLED**；请求前后 Cycle 字节一致。未绕过门控直接调用 repository、写数据库或启用开关。

用户已确认仅开启 continuity 的原窗口。该次启动在 app.ts:752 的配对依赖校验处退出，尚未监听/发送 preview；原配置恢复并重启成功，49 项 GET 状态和正文与窗口前完全一致。根因是操作方案遗漏已有 admission/asset-authoring 依赖，并非新增产品缺陷。原单开关窗口已结束，不重试该配置。

仓库 `env/contract.yaml` 与候选 `app.ts` 已声明完整依赖：durable PI/EF、committed v2 cutover、admission、asset authoring。前两项当前已满足。拟请求一个**修正后的临时三开关窗口**，目标/候选和精确请求不变：

| 开关 | 原配置 | 窗口内提案 | 结束时 |
|---|---|---|---|
| PAPER_IMPLEMENTATION_EXPERIMENT_CONTINUITY_ENABLED | false | true | false |
| PAPER_IMPLEMENTATION_EXPERIMENT_V2_ADMISSION_ENABLED | false | true | false |
| EXPERIMENT_FOUNDATION_V2_ASSET_AUTHORING_ENABLED | 未设置，默认 false | true | 恢复未设置 |

拟窗口配置 hash `77e6e467803e5110a675e58318e50d655192294bb5a3030841aefdb2e9f67f46`，尚未应用；最终恢复 hash 为表内 `4c211f0f…`。v2 cutover 原已 true；durable PI/EF 仓储已配对。新窗口不改这两项，也不切换代码或迁移。admission 和 asset-authoring 开关会开放相应新写入能力，但本窗口**只发送冻结的只读 preview**，不调用资产/准入写入口；后台始终 false。HF intake/control/authorization、模拟和自动采集继续关闭，不 materialize/accept preparation，不创建 Run/Attempt/Job、不调用 HF/LLM。取得结果后恢复原配置字节并受控重启，复核读取和配置 hash。其他前置不满足则记录实际阻塞并恢复，不扩大范围。

三开关窗口尚未授权；之前确认只适用于已结束的单开关尝试，不自动扩展到这两项依赖。具体 preparation Human 接受仍在原生 preview 之后。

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

精确正文见 [phase5c-preparation-preview-request.json](phase5c-preparation-preview-request.json)。只发送 preview，不发送接受请求。

| 身份 | 值 |
|---|---|
| 正文 canonical SHA256（无域包装） | `d21279e27ca46f69acd51a6c210d787cca6e9c820b5a535987ab868351c7941d` |
| preparation intent profile hash | `sha256:feaa7834868d30c69e15a46c7dcc31f65ecfba6cdb36a148b367d1322436aad8` |
| 候选模板 hash | `sha256:c76186a7a6bb80cdda88b96f5127bee07f6928519e11983c892fa4c03be8a0a3` |
| 本地 symbolic semantic plan hash | `sha256:b2269480c4f172db1b05e4602c61b59eda84177da77ab37782c2126395913455` |
| 原生 source_hash / preview_hash | **尚无**；原 409 和本次启动拒绝均未形成 preview，不用本地 hash 冒充 |
| 原配置及已恢复关闭配置 hash | `4c211f0f4e5c2d0ce147b4129854975a7727a8040dce628d100d7a20a4f6072c` |

在候选 8b47c17c 的纯模板函数上，JSON schema、两项 aggregate、6 个资产、v3 bundle 和两格 admission graph 映射均通过；refs 是 symbolic `planned:`，没有资产/readiness/WorkOrder admission 的真实写入。私有 receipt `source-rebind-preparation-preview-proposal.json` 保存图与原 409；`source-rebind-cycle-admission-preview-closeout.json` 保存初次核对。`source-rebind-continuity-preview-window.json` 保存单开关授权范围、启动拒绝根因、原配置恢复、49 项读取及无新业务效果的核对。原生业务事实仍只由产品 API 持有。

HF 累计 **$3** / 应用侧 LLM 累计 **$1** 不变，本轮调用/新增费用均为零。取得原生 preview 后另行整理具体 preparation Human 审阅，不据此接受科学结论或启动真实作业。
