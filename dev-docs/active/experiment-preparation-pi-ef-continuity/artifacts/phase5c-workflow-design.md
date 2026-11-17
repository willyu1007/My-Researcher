# EF → PI 完整工作流设计

状态：用户已于 2026-11-16 确认的流程组织方案。沿用已确认的原生 API/领域服务/回执路线；不新增编排引擎或业务状态库。本文件保存已确认的流程组织设计，当前任务状态、阶段和验收分别由 T-156/T-154 主体文档持有。设计确认不替代具体研究接受或费用边界；用户随后已授权本任务机械闭环，范围内的核对、恢复、受控窗口和必要修复持续执行，不逐节点重问。未知科学结论仍独立审阅。

## 目标与边界

让一条研究线从已审阅问题稳定进入可执行实验，再将合格结果交回 PI，最终交付能逐数字回溯的固定写作材料。主要目标是可重复使用的 EF 工作流；科学方向如实记录，准确率提升不作为工程通过条件。

沿用既有设计：PI 持有研究意图与研究决定，EF 持有协议、真实执行和科学验证；产品持久化 owner 是唯一业务权威。机械步骤由操作方调用现有 API/调度器完成；Human 决定的对象、内容和范围独立绑定。不做 UI、通用实验平台、超参搜索、新科学方法或生产代码全量审计。

本轮固定载荷仍为 Qwen2.5-0.5B-Instruct / AG News train 2,000、test 1,000 / seed 42，未作本地适配 Instruct 对比规定 LoRA r8；完整科学合格两格的差值按 ±20,000 ppm 分类。HF 累计 $3 / 应用侧 LLM 累计 $1，既往 usage/reserve 计入核对，不重新获得一份额度。未来其他研究线复用流程，重新冻结其设计、材料及授权。

## 整体顺序与退出条件

| 阶段 | 进入条件 | 自动/机械工作 | 退出证据与判断 | 归属 |
|---|---|---|---|---|
| 1. 研究起点 | 来源可审阅 | 组织精确来源、Need/切片/N7、promotion 和 PI 框架材料；读取各 owner 和门控 | 各项必要 Human 决定已绑定正确内容/版本；未接受、不合格或过时则保留阻塞 | T-156；原来源与 PI owner |
| 2. 冻结 preparation | 已接受 Cycle/assertion，具体设计草案具备 | 在本地准备模式生成只读 preview，冻结数据/模型/代码 commit、镜像、依赖、checksum、协议和两格语义图 | 精确 preview/source/template/plan hash、资源/失败边界和限制可审阅；Human 接受后才允许物化 | T-156 |
| 3. 原生准备落地 | 精确 preparation 已接受，本地写入窗口已授权 | 创建/复用原生资产、版本、结构 readiness、ExecutionBundle、两格 WorkOrder 和 receipt；接续同一业务 key | 真实 ID 与接受图匹配；receipt/confirmation/preparation_binding 连通；来源漂移或部分失败保留原 receipt | T-156 |
| 4. 真实执行就绪 | 已接受准备，尚未提交付费工作 | 固定候选/契约/86 项迁移配对；备份当前研究数据、外部资产、配置并有界恢复；核对凭据引用、材料、当前价格、全局队列；核定 $3 envelope | 当前源可恢复；运行/全局 drain 范围、价格与额度可证明；执行窗口操作获授权 | T-154；不能用旧 82 项迁移备份替代当前源备份 |
| 5. HF 诊断 | 就绪通过，诊断设计/WorkOrder 与费用范围具备 | 每轮固定两次 CPU Attempt：一次私有代码→writer 上传→精确读取，一次鉴权取消；每次 ≤1,200 秒。首轮兼容缺陷保留失败证据，最多一轮固定软件复验 | 原生 Job/Attempt 身份、code commit、输出 commit/path/hash、取消及账本可核对；诊断输出不冒充科学结果 | T-154 |
| 6. 固定两格实测 | 诊断通过，科学 WorkOrder/Run 与额度有效 | 通过受控调度提交两格 T4，每格 ≤3,600 秒、最多一次 Attempt；发现已有 Job 后复用，按原 Job 收集 | 真实 Job → 封存输出 → 科学结果/整批验证；合格两格才产生比较事实。失败/不完整不作效果判断 | T-154；仅一条科学 Run，供两任务共同消费 |
| 7. EF → PI 收口 | 符合原 Gateway 的证据具备 | 原验证/事件/Trust Gateway 产生 REU；冻结实际 ResultAnalysis 输入，核对原生输出上限 8,192、当前报价及 LLM 剩余额度，再显式发送一次 | 实际响应/usage/费用与 invocation receipt 可追溯；解释为提案，Human 决定后按原生 Closure/Packet 路径收口 | T-156；T-154 消费适用的 Claim/Dossier 结果 |
| 8. 写作与验收交付 | 原生解释/Closure/Claim/Dossier 的必要决定具备 | 固定 WritingEntryPacket、数字表/CSV、来源索引；验证重放/重启读取；处理完在途工作后恢复静止 | 每个数字可反查设计/协议/输出/取数规则；工程结论与科学结论分别记录；原任务验收分别关闭 | T-156 固定交付；T-154 原 provider/Claim-Dossier 验收归属不变 |

