# Phase 5C 固定工程验收的 conditional promotion 审阅

状态：**用户已精确接受 conditional promotion 与五组归属；N4 201 及决定/条件/checkpoint 读回通过。** 本页保存本次具体内容、条件归属及精确冻结身份；任务状态和验收仍由主体文件持有。后端已切换至 `8b47c17c`，启动/重启/历史读取和原 N8→N9 恢复通过。

## 本次请求接受的内容

已接受 `promote_with_conditions`：允许该固定 AG News 工程验收题进入 PaperProject bridge 与 PI 研究准备。**目标是稳定、可恢复、可追溯的 EF→PI 工作流；准确率提升不是工程通过条件。** 当前没有真实训练结果。

测试载荷仍是固定 Qwen2.5-0.5B-Instruct / AG News 2,000 train、1,000 test / seed 42，未作本地适配 Instruct 对比规定 LoRA r8。整批科学资格和工程稳定性分别判定；仅完整合格两格才按差值 ±20,000 ppm 给出科学方向。合格负/不确定结果和技术失败、取消、不合格结果均如实保留，不为正向效果额外付费。

这次只决定带条件进入 bridge/PI 准备。PI 设计、精确 preparation、科学解释与结论仍各自审阅；能力/后台启用、真实 HF 和 LLM 发送仍受其既有前置及费用边界约束，本次不执行。HF 累计 $3 / 应用侧 LLM 累计 $1 不变。

## 五组精确条件与归属

已确认五组均由**当前用户（既有 actor `human:current-user`）作为 Human 接受及例外决定的责任人**。机械核对由 Codex 在原 T-154/T-156 任务边界执行；不要求用户手工完成所有检查，不转移 T-154 原验收 owner。用户明确“接受带条件 promotion 与五组归属”，该 owner/conditions 已记录为实际 Human 决定。

| 条件 | 精确 refs 数 | 必须保留的要求 / 机械执行归属 |
|---|---:|---|
| `live_prerequisites` | 5 | 首次 HF 前：当前源 DB/外部资产/配置备份与有界恢复读取、固定材料/价格、具体项目 $3 envelope、已接受 PI/preparation；开启任何全局 drain 前重新盘点其他队列，限定执行窗口。保存 Attempt/Job 身份、重启/取消/收集/结算证据，失败/歧义不自动重付费。T-154 负责原执行与恢复；T-156 提供已接受准备。 |
| `scientific_limits` | 10 | PI 设计接受前冻结同一两格设置、评分和 ±20,000 ppm；不加格/调参。科学解释和固定数字交付前核对完整科学资格、精确 Dataset commit/path/hash 与取数规则。保留目标矩阵/任务依赖、标签解析、instruction 能力与污染不明。T-156 执行，消费 T-154 合格运行证据。 |
| `bounded_project_value` | 7 | 仅一个预选工程框架、项目自己的测量/证据缺口。已知 LoRA/model/data，originality 5、有限科学重要性和近邻覆盖 partial 不变。不声称新算法、领域空白、唯一最佳机会或论文录用价值。若正向效果被改成工程通过条件或主张扩张，缩小；不能恢复一致则走原生 loopback。T-156。 |
| `source_coverage_rights` | 1 | 三篇六段只支持已审阅的 method/data/model 与反向压力；质量与 literal 校验不授予分发权。复用/分发前核对版本、范围与权利，rights UNKNOWN、近期及近重复覆盖 partial、污染不明保留；Qwen 截断段不作依据，不静默换源。T-156。 |
| `evidence_and_review_authority` | 4 | 四角色为当前 Codex 顺序撰写，不是独立评审；分数是主观序数估计。N7、N8/N9 和精度修复不替代后续 Human/科学接受。合格 EF 结果后、唯一 ResultAnalysis 发送前，冻结实际输入，按当前报价/剩余金额资格核对累计 LLM ≤$1，原生输出 8192；歧义不重发。T-156。 |

五组恰好覆盖 **25 项冻结 RiskFinding + 2 条已接受反向证据**，每个 ref 只属一组，组和 required_action 使用相同完整 refs；memory/recheck refs 均为 0。early checks 是已接受的未来义务，不是已经完成的证据。任何组都未将真实执行风险标成已解决。完整原生 condition_candidates 与已写入 conditions 保存在下列私有冻结回执。

不作新颖性、泛化、多 seed 稳健性、显著性、full-finetuning 等价、无污染预训练、吞吐/延迟或性价比结论。

## 已完成的准入与限制

