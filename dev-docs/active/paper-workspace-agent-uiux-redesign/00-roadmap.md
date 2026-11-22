# Roadmap

## Scope and constraints

### In scope
- 将已提出的论文会话主界面落实为可审阅的交互方案和有界迁移路线；最终承接选题至写作，当前先做对齐。
- 论文工作区与 My-Researcher 仓库上下文；agent 会话接入、阶段/人工操作面板、辅助工具。
- t3code 复用取舍、首条客户端闭环、后续领域接入、旧界面退出与未来打包边界。

### Out of scope
- 开题和规划本身不启动生产实现、真实模型调用、付费实验、环境修改或产品分发。
- 不因 UI 重设计另造科学流程、放宽现行证据/人工/预算边界，或顺带建设完整投稿、多租户和远程托管系统。

### Constraints and dependencies
- `requirement.md` 保存恢复来源；本文件拥有当前路线和决策，`01-status.md` 拥有进度。
- 非平凡 UI 先有获认可的独立 HTML mock；展示产物放在仓库外的 Desktop/html-communication 目录。
- 当前 UI 的 consumed owner 为 `ui/styles/ui.css`；是否替换为参考外壳的样式体系须随复用路线决定，不能凭历史建议新增平行权威。
- 用户于 2026-11-22 接受修订后的 10 状态 macOS/Windows 双平台完善版 mock（`/Users/yurui/Desktop/html-communication/paper-workspace-review/index.html` Panel B，替代 2026-11-18 五状态初版作为当前界面实现基线，原初版保留在 Panel A 作历史对照），并已确认 D6 阶段与辅助工具组织；D5 复用路线与 D7 首发切片/provider/迁移与打包边界待下一步实施规划对齐。
- 桌面交互壳须同时适配 macOS 与 Windows（含无边框统一顶栏、窗口控制区隔离、跨平台快捷键与极轻细滚轴）。
- 当前研究事实从领域 API/不可变材料恢复；对话、论文文件与产品源码各有用途。
- 项目归属为 F-002 / M-001；用户于 2026-11-17 接受开题范围与该归属，不新增 Feature。

## Decision alignment