CPU 诊断使用独立、轻量、已冻结的载荷，不把完整科学训练提交到 CPU；诊断设计尚不具备时停在准备。

阶段可以返回明确阻塞，不以继续命令代替缺失前置。阶段 4–8 的具体运行请求在具备真实前置时冻结；本设计不预先批准诊断设计、HF envelope、后台启用或 LLM 发送。

## 三种运行模式

| 模式 | 允许效果 | 能力/后台边界 | 退出方式 |
|---|---|---|---|
| 静止读取 | 健康、历史、owner/receipt/固定交付读取 | 恢复该候选已核对的静止配置；不新增准备或外部执行。既有 cutover/历史兼容值保留 | 只有具备精确范围的操作窗口才进入下一模式 |
| 本地准备 | 已获授权的 preview，或另外获准的 preparation 本地写入 | continuity + v2 admission + asset authoring；durable PI/EF 与 committed cutover 必须已满足。后台=false，HF intake/control/authorization 及自动采集/模拟关闭 | 无论成功或部分失败，保存原生 owner/receipt，恢复原配置字节并重启；不回滚/删除已提交的研究记录 |
| 受控执行 | 已授权项目/工作量的必要 materialization、执行、收集、科学接续 | 对现有 intake、authorization、control drain、科学验证、relay、closure 等门逐项核对最小依赖。需要后台时，先完成全局 census、处理无关待执行工作并获窗口授权 | 先关闭新增 intake；有 Job 或状态歧义时保留必要的已授权控制/收集能力直至完成核对或取消。全部在途状态结清后，回到静止读取 |

**当前 drain 面向全局队列。** 不能假装有按本 Run 隔离的开关。启用前盘点 outbox、provider command、科学接续和文献恢复等可能被后台唤醒的工作；逐项给出其处理/暂停及恢复方式。无法隔离无关收费或写入效果时不启动窗口，不通过删库、改历史状态或新建第二套执行器绕过。

本轮精确候选现为已配对的 6770c412（T-154 bbfb9a61），静止配置 hash 仍为 4c211f0f…；原 8b47c17c 上已验证的本地三开关配置 hash 为 77e6e467…。新候选的诊断三开关只读 preview 窗口已另获授权并通过（T-154 30ef6c6c），原生 preview 916d8225 / source 4e5a3d9c 重启相同，原配置及 53 项读取恢复；具体 preparation c711a151 的本地写入窗口尚待独立接受。更换候选或扩大能力范围需要自己的配对/授权依据。运行模式是本流程的操作分类，不新增产品持久化状态。

## Human 怎样参与

呈现完整审阅材料，并逐项列出本次真正需要作出的决定。采用材料集中呈现、原生决定独立绑定的方式；不新增“一次同意全部后续节点”的产品入口。

