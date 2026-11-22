# Architecture

## Context and current state

- 领域上下文核对引用 My-Researcher `f5fc5c37` 及当前 HEAD `4610ec37`（T-156 / T-157 均为 `done`，无新增后端提交），不重新宣称后端验收。
- 当前 `apps/desktop/` 为轻量化 Electron 30 + React 18 + Vite 5 + TypeScript 5.4 应用（约 18 个源码文件），renderer 通过 `ui/styles/ui.css` 消费 tokens、`data-ui` 合约与兼容样式；`apps/desktop/src/main/main.ts` 目前仅在 `darwin` 启用 `titleBarStyle: 'hidden'`，非 macOS 沿用默认窗口标题栏。
- 当前 `apps/backend/` 已具备关键领域与 agent 传输基础：
  - 选题读取与精确人审：`research-status`、`stage-manifest`、`stage-views/:stage`、`continuation-envelope` 及 Human checkpoint API；
  - 现有 Codex App Server 传输客户端与生成类型：`apps/backend/src/services/topic-selection-codex-app-server-client.ts` 与 `apps/backend/src/generated/codex-app-server/`（支持 `thread/*`、`turn/start`、`turn/interrupt`、通知与审批请求策略）；
  - 现有 Fastify HTTP/SSE MCP 端点：`apps/backend/src/routes/topic-selection-mcp-routes.ts`（`/topic-selection/mcp`），可直连仓库内领域仓储；
  - PI/EF 准备、科学收口、解释恢复与固定 `WritingEntryPacket`（T-156），以及选题准入、N7 与后续配对受控 API（T-157）；其中 `scientific-continuations` 为有副作用的 POST，不能用于只读状态渲染。
- `docs/context/process/codex-assisted-operator.md` 的 Deferred product integration 描述会话与研究运行的关联及从现有 owner 恢复事实的方向；它尚未实现交互外壳。
- 本地参考仓库 `/Volumes/DataDisk/Project/_miscellaneous/t3code` 为 33+ 包的 `Effect-TS` / `vite-plus` / Rust monorepo（含多 git 托管、Linear、Tailscale、SSH、Mobile 等）；整体 fork 或局部借鉴方案仍由 D5 决定。

## Settled design and boundaries