| Decision question | Options / tradeoffs | Current direction | Status | Owner / required confirmation | Closure evidence | Consequences |
|---|---|---|---|---|---|---|
| D1 主交互组织 | 模块导航为主，或论文会话为主 | 左侧论文会话，中间 agent 对话与决策流，右侧可收起悬浮框；高频文献库置顶、设置与实验底座次级入口并入左下角头像菜单，取消左下角独立工具区 | decided | 用户 | 2026-10-21 原始需求；2026-11-03 恢复方向；2026-11-22 完善版 mock 确认侧栏精简布局 | 确定主界面重设计方向与极简去品牌化结构 |
| D2 agent 可访问哪些代码与材料 | 论文工作区、产品仓库、或两者 | 两者均需：论文工作区 + My-Researcher 仓库；具体 cwd/引用/写权限另行设计 | decided | 用户 | 2026-11-03 当前会话明确选择“两者都需要” | 不能把原会话中“只给论文目录”的假设当既定需求 |
| D3 论文、会话与阶段的关系 | 多会话共享论文状态，支持分工与恢复；无需每阶段强制换会话 | 一篇论文下允许多会话，阶段属于论文，由领域状态投影；会话共享论文阶段状态 | decided | 用户 | 2026-11-17 对上一轮两项确认回复“两点都没问题”，包括该产品模型 | 左侧按论文组织会话；右侧跟随论文；切换会话不另建研究进度 |
| D4 agent 如何推进与提交产物 | 自动推进到研究判断点，或逐个动作请求发起 | 默认可整理材料、形成提案、编辑论文文件并调用已授权流程，推进到下一个需要用户作研究判断的节点；已授权范围内不重复确认，原有来源、校验和精确接受边界仍有效；输入框底栏提供推进模式切换（自动推进/仅讨论/每步确认）与停止按钮 | decided | 用户；技术接入由现行契约验证 | 2026-11-17 确认默认自动推进；2026-11-22 完善版 mock 确认输入框内联控制 | 自动化停在研究判断或超出当前授权的真实边界；不按内部机械节点反复询问 |
| D5 t3code 如何复用及放在哪里 | 整体 fork 维护面极重（t3code 为 33 包 Effect-TS / vite-plus / Rust monorepo）；本仓库内演进可复用现有 Electron+React+Vite 与 `codex-app-server` / MCP 基础设施，仅借鉴 t3code 的会话事件流与多 provider 抽象 | 推荐在本仓库 `apps/desktop` + `apps/backend` 内直接演进，不整体 fork t3code，按需借鉴其 thread/turn 状态流与 provider adapter 模式 | proposed | 用户选择路线；技术取舍由静态调研和有界验证支撑 | 确认最终代码归属、协议边界与无多余依赖 | 决定生产代码归属、工具链、样式与协议边界 |
| D6 阶段和辅助工具如何呈现 | 扁平节点过密，简单三段易漏内部管理门控；实验底座与主线进度存在正交关系 | 右侧悬浮框顶部设「进度 ｜ 实验 ｜ 材料」三正交 Tab：「进度」为 T-158 边界内三段连贯进度线（选题→论文实施→写作）配三层渐进展开（3 阶段→16 步骤→全量内部管理清单与 `人审` 门控，默认仅展开当前阶段与当前步骤）；「实验」独立成 Tab 并提供 `实验底座 ↗`；左侧取消工具区，顶部固定「新建论文 / 搜索 / 文献库(+)」，底部头像菜单集成「设置 / 外观 / 实验底座」且点击外部自动收起 | decided | 用户 | 2026-11-22 多轮 mock 对齐明确确认并指示同步任务文档 | 确定右侧悬浮框信息架构、三层进度与后端节点映射边界，以及高频工具/设置入口 |
| D7 迁移与产品化交付边界 | 一次替换风险大；按能力替换可逐步验证；可预留 macOS/Windows 打包边界或把安装包纳入交付 | 建议先选一个完整交互切片（选题人审闭环）+ 首发 provider（Codex，复用既有 `codex-app-server` 客户端），再扩展 PI/EF/写作材料；写清旧入口退出条件与双平台打包约束 | proposed | 用户 | 确认首发切片、首发 provider、旧能力退出时机和双平台打包目标 | 约束后续阶段，避免全量写作/发布工程自动扩张 |
| D8 Feature placement | 使用既有桌面能力归属 | F-002 / M-001 | decided | 用户 | 2026-11-17 对开题范围及 F-002 归属确认“两点都没问题” | 通过治理 map 命令应用既有 Feature 映射 |
| D9 界面视觉与主要布局基线 | 以 2026-11-22 10 状态双平台完善版 mock 定稿（替代 2026-11-18 五状态初版） | 接受 `/Users/yurui/Desktop/html-communication/paper-workspace-review/index.html` Panel B：去品牌化极简外壳、整窗 `100vh` 零外层滚动、贴窗最右侧 `5px` 极轻纵滚轴（无横滚轴）、可收起悬浮框与方案 A 纯状态胶囊、对话流内决策/实验审批卡与统筹 agent 折叠轨迹、10 状态覆盖、以及 macOS/Windows 双平台顶栏与快捷键适配 | decided | 用户 | 2026-11-22 确认最终修改并指示同步任务文档（SHA-256 `0330cb17c2fe7b7d47fa7b7acde354d99c4cc06b6206e3ec3fab038b0b7acb3c`） | A2 已按完善版更新接受；`finalized-ui-match` 改以该 SHA-256 为基线，含双平台核对 |

### Assumptions

| Assumption | Risk if wrong | Validation |
|---|---|---|
| 本地单研究者仍是代表使用场景 | 若需团队/远程协作，身份与共享状态边界不同 | Phase 1 核对首发场景，不提前加入多租户 |
| 既有 API 与原生接受边界足够支持首个交互切片的大部分动作 | 缺少状态读取或操作映射可能需要最小后端补充 | Phase 2 逐个绑定 mock 的可见状态和操作，不先创造统一工作流引擎 |
| t3code 的交互与接入有可复用价值 | 引入维护面可能超过重写成本 | 在本地固定基线上列明真正要保留的 owner 和依赖，不用历史 LOC 作决策 |

## Task relationships

