# Phase 5C PI ValidationCycle 问题与评价框架审阅

状态：**用户已明确接受本包，原 Cycle admission 返回 HTTP 200；读回 admitted / not_started / human_confirmed / confirmed_by=human。** 本页保存审阅内容与冻结身份，任务状态与验收仍由主体文件持有。候选 `8b47c17c`，未启用能力/后台，未调用真实 HF/LLM。

## 本次接受边界

本次已接受 PI 的这一条固定 ValidationCycle 问题、目标断言和评价/停止框架，随后仅将 **已有 Cycle** 准入并准备具体两单元设计及 preparation preview。**主要目标是稳定 EF→PI 工作流；训练提升不是工程通过条件。** 这次不接受实验结论，也不把模板/资产/执行预算或真实运行前置当作已经合格。

已记录的 conditional promotion 和五组 Human 归属继续约束这条 PI 线。本次是明确的设计框架接受，不能从此前 promotion 或技术准入推断。具体执行设计/材料/输出/预算的 preparation preview 及其 Human 确认仍在下一边界；不按此包直接提交 HF 或发送 LLM。

## 原生准备对象及其意义

| 对象 | 当前事实 | 不能据此推断 |
|---|---|---|
| PaperProject / PI | `P512`，新 PI 项目 `d075de1a`，来自本次已接受 promotion/bridge | 历史 SciFact 对象或结果不属于本线 |
| CoreMotive `bb974e5b` | 当前 Codex 通过已有人工写入口准备，`created_by=llm`；首个 primary 的技术准入按既有 `not_required` 政策通过，完整 trace，成熟度 L0 | 没有伪造 runtime/provider 产物；不是 Human 设计接受或科学支持 |
| Evidence Board `97465d20` | 六个未变的 machine_checked 来源单元绑定，两个已接受反向证据保留；planning readiness=evidence_ready，support=partial | 不代表实际测量、恢复/去重已通过，不把 partial 写成实验支持 |
| ValidationCycle `601dd438` | 准入前 proposed/not_started；精确接受后 admitted/not_started/human_confirmed，原 assertion/frame/criteria/budget/input 不变，trace complete | 不代表具体 preparation 或科学结论接受；无本轮 WorkOrder/Run/Job |

三条 MotiveAssertion 均 `untested`：

1. **核心：有界可回答性**——完整合格的固定两格能够测出 exact-match accuracy 差值并分类，不预设改善；真实两格能否合格仍待验收。本 Cycle 只以这条为 `assertions_under_test`。
2. **支撑：主张限制**——一组固定对比和三篇来源不能隔离所有机制，不能支撑新颖性、泛化、多 seed 或显著性结论。
3. **诊断：工作流边界**——Attempt/Job 身份、精确收集、科学资格与 EF→PI 数字追溯须分别证明；真实恢复与去重仍由 T-154/T-156 的工程验收项负责，不能用 accuracy 代替。该诊断断言没有伪造经验支持。

## 具体问题与评价

固定 **Qwen2.5-0.5B-Instruct / AG News 2,000 train、1,000 test / seed 42**，比较同一模型的未作本地适配 Instruct 与规定 LoRA r8。使用同一固定测试样本、提示、生成式标签解析及 exact-match 评分规则。LoRA−基线差值分类仍为 ≥+20,000 ppm 支持协议方向、≤−20,000 ppm 反驳，其余不确定；它不是显著性检验。

核心问题：这套规定两格是否能够产出**完整科学合格、来源精确、可回流 PI 的带符号数值证据**？科学方向和工程验收分别判断，正向改善不作通过前提。

| 情况 | 必须记录的决定 |
|---|---|
| 两格真实、完整，整批科学验证合格且数字可追溯 | 记录精确数值、差值和类别；工程授权/恢复/去重/交付要求单独核对。合格负或不确定不触发追求改善的训练 |
| 单元、来源、版本、selector、协议、指标或整批资格缺失/漂移/失败 | 保留失败、取消、未合格/未完整的实际状态，不给出带符号效果结论；只恢复原合法 owner，不自动重付费 |
| 合格差值在阈值内 | 如实记录科学不确定；若资格本身未知，写明资格问题，不能升级成“合格的近零效果” |
| 新材料/权利/设计变化、过度声明或超预算/时限 | 按既有上游/owner 路径停下重审，不静默换源、不扩格/调参、不歧义重发 |