| 边界 | Human 作出的决定 | 自动化负责的事 |
|---|---|---|
| 研究语义 | 具体来源/Need/切片/N7/promotion/PI 设计等原门要求的判断；已有精确且仍有效的接受继续复用 | 整理证据、显示反向压力、核对内容与 hash；不把新内容绑到旧接受 |
| 操作与费用 | 明确候选/目标/本地写入或外部效果、工作量、预算与受控窗口；没有新范围变化时不逐个命令重复询问 | 把完整依赖、凭据准备、恢复、队列和价格检查做完，再提交一份具体可执行范围 |
| 解释与结论 | 明确接受的解释、Closure 选项、Claim 强度及既有强主张/导出等所需决定 | 提供事实、数字来源、禁止过度声明与原生候选；不从模型输出或工程通过推断科学支持 |

本次流程设计与执行授权分开。确认流程结构不意味着接受当前具体 preparation 包 6a6d78d9，也不启用其本地写入、真实 HF 或 LLM。反之，接受某份具体 preparation 也不代表接受实验结论。

## 最小证据链

来源/原文与质量记录 → Need/切片/N7 → promotion/bridge → PI Motive/assertion/Cycle → preparation HumanConfirmation 与 preview/source hash → receipt/实际资产/协议/ExecutionBundle/WorkOrder → Run/Attempt/Job/费用保留 → 私有输出的精确 commit/path/hash → 科学 Result/整批 validation/比较事实 → Trust Gateway/REU → invocation/实际响应 → Human 解释选择/Closure/Packet → Claim/Dossier → 固定 WritingEntryPacket/JSON/CSV。

每一步至少保留：原生 owner ID、父引用及版本/hash、已确认范围、完成/失败事实、恢复所用业务 key 或 receipt、相应验证基线。任务 verification 与私有操作 receipt 只做证据索引；恢复时读取产品 owner，不把索引 JSON 当成第二套工作流权威。凭据只保留引用，明文不入库、不进日志或交付物。

## 失败与恢复规则

| 情况 | 恢复动作 | 禁止行为 |
|---|---|---|
| 本地准备中断/响应丢失 | 先读原 confirmation 的 consumed_by_ref/preparation receipt，再以同 key/同内容接续；确认实际资产图与接受图一致 | 新建 Cycle/confirmation 或换 key 掩盖部分成功；清空研究库后重来 |
| writer 缺失 | 恢复合法的 writer 秘密引用，接续原 Attempt；Jobs 凭据仍只承担 Jobs/私有代码读取用途 | 用 Jobs token 代替 writer、打印 token、重复创建 Attempt/付费 Job |
| HF 创建响应丢失 | 原 Attempt 的创建栅栏及 labels 发现/对账，身份和账本明确后接续 | 盲目再次 POST create，或释放仍可能有 Job 的费用保留 |
| 上传/收集失败 | 对同一 Job/Run 从私有 Dataset 的精确 commit/path/hash 恢复收集与科学派生 | 读取漂移的 latest、手填指标，或用 CPU 诊断输出替代科学两格 |
| 来源/协议/head 漂移 | 保留旧接受/旧输出的历史身份，阻止新消费；实质变化准备新的精确审阅 | 静默替换来源、重绑定旧 Human 决定、覆盖历史数值 |
| LLM 发送结果歧义 | 使用原 invocation receipt；已持久化响应只恢复本地步骤，发送结果未知则停止并核对 | 自动重发、隐式换 HTTP 客户端重试、假定未计费 |
| 在途执行时中断/超预算风险 | 停新增提交，读取原 Job/Attempt 与预算状态，按已授权边界收集/取消并收口 | 为恢复追求更好效果而追加运行，或关闭所有控制后遗弃在途 Job |

## 最小验收集合