| Task | Relationship from this task | Owned boundary / exchanged contract | Coordination condition |
|---|---|---|---|
| T-153 | derived-from | 产品驱动 topic-selection CLI/来源/重放契约供新会话入口消费；本任务拥有交互层 | 接入不能把 operator 对话误当节点执行或绕过现有接受边界 |
| T-156 | sibling / depends-on | T-156 拥有 PI–EF 准备/科学收口与固定写作交付的后端/API；本任务拥有新外壳及其实际客户端验收 | Phase 4 消费其 `pi-writing-api-delivery` / `integrated-hf-preparation-to-writing` 的适用证据；旧 `pi-writing-client-walk` 已撤出而未执行，不可作为通过项或继续等待的依赖 |
| T-157 | sibling | T-157 拥有选题准入与受控后端/API 契约；本任务拥有新客户端对相应人工审阅的呈现与路径验证 | mock/新客户端接入前核对冻结池、N7 审阅及支持范围；T-157 的受控 API 证据不证明新 UI 可用，也不授予此前排除的 PI 确认能力 |

## Implementation plan

### Phase 1 — Recover and align the product model
- Outcome: 用户认可的需求、场景、身份/权限边界、Feature 归属、阶段/工具信息架构和首发范围。
- Approach: 从已恢复会话出发，逐项区别用户意图和建议；论文/会话模型（D3）、自动推进（D4）、阶段与辅助工具呈现（D6）及 10 状态双平台 mock（D9）均已确认，剩余收敛 D5 复用路线、D7 首发切片/provider/迁移与双平台打包边界，以及双层上下文权限策略。
- Planned changes:
  1. 以本任务包保存可恢复的需求、未决问题、现行实现约束及路线。
  2. 将用户答案更新到单一决策表；已确认开题、D1–D4、D6、D8 及 2026-11-22 双平台完善版 mock（D9）。
  3. 与用户敲定剩余用户级决策 D5 与 D7，明确代表案例、首发切片与旧入口过渡策略。
- Affected boundaries / entry points: 任务包及项目图；不改运行时。
- Dependencies: 原始会话和当前领域/UI 权威；无外部服务要求。
- Exit criteria: A1 的范围和关键决策（含 D5、D7）经用户接受，开题可恢复。
- Verification: `alignment-review`。
- Recovery: 未确认提议保留 proposed；不以阶段规划或 mock 认可推断生产实现授权。

### Phase 2 — Bind the refined mock to runtime owners and finalize the first slice (provisional)
- Outcome: 完善版 mock 的 10 个状态、三层进度树及交互动作全部绑定到既有或最小新增的后端/前端 owner，首条可执行切片设计定型。
- Approach: 将 2026-11-22 完善版 mock 的每个可见状态（进度三层树、实验 Tab、材料/Diff、决策卡、歧义中断保护、文献库/快速加文献、macOS/Windows 顶栏）逐一映射到现有 API 与协议边界，确定最小持久化身份模型（论文 ↔ 会话 ↔ 领域对象）与双层上下文权限契约。
- Planned changes: 核对 `topic-selection` / PI / EF / 文献既有 API 覆盖缺口，设计统一的只读论文进度投影与会话-运行关联模型，落入 `02-architecture.md` 并完成首条切片可执行计划。
- Affected boundaries / entry points: `02-architecture.md`、会话/provider adapter、领域只读投影与上下文安全边界。
- Dependencies: Phase 1（D5、D7 确认）。
- Exit criteria: A2 与首条切片契约/边界获得接受，kickoff gate 四项满足并可由用户单独授权实现边界。
- Verification: `mock-and-reuse-review`。
- Recovery: mock 不构成生产分支；接口缺口或路线变化时重新审阅依赖设计。

### Phase 3 — Deliver the first complete conversation path (provisional)
- Outcome: 从论文会话推进到下一人工决定并继续/恢复，首条路径在实际客户端可用。
- Approach: 只接入已选择的 agent 与研究切片，复用产品操作与来源契约；首次可行时检查 shipping 配置客户端。
- Planned changes: 论文/会话关联、双层上下文、流式交互、状态投影、人工操作与中断恢复的最小组合。
- Affected boundaries / entry points: 已选外壳、provider adapter、领域 API 与安全上下文。
- Dependencies: Phase 2；T-153 及对应 T-157 契约。
- Exit criteria: A3、A5 在首条路径有对应证据。
- Verification: `first-client-path`、`finalized-ui-match`。
- Recovery: 新入口可停用，保持原权威与已接受记录可读；不自动重放有歧义的执行。

