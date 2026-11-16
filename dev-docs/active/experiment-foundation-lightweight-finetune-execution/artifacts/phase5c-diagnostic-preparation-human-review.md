# Phase 5C：独立 CPU 诊断 preparation 精确审阅

状态：**用户在本精确包呈现后授权推进任务闭环；本 preparation 已接受并原生完成。** receipt 073cf13c、confirmation e177f624 已消费一次、两格 revision cb9eee4f；重启/关闭能力精确重放复用原对象，原配置恢复。实际结果见 [native landing](phase5c-diagnostic-native-landing.md)。下文保留接受时的精确审阅范围和冻结身份；原提案 JSON 是历史输入，不是当前状态权威。

## 已完成的前置与实际身份

| 对象/检查 | 实际结果 |
|---|---|
| 独立 Cycle | `validation_cycle_c0405643-edbf-4aff-989d-255d759da2cb`；draft 201、trace 201、admission 200，读回 admitted / not_started / human_confirmed / confirmed_by=human |
| 输入与 trace | `validation_input_snapshot_46b4c7ed-0b23-4c1f-bbd6-857d43af1490`；`trace_manifest_496d1443-3def-4523-9e7a-d54f240e2fdd` complete；原论文来源仅作规划 lineage，Cycle evidence_refs 仍为空 |
| 来源 | 同一 P512 / PI `d075de1a`、Motive `bb974e5b`、工作流诊断 assertion `7dc94edc`；原生 source reader 重新解析其正文/状态/版本及当前 N7/intake 来源，没有借用科学 Cycle/binding |
| 原生 preview | HTTP 200；同一意图在窗口内优雅重启后再次返回**完整相同** preview |
| 计算核对 | 候选 shared schema、产品 hash helper、纯 mapper 对 preview/source 引用、template、semantic graph 的可独立计算部分核对通过；source hash 来自原生 DB reader，不用本地手写替代 |
| 恢复 | 仅临时开启 continuity + v2 admission + asset authoring；HF intake/control/authorization、background、自动采集及模拟始终关闭。恢复原配置 `4c211f0f…`，新 preview 再次拒绝 409 / EXPERIMENT_CONTINUITY_DISABLED；**53 项 GET 前后完全一致**（在独立 Cycle 已创建后的窗口基线上） |
| 无外部效果 | preparation=1（原科学）、invocation=0、authorization=0、历史 Attempt=26、未终结 provider command=0、PI pending/leased=1 保持不变。没有新增诊断确认、资产、WorkOrder、EF Run、HF Job 或 LLM 调用；原科学 Cycle/preparation/code pin 不变 |

原生 preview 仍含 `planned:` 符号引用，这是产品预览契约；正式 revision/readiness/WorkOrder 身份只有接受后才能由原 owner 创建，不能把预览写成已完成准备。

## 本次接受的具体准备

采用 `hf-jobs-roundtrip-diagnostic@v1`，branch key **`hf-diagnostic`**，执行意图 **`prepare_only`**。六个资产角色为：一个 DataPolicy、两个 Dataset（corpus/query_workload）、一个 MetricDefinition、一个 Benchmark、一个 EvaluationProtocol；经现有生命周期与 readiness 准备执行包及两格 WorkOrder，不新增领域权威。