预计信息增益 `medium` 是本线补齐缺失实测和数字来源的规划判断，不是独立评分或对效果的保证。没有自动付费重试（retry_budget=0）。

## 前置、预算与限制

- 真实执行前必须仍满足五组已接受条件：具体 PI/preparation 接受、当前源 DB/外部资产/配置备份与有界恢复、固定 HF 材料与实时价格、具体项目 envelope、受控全局 drain。此 Cycle 预算文本不是实际授权账本。
- 原范围为两个科学单元各 ≤3,600 秒；原有独立诊断范围只有在其具体前置满足时才可执行，不增加科学单元/种子/调参或为正向效果重付费。
- HF 累计 **$3**、应用侧 LLM 累计 **$1** 不变；此前 reported $0.00908427 与 held $0.15 reserve 保留。合格 EF 结果后才冻结实际 ResultAnalysis 输入、核对当前报价/剩余额度与原生输出 8,192，并保留一次发送/歧义不重发。
- 高执行风险、目标矩阵启发式、数据/任务依赖、标签解析、instruction 能力和污染不明仍在；三篇/一个预选框架、partial 近邻覆盖、rights UNKNOWN 不变。不作新颖性、泛化、多 seed、显著性、full-finetuning 等价或吞吐/延迟/性价比结论。
- 本轮走已有人工 PI 写入口，内容由当前 Codex 准备；没有调用普通 CoreMotive/EvidenceBoard/ValidationPlanning 的 provider 编排链，未资格验证该自动化。它们会触发 LLM 的便捷 handoff 没有被调用；没有伪造 runtime artifact、独立评审或 Human 身份。

## 精确冻结身份及恢复

| 对象 | 身份 |
|---|---|
| ImplementationProject | `implementation_project_d075de1a-b2b9-42e9-8558-40369facf08a` |
| CoreMotiveVersion | `core_motive_version_bb974e5b-dc2d-48a0-876b-f4958100ba21` |
| 核心 assertion | `motive_assertion_d467eb5a-6153-4917-a142-0046d1fe4bc6` |
| Evidence Board | `motive_evidence_board_version_97465d20-3395-4c56-981d-603c6f3969fa` |
| ValidationCycle | `validation_cycle_601dd438-2cc6-45bd-8340-3b333cec0cb9` |
| native input snapshot | `validation_input_snapshot_8b1ca230-6cab-47c2-aae4-785f362ca468` |
| native input snapshot hash | `5233a6890edb4482634f899706dc6b791e3d71a35ba02379ceb27680fc6e4086` |
| 准入前 exact Cycle hash（审阅冻结） | `ff84a4aa937ff217070e9a815430b7ee274cd3e1ecd84769e0eebfae35798cb4` |
| Cycle TraceManifest | `trace_manifest_3881e3a1-7fd3-4488-906a-b302b09c4db1` |
| 本地审阅包 hash（非原生 checkpoint） | `05917cd121550d36425e71ee9bbb9ac271605ec96bf5d3af6a1d7afb1cd6f97f` |
| 已发送一次并读回的 admission 请求 hash | `7bdf623b0c36d924b2a67edc0a4fe4cd9b8f5f0567dd87ce152876989ade2c9a` |

私有 `state/phase5c/source-rebind-pi-design-human-prepared.json` 保存完整 CoreMotive/断言/board/Cycle、来源正文绑定、拟 admission 与 hash；本地审阅包并不创建第二套产品工作流权威。规范 API 的原生对象仍为唯一业务事实。

用户精确确认后已重读原 Cycle 并发送一次 admission，读回同一对象及 confirmation_level=human_confirmed / confirmed_by=human；frame/target/criteria/context/budget/input 未变，一条 Cycle 和九条 complete trace 保留。私有 source-rebind-pi-cycle-human-confirmation.json 保存请求/响应/读回；恢复时不重发 admission、不重建 Cycle。具体提案与只读 preview 配置前置见 [phase5c-preparation-preview-review.md](phase5c-preparation-preview-review.md)，尚未接受 preparation、启用能力或发送 HF/LLM。