- 论文与会话关系：一篇论文下允许多会话，阶段属于论文并从领域状态投影；切换会话不另建研究进度，阶段变化不强制换会话；开题归属为 F-002 / M-001。
- 自动推进与权限边界：默认在已授权范围内连续整理材料、形成提案、编辑论文文件并调用受控流程，直至下一项研究判断或超出授权边界；原生来源、重放、异议保留（P-002）与人工拍板契约继续有效，会话历史与草稿文件不构成第二套研究权威；双层上下文（论文工作区 + My-Researcher 仓库）的 cwd 与写权限策略待 Phase 2 定型。
- 2026-11-22 接受的界面视觉、信息架构与双平台基线：`/Users/yurui/Desktop/html-communication/paper-workspace-review/index.html`（Panel B，SHA-256 `0330cb17c2fe7b7d47fa7b7acde354d99c4cc06b6206e3ec3fab038b0b7acb3c`；2026-11-18 五状态初版 `577c31e0...` 保留在 Panel A 作历史对照，已被替代为旧版参考）。尚未创建生产 token 或运行时组件。
  - **整窗与滚动边界**：桌面主窗锁死 `100vh`、零外层滚动，彻底禁用横向滚动条；仅 3 处局部独立纵向滚动且全平台统一 `5px` 透明轨道极轻滚轴——① 中间聊天区（滚轴贴窗口最右侧）、② 左侧「进行中论文 / 搁置与已拒绝」列表区、③ 右侧悬浮窗内部内容区（以及切入独立文献库视图时的文献列表）。
  - **去品牌化侧栏（242px）**：无品牌标识；顶部固定 `新建论文` → `搜索` → `文献库`（右侧无边框幽灵 `+` 快速加文献，像素右对齐快捷键列）；取消左下角独立「工具」区；底部固定 `本地工作区` 头像栏，点击向上紧贴（`4px`）展开极简 3 项菜单（`设置`、`外观`、`实验底座 ↗`，无路径展示），点击菜单外任意位置自动收起。
  - **中间对话与决策主面**：去除消息头模型名/32px 缩进、正文重复标题与输入框底部状态栏；阅读与输入列 `max-width: 860px`，在侧栏与悬浮框之间光学居中；输入框底栏仅留 `+` 附件、推进模式（自动推进/仅讨论/每步确认）、执行引擎及发送/停止按钮；运行态仅呈现统筹 agent 的轻量工作轨迹，完成后折叠为单行摘要；研究判断卡与实验审批卡作为单一交互权威面直接嵌于对话流中（含选项、保留异议展开、理由输入与动作按钮）；外部/付费调用未回执时进入歧义中断态，显式拦截自动重试。
  - **右侧可收起悬浮框（294px，材料态 362px）**：浮于聊天气泡右侧、避开最右侧滚轴；展开/收起统一由顶栏右侧图标控制，收起态仅保留右上角纯状态胶囊（方案 A，无重复展开图标，点击可展开）。顶部设 3 个正交 Tab：
    - `进度`：顶部展示当前停顿点/决定边界摘要，下方为 T-158 边界内的 3 段连贯进度线（`选题 → 论文实施 → 写作`）配 3 层渐进展开（3 阶段 → 16 步骤 → 全量内部管理清单并标注 `人审` 门控：选题 6 步 27 项、论文实施 6 步 17 项、写作 4 步 8 项；默认仅展开当前阶段与当前步骤）。
    - `实验`：投影当前论文绑定的实验准备预览、预算上限、运行单元与外部调用状态，右上角提供 `实验底座 ↗` 进入全局资产管理。
    - `材料`：顶部文件标签自动换行（无横向滚轴），正文展示已核验原文摘录与草稿 Diff，底部提示当前待处理判断并支持一键切回进度。
  - **macOS / Windows 双平台适配**：macOS 维持 `titleBarStyle: 'hidden'` + 左上角三色交通灯 + 侧栏右侧折叠键 + `⌘` 快捷键；Windows 采用 `46px` 统一无边框顶栏（`titleBarStyle: 'hidden'` + `titleBarOverlay`），移除假交通灯、侧栏折叠键贴左、右上角为原生 `— □ ×` 预留带分隔线的独立控制区，快捷键自动切换 `Ctrl+`，全平台共用 `5px` 轻量自定义滚轴。
- 尚未定型的运行时技术边界：D5 复用路线、D7 首发切片/provider/旧入口退出与打包边界、论文↔会话↔领域对象的持久化身份模型、以及统一只读进度投影与双层上下文权限策略。

## Interfaces and contracts

- 代表性现有读取：`GET /topic-selection/title-cards/:id/research-status`、`stage-manifest`、`stage-views/:stage`、`continuation-envelope`，以及 PI/EF 与文献库各自的读取 owner；三层进度树与右侧三 Tab 须由只读投影聚合这些权威源，禁止调用有副作用的 POST 拼装视图。
- 人工决定（研究判断与实验审批）走原生接受 API 并绑定实际审阅的来源/版本，由对话流内决策卡直接提交，右侧面板同步刷新投影。
- 外部/付费调用出现未回执歧义中断时，客户端与后端须共同保持「拦截自动重试 → 检视痕迹/刷新远端状态 → 显式新建尝试」的安全路径。
- agent 会话、论文工作区、title-card、paper-project、PI project 和运行/待决项需要可恢复关联；具体身份模型和持久化结构待 Phase 2 确定。
- provider 适配待 D5/D7 确认后定型：可优先复用仓库内既有的 `topic-selection-codex-app-server-client.ts` 与 `/topic-selection/mcp` 通道，并参考 t3code 的 session/thread/turn 事件流与多 provider adapter 抽象预留 Claude / Cursor 扩展位。

## Migration and operation

- 当前无运行时迁移、部署或新旧外壳并行。旧桌面当前仍是运行时 authority。
- 后续若引入临时双入口，实施前记录用途、恢复方式与可验证的退出项；不得以“以后移除”作为完成条件。
- 打包依赖、应用/论文数据目录、外部 provider 的账号/分发方式须在路线明确后复核。原会话关于条款、内置数据库和进程拓扑的建议均未被接受为架构决定。