| 检查 | 环境与证据资格 | owner / 现有验收项 |
|---|---|---|
| 部署、恢复与历史 | named-local 配对、当前源备份/有界恢复、能力关闭后的历史/拒绝契约 | T-154 `named-local-backup-restore`；既有部署结果按候选适用性消费 |
| 准备、重放与精确绑定 | 实际 preparation/confirmation/资产/两格 WorkOrder/receipt；同 key 重放、决定性恢复与来源漂移拒绝 | T-156 `integrated-hf-preparation-to-writing` / `named-local-continuity-deploy-confirmation` 的准备切片 |
| 凭据与 HF 原生链 | 原失败两 CPU、单轮固定两 CPU 软件复验与一条原科学两格 T4 Run 的真实身份、收集、取消、预算拒绝 | T-154 `real-canary-acceptance` |
| 恢复与秘密保护 | 缺 writer、创建响应丢失、发送歧义和明文泄露防护复用已验证的离线故障用例；在 named-local 补决定性的真实重启/重放 | 原离线基线 + T-154/T-156 现有验收；不为每种故障重复购买 HF 作业 |
| 科学事实与 PI 接续 | 整批资格与比较事实、唯一 Gateway 路径；独立科学/工程判定、来源当前性 | T-154 原验收 + T-156 接续验收，各按自身标准消费同一条证据链 |
| 有界解释及固定写作 | 实际输入/原生输出上限/当前价格/usage；一次发送；固定数字可反查封存输出，历史交付重放不变 | T-156 `llm-acceptance-cost-bound` / `integrated-hf-preparation-to-writing` |
| 接口与材料一致 | 实际使用的 manual PI/HumanConfirmation/准备/交付入口、shared schema、API 文档及目标配置一致 | T-156 `manual-pi-api-contract-alignment`，A8 |

离线故障测试、真实 HF 证据和历史拒绝覆盖分别标明。当前关闭能力候选的62项GET前后/重启一致，包含37个HTTP200、24个预期422和1个预期409，不能写成62项成功业务读取；原科学本地准备窗口的 49 项恢复检查保持其原证据范围。科学整批资格失败时，门控可能正确工作，但完整端到端验收仍未关闭；如实记录失败及剩余项。

## 交付和判定

最终保留三类交付：工程验收结论与恢复证据索引；受限科学结论（支持/反驳/不确定或未合格/失败）；固定写作包及数字来源表。完整、合格且可追溯的负/不确定结果可满足工程链路标准；缺失资格或固定交付不能用“训练效果不重要”豁免。

## 当前交付与复用

八阶段真实链路已完成。原科学 Run 0d908e99 的两格首次 Attempt 成功、收集、source-bound Result、整批验证和合格证据回流；随后一次原生 ResultAnalysis、独立接受410e9cac、Closure、tentative Claim、ready Dossier 与固定 WritingEntryPacket 完成。准确率提升不是工程通过条件，首轮 CPU 失败和诊断取消历史保留。

固定写作包 dc4df17d / delivery hash19ff6df5 的三行分别为 38.6000%、90.5000%、差值51.9000个百分点。数字来自封存 observation 与已验证比较事实；接受 preview、协议、Run/Cell、Result/source 内容 hash 和生成规则逐项可追溯。原生 locator 为 result-manifest hash，不声称包含原 HF 下载 URL。五条模型 warning、空 assertion refs、false failure-accounting、partial/rights UNKNOWN/污染不明和单 seed 限制保持。

当前 named-local 候选edb71bee 已恢复静止，后台及本轮能力关闭。质量修复保证关闭后续科学验证入口时仍封存收集来源；模板清理不改变语义图或hash。独立重启后62项状态/内容相同（37×200、24×422、1×409），固定包/JSON/CSV及 completed replay 不新增调用。最终备份包含付费结果至交付；原119表有界恢复与9项原生读取仍适用，owned shadow 已移除。候选 backend suite506项：427通过、79条件跳过、0失败；main backend608项：536通过、72条件跳过、0失败，原生PostgreSQL64/64（含写作12/12）、workspace类型及复核通过。

全部六个 HF Job/预算 reservation 终结，HF账本累计$0.110192、active=0；一次解释reported$0.055436，含旧embedding累计应用LLM reported$0.06452027，另保留$0.15，未增加本次$3/$1上限。费用不是平台最终账单。

T-154 原 provider/Claim-Dossier 与 T-156 接续/写作/自身部署验收均已关闭。新研究线复用同一顺序，重新冻结其来源、设计、preparation与费用；UI及普通模型驱动的完整研究准备未在本次验收。具体身份、限制及恢复证据见主体 verification 和 [固定写作验收](phase5c-fixed-writing-acceptance.md)，恢复仍读取原生 owner，不能将本页当成业务状态库。
