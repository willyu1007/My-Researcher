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
- 用户于 2026-11-18 接受当前浅深五状态 mock 定稿，作为界面实现基线；AI 利用底座、论文上下文、前端状态与交互组件的技术边界继续对齐，D5 复用路线仍未决定。
- 当前研究事实从领域 API/不可变材料恢复；对话、论文文件与产品源码各有用途。
- 项目归属为 F-002 / M-001；用户于 2026-11-17 接受开题范围与该归属，不新增 Feature。

## Decision alignment

| Decision question | Options / tradeoffs | Current direction | Status | Owner / required confirmation | Closure evidence | Consequences |
|---|---|---|---|---|---|---|
| D1 主交互组织 | 模块导航为主，或论文会话为主 | 左侧论文会话，中间 agent，右侧阶段/状态/人工操作；辅助工具进入左侧 | decided | 用户 | 2026-10-21 原始需求；2026-11-03 要求恢复该方向继续对齐 | 确定主界面重设计方向，未决定具体布局细节 |
| D2 agent 可访问哪些代码与材料 | 论文工作区、产品仓库、或两者 | 两者均需：论文工作区 + My-Researcher 仓库；具体 cwd/引用/写权限另行设计 | decided | 用户 | 2026-11-03 当前会话明确选择“两者都需要” | 不能把原会话中“只给论文目录”的假设当既定需求 |
| D3 论文、会话与阶段的关系 | 多会话共享论文状态，支持分工与恢复；无需每阶段强制换会话 | 一篇论文下允许多会话，阶段属于论文，由领域状态投影；会话共享论文阶段状态 | decided | 用户 | 2026-11-17 对上一轮两项确认回复“两点都没问题”，包括该产品模型 | 左侧按论文组织会话；右侧跟随论文；切换会话不另建研究进度 |
| D4 agent 如何推进与提交产物 | 自动推进到研究判断点，或逐个动作请求发起 | 默认可整理材料、形成提案、编辑论文文件并调用已授权流程，推进到下一个需要用户作研究判断的节点；已授权范围内不重复确认，原有来源、校验和精确接受边界仍有效 | decided | 用户；技术接入由现行契约验证 | 2026-11-17 用户明确“按你的建议，默认自动推进到下一个需要我做研究判断的节点，已授权范围内不要重复确认” | 自动化停在研究判断或超出当前授权的真实边界；不按内部机械节点反复询问 |
| D5 t3code 如何复用及放在哪里 | 整体 fork 最快承接完整交互但有维护成本；局部复用可控但依赖可能很深；独立仓库/本仓库各有版本代价 | 先用固定本地基线比较最小接入范围，再选择；独立 fork 只是历史建议 | proposed | 用户选择路线；技术取舍由静态调研和有界验证支撑 | 能审阅的接入/维护边界与一条可恢复使用路径 | 决定生产代码归属、工具链、样式与协议边界 |
| D6 阶段和辅助工具如何呈现 | 直接暴露节点最全但过密；按研究任务分组更易决策 | 建议用户任务层呈现选题、研究实施/实验、写作；按需展开细分阶段和证据。实验是否独立一层待确认 | proposed | 用户 | 用同一研究案例核对阶段、下一动作、工具入口与现行 API | 决定右侧密度和导航，不能把后端 POST 当只读状态接口 |
| D7 迁移与产品化交付边界 | 一次替换风险大；按能力替换可逐步验证；可预留打包边界或把安装包纳入交付 | 建议先选一个完整交互切片，再扩展；写清旧入口退出条件和产品化约束。首发 provider、打包交付与切换时机未确认 | proposed | 用户 | 确认首发切片、旧能力清单、环境和产品化目标 | 约束后续阶段，避免全量写作/发布工程自动扩张 |
| D8 Feature placement | 使用既有桌面能力归属 | F-002 / M-001 | decided | 用户 | 2026-11-17 对开题范围及 F-002 归属确认“两点都没问题” | 通过治理 map 命令应用既有 Feature 映射 |
| D9 界面视觉与主要布局基线 | 以当前 mock 定稿，技术与数据映射继续细化 | 接受当前浅/深五状态 HTML 的论文会话布局、文字层级、配色及面板/输入区组件 | decided | 用户 | 2026-11-18 明确“可以先按照mock定稿” | A2 已接受；实现时核对定稿界面，具体工具权限、人工决定契约和生产路线继续对齐 |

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
- Outcome: 用户认可的需求、场景、身份/权限边界、Feature 归属和首发范围。
- Approach: 从已恢复会话出发，逐项区别用户意图和建议；论文/会话模型与视觉已确认，继续对齐 AI 调用底座、论文上下文、前端状态与交互组件，再选择复用和首发范围。
- Planned changes:
  1. 以本任务包保存可恢复的需求、未决问题、现行实现约束及路线。
  2. 将用户答案更新到单一决策表；已于 2026-11-17 确认开题、论文多会话模型和 Feature 归属，落对应开题检查点。
  3. 当前浅/深同构、可跟随系统及并排对照的五状态 mock 已获定稿认可；继续选定代表案例与首发切片。视觉接受不关闭 Phase 1 或整个 Phase 2。
- Affected boundaries / entry points: 任务包及项目图；不改运行时。
- Dependencies: 原始会话和当前领域/UI 权威；无外部服务要求。
- Exit criteria: A1 的范围和关键决策经用户接受，开题可恢复。
- Verification: `alignment-review`。
- Recovery: 未确认提议保留 proposed；不以阶段规划或开题批准推断实现授权。

### Phase 2 — Review the interface and choose the reuse route (provisional)
- Outcome: 获认可的 HTML mock、选定复用路线及可执行的首条切片计划。
- Approach: 以同一论文案例展示主要布局、运行/人审/错误恢复状态；为每个可见状态和动作定位现有 owner。
- Planned changes: 将已定稿的仓库外 mock 绑定到实际状态与操作 owner，比较实际需要的 t3code owner/依赖，确定首发 agent、工作区和旧入口保留边界。
- Affected boundaries / entry points: 设计产物、会话/provider/领域接口边界。
- Dependencies: Phase 1。
- Exit criteria: A2 与首条切片设计获得接受，kickoff 和具体实现授权可据此单独审阅。
- Verification: `mock-and-reuse-review`。
- Recovery: mock 不构成生产分支；路线变化时重新审阅依赖设计。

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
- [ ] Decisions: 论文/会话/阶段及自动推进边界已确认；复用、阶段细节及迁移范围等阻塞实现的用户选择仍需对齐。
- [ ] Design: 已确认的实现边界与接口写入 `02-architecture.md`，非平凡 UI 已有认可的 HTML mock。
- [ ] Route: 主要路线经接受，首个实现切片有可执行的入口、退出、验证和恢复条件。
- [x] Verification: 规划阶段的核对及后续阶段需要的证据已列入 `verification.md`；实施细节随路线确定后收敛。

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