### Phase 4 — Extend the paper lifecycle and auxiliary tools (provisional)
- Outcome: 首条路径扩展到实施/实验、写作材料和必要辅助工具；现行来源与决定可追溯。
- Approach: 按 Phase 1 接受的能力清单逐步消费原 owner，写作交互承载范围按需求确认，不先重建完整写作系统。
- Planned changes: 阶段/动作投影、工具入口与文件/交付材料查看；细化旧界面替代清单。
- Affected boundaries / entry points: PI/EF/文献/写作材料与新外壳。
- Dependencies: Phase 3；T-156 的后端/API 固定交付与真实综合验收证据适用于实际接入版本。
- Exit criteria: A4 与扩展后的 A5 成立，新客户端交互与来源检查通过；引用的 T-156 后端证据与接入范围配对。
- Verification: 本任务拥有的 `lifecycle-and-tool-review`；领域事实引用 T-156 的 `pi-writing-api-delivery` / `integrated-hf-preparation-to-writing`，不重复执行供应商验收。
- Recovery: 按能力回退入口，保持已落库研究身份和材料完整；过渡双路径必须有明确退出项。

### Phase 5 — Close migration and product boundaries (provisional)
- Outcome: 认可范围的旧界面退出，恢复/回退及产品化依赖有可审查结论。
- Approach: 以能力覆盖与恢复证据决定退出，按已接受的目标环境检查配置/数据边界。
- Planned changes: 清理已替代入口与配置，验证迁移，明确未来安装包的进程、资源、账号及数据目录要求和仍需另行交付的部分。
- Affected boundaries / entry points: 旧/新入口、用户数据、应用配置与文档。
- Dependencies: Phase 4；D7 确定实际交付与环境范围。
- Exit criteria: A6 与本任务完成契约成立，不存在无主旧路径或部署确认。
- Verification: `migration-and-product-boundary`。
- Recovery: 可逆配置/入口切换与配对 reader；不可逆数据变化须在发生前明确。

## Kickoff gate

- Status: pending
- Authorized boundary: none
- [ ] Decisions: D1–D4、D6、D8 与 2026-11-22 完善版 mock（D9）已确认；阻塞实现的 D5（复用路线）与 D7（首发切片、首发 provider、迁移与双平台打包边界）仍待用户确认。
- [ ] Design: 2026-11-22 完善版双平台 mock 已写入 `02-architecture.md`；会话-论文身份持久化、双层上下文权限、provider adapter 及只读投影契约待 D5/D7 确认后收敛。
- [ ] Route: 主要路线及首个实现切片的可执行入口、退出、验证和恢复条件待用户确认。
- [x] Verification: 规划阶段的核对及后续阶段需要的证据已列入 `verification.md`；`finalized-ui-match` 已更新为 2026-11-22 双平台完善版基线。

## Risks and recovery

| Risk | Detection | Mitigation | Recovery / rollback |
|---|---|---|---|
| 旧建议或过时调研被当成用户决定/当前能力 | 决策缺用户依据，或与现行接口不符 | 已确认、建议和事实分开；消费 T-156/T-157 当前 owner | 回到当前权威重新对齐，暂停依赖该前提的实现 |
| 每个会话各存阶段，造成研究真相分裂 | 换会话后阶段/决定冲突 | 阶段从领域 owner 读取，文件/聊天只保留引用和上下文 | 重建投影，不用对话文本覆盖研究记录 |
| fork 带来超出需要的维护面 | 依赖/进程/升级负担高于首条路径收益 | 固定参考基线、先审阅真实复用范围 | 在生产改造前调整路线 |
| 全生命周期重做拖入写作、发布与基础设施扩张 | 阶段出现独立新产品承诺 | 明确首发切片及能力清单，按同一成果边界排期 | 用户重新选择范围；独立生命周期另立任务，不默默扩张 |

## Phase closeout

- Review: 核对用户决定、交互效果、领域 owner 与相应验证；规划批准不能替代具体决定或实现授权。
- Record update: 按职责更新需求来源、路线/决策、状态、架构和验证；同一事实不维护两套动态表。
- Checkpoint: 用户审阅开题/规划后，scoped sync 与 lint，通过后仅提交本任务及其项目投影，携带唯一 Task trailer；保留其他会话改动。
