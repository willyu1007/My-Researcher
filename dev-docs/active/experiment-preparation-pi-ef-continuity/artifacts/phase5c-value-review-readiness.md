# Phase 5C 价值复评就绪与 N7 HTTP 补齐

状态：**N7 已 Human-接受；N8 首轮真实产品检查返回有界复评，价值评估未通过，尚无 ValueAssessment/TopicPackage/promotion**。最小 HTTP 桥已完成离线验收并提交：实现 `820d228d`，兼容性收口 `adcdb4b5`；新唯一候选 `adcdb4b5512feab8d160bf36c135fba7b6bda4d1`，基于 `ffb4d4b4`。named-local 已获授权切换到 `adcdb4b5` 并通过关闭能力的启动/重启/历史读取。真实 N7 readmission 的一次请求在来源质量门 422 拒绝；N8 复评未执行。

## 当前结果

- 原生 N8 attempt：`t154-agnews-n8-cccfde2a-7b24-4209-a187-af8bd35fa207`。返回 `semantic_non_pass` / `loopback`，代码为 `N8_VALUE_BORDERLINE_DEBATE_TRIGGER`、`N8_DIMENSION_CONFLICT_DEBATE_TRIGGER`。
- 当前 Codex 单作者主观评分为 61.1111，confidence 0.65；九维等权均值减 5 分风险项。原创性 5、战略贴合 95，真实执行可行性 60。分数用于产品内有边界的准备判断，不是经验测量或独立评审结论；没有提高分数来绕开复评。
- 解释保持为：固定设置的项目测量与可恢复数字链有工程价值；LoRA 已知，不宣称算法创新或论文发表价值已经成立。真实材料挂载、上传、运行时限、恢复与科学结果仍未知。
- 反馈 artifact：`artifact_ref_766882ff-e6d5-4a4b-82a0-9b7b31cbac5a`，hash `fe901a9799c25856ae5960e3e7311ecd1b8fd7474b4ab84aaa4659bf7f0fbed6`。原 N7 接受保持有效；下一步是原生 N7 feedback readmission，再执行 N8 bounded reassessment，不能直接到 N9。
- 第一次 N8 HTTP 请求缺少 runtime context projection，400 发生在任何 N8 attempt 前。按原 N7 trace 找到实际 projection `artifact_ref_a06e3dbe-2e53-4de7-ac81-b8039d21cf4f`，hash `ad9c30bcdaea070eaa38f81ade4472b82496cccebdf3f9f1a4ae8788dab2e0fe` 后补齐，未伪造 projection。随后只有一次实际 N8 attempt。

## 已查明的入口和费用边界