| 内容 | 本次固定值/含义 |
|---|---|
| 私有代码 | `WillYu1007/my-researcher-canary-code` @ `5b18ba612c4c7ee999e5fa6010e4b3dc6ddfc059`，路径 `workloads/hf-jobs-roundtrip-diagnostic`；三文件精确 SHA 已核对 |
| 输入 | 同一 commit 下 `fixtures/fixture.txt`，34 字节，SHA-256 `64052042518b848347c2b9ca96b87f057e3e189c152746369a39ddae9b5f2f62`；两个 Dataset 角色共用此确定性内容，执行包只有一个唯一输入 pin |
| 镜像 | `docker.io/library/python@sha256:e8c69d86735f6df3efa06b324694fe51f0422785f83a3bd463052636c2421944`，linux/amd64；本地无凭据安装/CLI/参数检查通过，真实 HF 镜像/挂载仍未验收 |
| 依赖 | diagnostic lock SHA `f7f6ad0d…`，workload 仅用 Python 标准库；既有 provider 安装 `huggingface_hub==2.2.0` 负责上传。没有完整传递依赖锁的新增保证 |
| 单元 | `upload-roundtrip` / `cancel-wait`，顺序固定，seed=0 / repeat=0、无自由参数；`cpu-basic`，各 ≤1,200 秒、各最多一次 Attempt |
| 输出 | 原 `ExperimentFoundationProviderResultEnvelope@v1` / `result.json`；诊断 audit 应记录固定 fixture 大小/摘要、代码和输入一致性与真实 source binding。取消单元不生成成功输出 |
| 协议含义 | `hf_jobs_diagnostic`；无 scientific-result schema binding / scientific_contract。原 metric 的 `diagnostic_fixture_bytes`（bytes）是结构角色，`higher_is_better` 枚举不表示字节越大越好；验收要求**精确 34 字节/摘要**，不作优化或效果比较。模板为两格声明结构性的 required metric，取消格故意无结果，整批不能被当成完整科学通过 |
| 权利 | synthetic fixture 的私有 `LicenseRef-EF-Diagnostic-Fixture` 策略，仅工程诊断，不授予分发或商业使用；原三篇来源 rights UNKNOWN 等研究限制保留 |

这一准备只检验已有工作流断言的执行前置子集。未来即使 CPU 通过，也不能据此支持科学资格、准确率或完整 EF→PI 数字交付；原 AG News 两格和 T-156 A7/A8 仍分别验收。主要目标仍为稳定工作流，训练提升不是工程通过条件。

## 精确冻结及本次授权停止点

| 身份 | 完整值 |
|---|---|
| native preview hash | `sha256:916d82255d29a676e836fc88ed496293b93afec166fb1e25041cb90d585b936d` |
| native source hash | `sha256:4e5a3d9c55d184d3850ce975b208934ee5d39d08a97a4fec56c3ed444db7c806` |
| template hash | `sha256:31029673e63206171af433a393c3cb412e78a0d055d690496802c50db0f8f8f1` |
| semantic plan hash | `sha256:03ebf0c66d14162577017226dc3661b8315deefef95a2677b98e6a3513086076` |
| 本地审阅包 hash | `c711a1514018d54d3ad700d18fb47b6843f362e3f4c64286ef6c151821bcad35` |
| 拟接受 business key | `phase5c-hf-diagnostic-preparation-v1` |

完整意图与待发送命令字段见 [phase5c-diagnostic-preparation-review-request.json](phase5c-diagnostic-preparation-review-request.json)。其中 HumanConfirmation 请求是**待决定的提议**，`confirmation_record_id=null`；未发送、未伪造 Human 来源。接受后复核 preview 原样，创建一个 scope=work_order_admission 的 HumanConfirmation，精确覆盖 Cycle、preview hash 和 source hash，再以同一 business key 接受 `prepare_only`。响应丢失先读回 owner，已完成效果只恢复，不重建。

本次拟授权到：同一候选三开关本地写入窗口、原生确认/准备/资产/readiness/WorkOrder 落地、决定性重启/精确重放、恢复原配置与历史读取。**不启用 HF 能力或后台，不 drain relay，不发行 envelope，不提交/取消 HF Job，不调用应用 LLM，不接受科学结论。** 若来源或图发生实质变化、门控拒绝或无法保留诊断身份，则停下报告，不自动改写已接受设计。

HF 累计 **$3** / 应用 LLM 累计 **$1**、此前 reported **$0.00908427** / held **$0.15** 均不变；当前 CPU 超时预留估算 $0.00668 不是本次实际费用或执行授权。后续真实执行前须有效 envelope、即时价格/余额/账本、覆盖新增 scope 的可恢复材料和新鲜全局 census/受控窗口。未来资产/bundle/readiness 的 exact 读取仍须实际读回；不把 materializer 保证写成已独立核验。

受限原始证据：运行根目录 `state/phase5c/diagnostic-cycle-preview-window/execution.json`、before/after 53 项读回、`preview-validation.json`、post-window census 与日志。临时配置备份已删除；运行元数据已同步恢复后的进程。两项旧基线测试限制与原 T-154/T-156 未完成验收继续有效。
