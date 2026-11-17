# Architecture

## Context and current state

- 领域上下文核对仍引用 My-Researcher `f5fc5c37` 的既有证据；本轮 mock 修订从主仓库 `3aa4712f` 开始，不重新宣称后端验收。t3code 静态 UI 参考已更新到 `ea6d3fc30f`（2026-11-17），核对了实际字体入口、主题映射、消息排版与组件 owner；未运行该参考应用。
- 当前 desktop 为 Electron + React/Vite；renderer 从 `ui/styles/ui.css` 消费 tokens、`data-ui` 合约和兼容样式。现有模块页不等于已存在论文会话工作台。
- 选题已有 research-status、stage-manifest、stage-views、continuation-envelope 与精确 Human checkpoint API。
- PI/EF 的准备、科学收口、解释调用恢复及固定 WritingEntryPacket 已由 T-156 交付后端/API 路径；其现行记录提供 `pi-writing-api-delivery` 与真实综合验收证据，UI 不在该任务验收范围。新外壳的只读状态、动作与恢复交互由本任务验证；`scientific-continuations` 是有副作用的 POST，不能拿来渲染只读状态。
- T-157 交付选题准入、N7 与后续配对的受控后端/API 范围；其完成不证明 UI、通用模型自动研究准备或被排除的 PI 独立确认路径可用。
- `docs/context/process/codex-assisted-operator.md` 的 Deferred product integration 描述会话与研究运行的关联及从现有 owner 恢复事实的方向；它没有实现本任务的交互外壳。
- t3code 本地存在会话/右侧面板/provider adapter 等 owner；整体 fork、技术栈迁移及仓库组织均未决定。

## Settled design and boundaries

- 用户需要按论文组织的会话主界面，右侧展示阶段、状态及人工操作，辅助工具进入左侧。
- 2026-11-17 用户接受论文下多会话共享阶段模型：阶段属于论文并来自领域状态；切换会话不另建一份研究进度，阶段变化不强制换会话。开题归属为 F-002 / M-001。
- 同日用户接受默认自动推进：形成提案、编辑论文材料和调用既有授权流程，持续到下一项需要用户作出的研究判断；已有授权覆盖的操作不重复确认。接入仍须保留原生来源、执行及接受契约，不能把产品交互授权解释成当前开发会话的模型/云执行授权。
- agent 上下文须能访问论文工作区和 My-Researcher 仓库。两者的 cwd、引用/挂载方式及具体写权限未决定。
- 既有领域 owner、证据来源、精确人工决定和适用的授权边界继续有效；会话历史不成为第二套研究权威。
- 现有 UI 的非平凡重构须先获得独立 HTML mock 的认可。当前草案仍位于 `/Users/yurui/Desktop/html-communication/paper-workspace/index.html`，保留五种研究状态，增加同内容、同尺寸的浅/深外观、跟随系统与并排对照。用户授权了修订，尚未认可交付后的视觉结果；生产样式权威未改变。
- Mock 的视觉提议：低饱和蓝灰与中性表面层次、系统无衬线字体、桌面正文 16px / 紧凑正文 15px / 元信息 12px、760px 阅读宽度上限、约 284px 右侧面板、轻量次要操作及贴合输入框的中断通知。这些参数仅属于待审 mock，不构成生产 token 或布局契约。
- 产品层的论文/多会话关系及自动推进边界已定；实现层身份/关联结构、提案接入契约、provider 首发、t3code 复用、统一只读投影及迁移方式仍由 roadmap 决策和后续验证确定。

## Interfaces and contracts

- 代表性现有读取：`GET /topic-selection/title-cards/:id/research-status`、`stage-manifest`、`stage-views/:stage`、`continuation-envelope`，以及 PI/EF 自己的读取 owner。
- 人工决定走其原生接受 API，并绑定实际审阅的来源/版本；是否通过会话动作卡承接仍待交互设计，不能预先认定只能点右侧按钮或只能另开一次模型调用。
- agent 会话、论文工作区、title-card、paper-project、PI project 和运行/待决项需要可恢复关联；具体身份模型和持久化结构尚未决定。
- provider 适配参考 t3code 的 session/thread/turn、事件流、interrupt 和 runtime request 能力；本任务目前不创建新的 wire contract 或研究 MCP 工具面。

## Migration and operation

- 当前无运行时迁移、部署或新旧外壳并行。旧桌面当前仍是运行时 authority。
- 后续若引入临时双入口，实施前记录用途、恢复方式与可验证的退出项；不得以“以后移除”作为完成条件。
- 打包依赖、应用/论文数据目录、外部 provider 的账号/分发方式须在路线明确后复核。原会话关于条款、内置数据库和进程拓扑的建议均未被接受为架构决定。