- 新源已接受 map→Need→slice→N7 不变；新 N8 total_score 61.1111 / confidence 0.65 / originality 5 保持。8b47c17c 修复仅恢复原有 payload 精度，原 N8 authority hash 原样通过 N9；没有重跑 N8或改分。
- N9/N10/N11 admitted_with_warnings，v1b complete。完成后继续一次返回 0 steps、run_complete，owner state 完全相同；不把这项本地恢复当作真实 HF at-most-once 证明。
- N2 四角色有界支持和 N3 原生检查均通过：gate=ready_for_human_decision、promote_allowed=true、硬 blocker=[]，mini-check=warning；风险仍在。初稿 C3 把“支持材料须绑定执行前置”写成 accepted_as_risk；只读 N4 合同核对发现该状态要求精确已接受风险映射。新逻辑支持尝试修正为“措辞/行动归属已修复，真实风险未验证”，不改 27 refs/五组条件或科学内容；旧支持与 gate 留历史，无 Human 决定。当前精确新稿才是本次接受对象。
- 两轮支持角色共 8 份均为当前 Codex 顺序准备，原生运行保存 support_only/codex_assisted 审计；没有独立科学评审或真实 HF/LLM 请求。此前 reported LLM $0.00908427、held $0.15 reserve 保留，不是本次新费用。
- 当前原生 promotion checkpoint 会在 N4 接受入口按精确条件物化并检查；该准备单元当时未创建 promotion checkpoint/decision、bridge 或 PI 项目；随后精确接受的实际结果见下。N3 允许提交 Human 不保证后续门已经通过；如源/条件漂移或原生拒绝，保留拒绝并按 owner 恢复，不绕门。

## 精确冻结身份

| 对象 | 身份 |
|---|---|
| candidate | `8b47c17c6273042a32456cbae6a6bb2084c94494` |
| TitleCard | `title_card_a2d5cbd3-7b73-4fa1-8853-14941bc49cf1` |
| TopicPackage | `topic_package_54e9465a-ea12-4bcd-9f3e-e155b184e0a6` / v1 |
| PromotionInputSnapshot | `promotion_input_snapshot_e9888cef-f785-4830-94e1-59a061c6f632` |
| native snapshot hash | `1296f782979327f0107cfe3553071375d37eb73bcaa2b18b55f2b494f53f46af` |
| 当前 support | `promotion_decision_support_00cbaf27-1390-43a7-b9b7-a66eaa04974f` |
| 当前 dossier | `promotion_dossier_8a23009b-75d8-4004-86cd-acb350f0733f` |
| 当前 gate | `promotion_gate_check_8e3abfa2-a9c9-480a-b8e3-4cea0da212fa` |
| 本地审阅包 hash（不是原生 checkpoint hash） | `f373f045f5595f98fc4e2b7cd6a5e5e719662b49853a5abef1351ebae7056a45` |
| 实际 N4 请求 hash（已发送） | `1d0ff0d1f4a1f14f64cbb1384d209b359f01e54b05b6d7bdb8d9cbed931801b3` |

私有 `state/phase5c/source-rebind-promotion-human-prepared.json` 保存本包、已接受的精确 N4 正文及完整五组 refs/owner/early-check/stop/reopen 条件；`source-rebind-promotion-bounded-repaired-execution.json` 保存实际支持、dossier、N3 结果与原生四角色身份。首次支持和原稿、N9 故障尝试均保留。

实际用户决定：“接受带条件 promotion 与五组归属”。请求 hash 1d0ff0d1… 单次发送返回 201，Human `human_promotion_decision_194a6817-42b9-4420-b36b-9e69ef2d35f3`，PromotionDecision `promotion_decision_fde233eb-16e6-4036-a924-6387f860ec8d`，bridge_eligible=true。原生 checkpoint `research_checkpoint_3078d3e8-91ee-4e80-aa34-c0b8bd8d2ab3` decided；snapshot 1296f782、packet `05139f705bb9666846080190f6baa4b6e2ef349cffc59e47ee375ebb4b2a8782`，policy eligible、issues=[]。五组条件/owner/全部 27 refs 原样读回。

Bridge `paper_project_bridge_39229a2e-1dcb-4249-849a-0f3d03ecf9f3` 与 topic handoff 创建 PaperProject P512 / PI `implementation_project_d075de1a-b2b9-42e9-8558-40369facf08a`。对已完成 promotion/bridge/topic handoff 的精确重放返回原决定、bridge、project/intake 身份；scope 内仍各一项。实际证据为 source-rebind-promotion-human-confirmation.json、source-rebind-pi-preparation.json 和 source-rebind-promotion-bridge-replay.json；后续准备不继承科学设计接受，见 phase5c-pi-cycle-human-review.md。