1. 现有 coordinator 可以用 `codex_assisted` 四角色输出执行 N8 bounded reassessment；内容仍应如实标记当前 Codex 单作者，不声称独立审阅。
2. N7 复评准入需要 `n7_n8_debate_admission_review` support。现有 runtime 能生成经过验证的 Codex-assisted support，但部署版 HTTP 的该支持入口只接通 `execution_spec=codex_cli`。coordinator 的裸 `draft_payload` 被记录为 `fixture_replay`，不能用于 product 模式；不采用 acceptance 模式或手造审计对象绕过它。
3. named-local 原配置已包含 Codex home/model；auth mode 为 ChatGPT，未发现 API-key 路由凭据。本轮只做了 auth/config 元数据和官方 `account/rateLimits/read` 读取，**没有启动模型 turn**。
4. 账户读取返回普通额度已满、`ordinaryUsageAllowed=false`，有 credits 及一次可用免费重置。未使用重置，也未把 credit 单位转换或宣称为美元。现有信息不能证明额外 CLI turns 落在本次 LLM $1 内，因此尚未调用。官方 [App Server 账户/额度接口](https://learn.chatgpt.com/docs/app-server#auth-endpoints) 说明这些只读字段和重置的独立消费动作；登录类型不能替代费用资格。
5. `runtime.env` SHA-256 仍为 `4c211f0f4e5c2d0ce147b4129854975a7727a8040dce628d100d7a20a4f6072c`。HF $3 / LLM $1 未扩大；已有应用侧 LLM 报告 $0.00908427、来源保守预留 $0.15 均保持。无真实 HF Job、ResultAnalysis、CLI model turn、部署或开关变化。

## 已确认的最小补齐

扩展已有 `/topic-selection/v1b/workflow-harness/nodes/{nodeId}/codex-assisted-invocations`，只加入 **N7 的 `n7_n8_debate_admission_review`** 支持变体，不泛化其他支持槽。

- 请求继续携带冻结 N6/N8 feedback lineage 和当前 Codex 的结构化准入建议；服务器固定 product / codex_assisted，并调用既有 N7 support runtime 生成真实审计与 provenance，再进入原 harness 的 feedback readmission。
- 不新增研究状态机、Human 决定、模型路由、Prompt、数据库迁移、UI 或新费用来源；不将任意 artifact 直接升格为 runtime_verified。
- 保留完整冻结输入/响应身份、精确重放与冲突拒绝。响应丢失后只能恢复同一次已完成效果；不能创建第二份 readmission 来规避回执。
- 配对 shared/HTTP/OpenAPI 类型和现有调用约束。补齐后离线验证、提交并重新固定唯一候选；旧 `ffb4d4b4` 的适用证据逐项核对。named-local 的新候选部署确认仍归 T-154，T-156 消费原结果。
- 随后通过现有 coordinator 的 N8 bounded `codex_assisted` 四角色链完成真实内容复评，保留低原创性、费用/执行风险与真实评分。新包、promotion、PI 设计及结果依旧经过原 Human 门。

## 验收标准

| 项目 | 必须证明 |
|---|---|
| 真实产品来源 | API→既有 N7 runtime→harness 的 support 为 product / codex_assisted / runtime_verified；无需 CLI 或 gateway 请求，不允许 fixture/伪造 provenance。 |
| 冻结 lineage | 精确 N8 feedback、原候选/合同与 handoff；hash/owner 漂移及错误 support 槽在产生新的业务效果前拒绝。 |
| 恢复 | 精确重放复用原 readmission；同 attempt 改内容冲突；丢响应后不重做已完成效果。 |
| 接受与风险 | 原 N7 问题/合同未实质变化时保留原 Human 接受；原 challenge refs 与复评触发原因不丢失，不补写 promotion/PI 接受。 |
| 范围与费用 | 聚焦 HTTP/native 持久化用例、相关类型/契约检查通过；无新迁移、配置/Prompt、UI、真实 HF/LLM 请求。离线通过后提交/重定候选，保持累计上限。 |

若选择继续原 CLI 路线，应先单独明确可用普通额度、重置是否使用，以及 credits 消耗是否属于本次 $1 和如何限额；当前未作这项授权或费用资格。两条路线都不能把 N8 的有界复评改成自动通过。

## 离线收口与下一步

- 只有原五个文件变化；无 UI、迁移、生产 Prompt/模型路由、开关和费用源变化。N7 runtime 深核验原反馈、候选/合同、问题、范围证据与原接受风险，拒绝跨 owner 或已漂移来源；支持回执本身不能绕过这些门。
- 聚焦 HTTP 用例在内存与全 86 迁移的 PostgreSQL 17.7 一次性数据库均通过。覆盖 N4 兼容、N7/N8 product provenance、重建 app/client、并发精确重放零新效果、同 attempt 改响应/输入拒绝、非法槽/模式拒绝、原 N7 接受/风险不变；数据库写入故障证明中断后来源漂移拒绝、还原后同 Attempt 恢复。一次性数据库标记核对后已删除。
- 后端类型检查通过；原 harness 单元 15 pass / 2 conditional skip；独立代码审查修复了 saved-support 来源漂移与风险保留问题，最终无未解决发现。四角色研究内容仍是当前 Codex 单作者，代码审查不构成独立科学评审。
- 恢复限度：已完成精确回执可直接重放；尚未完成需重查来源；若 protected commit claim 已写、最终 trace 尚缺，保留原检查边界，不保证自动重试且不盲目补发。
- 下一步先资格化候选的 capability-off 配对运行，再从原 `artifact_ref_766882ff…` 进行 N7 readmission 和原 N8 bounded 四角色链。保留 61.1111/confidence 0.65、原创性 5 与全部原触发原因；不得把受控测试算作真实复评。预算和既有 Human 门不变。

## 已准备但未发送的真实复评材料

N7 request 与 N8 四角色输出保存在既有私有 `state/phase5c` 回执目录，均为 `not_sent`，不是研究权威。N7 logical attempt 为 `t154-agnews-n7-readmission-47c90528-0292-4efd-b67e-8857e9f804c4`；原反馈完整 record hash 已与原生 JS canonicalization 核对。N7 support 与三份 assessment 通过既有 shared schema 校验。四角色依次为 assessor draft / value critic / assessor repair / synthesizer final，当前 Codex 单作者。

批评与修复针对五件事：工程贴合不能替代新颖性；准备建议不能替代真实执行就绪；三篇来源不能证明实际结果/完整近邻/权利；替代解释和单 seed 限制仍在；四角色不等于独立审阅。修复仅收窄表述、明确未过的门，保留所有维度分、总分 61.1111/confidence 0.65、原创性 5、两条原风险与未知结果。真实来源/执行风险仍开放，不因措辞修复标成已解决。只有 N7 原生 readmission 成功且返回合同/准入上下文核对后，才可发送 N8 `max_steps=1` 请求；不顺带推进 N9/promotion。

真实 N8 暂未执行。用户随后明确批准新候选 capability-off 切换；backend/launcher 已按该授权更新，runtime.env 未变。N7 的冻结请求已发送一次，422 QUALITY_NOT_ACTIVE；原工作流/N7 接受不变，N8 请求仍 not_sent。补齐期间禁部署和后续单独授权切换是两个已分别核对的单元。

## 实际来源质量阻塞

候选 `adcdb4b5` 的原 N7 context resolver 对 `evidence_unit_8b5c21ef…` 所属 `LIT-2514` 返回 `QUALITY_NOT_ACTIVE`。N7 logical attempt `t154-agnews-n7-readmission-47c90528-0292-4efd-b67e-8857e9f804c4` 的 API 回执为 422；N7 attempt count 仍 2、N8 仍 1，原生工作流投影完全不变。它没有消费新的完成效果；不得为绕过失败另建尝试或跳到 N8。

三篇的七个处理阶段都为 SUCCEEDED。当前公开的单文献 metadata/content-processing 读取不包含质量 assessment；现有人工激活仅挂在 `/topics/{topicId}/literature-activation`，`active` 会写全局 `manual_review/high_confidence`，缺分数时默认 100。产品中的四个采集 Topic 均不属于本 AG News 研究线；没有创建或借用它们。第一篇未激活是实测，其余两篇的独立质量状态尚未逐项公开回读，不能仅据处理成功推定。合法的质量审阅恢复路线须另行对齐，不能改掉原门或将景观接受冒充质量激活。
