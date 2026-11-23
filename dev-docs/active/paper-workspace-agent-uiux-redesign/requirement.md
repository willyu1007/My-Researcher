# Paper workspace agent UI/UX redesign — Requirements

## Sources and ownership

- Owner / confirmer: 用户（研究者及产品开发者）。
- Source documents: Claude 会话 `337ad8fa-a628-445d-9440-73467c4cc0b1`，标题“论文管理 UI/UX 重设计”，2026-10-21 22:12–22:33（Asia/Singapore）。原始记录：`/Volumes/DataDisk/Data/AI/claude/projects/-Volumes-DataDisk-Project-My-Researcher/337ad8fa-a628-445d-9440-73467c4cc0b1.jsonl`。
- Recovery coverage: 已读完整用户讨论、两份调研回报及后续产品化答复；自动通知、重复回报和 Claude 建议不构成用户确认。
- Latest user instruction: 2026-11-03 明确双层上下文；2026-11-17 接受开题/归属、论文多会话模型及自动推进边界并授权制作、修订 mock；2026-11-18 接受五状态视觉初版基线；2026-11-22 接受 10 状态双平台完善版 mock 并落独立检查点（`9972676a`），同意 D5/D7 并授权至 Phase 2 与 `/codex-review` 审查；随后确认 D10/D11 方案 A 契约对齐；2026-11-23–24 审阅当前实际桌面界面对照 HTML（`50790e3f...`）及完善版 mock 去嵌套扁平化、内置卡片文案去黑话、气泡自适应宽度、去短哈希与侧栏论文 `···` 状态管理菜单修订版（`9448f043...`），正式确认按更新后的 mock 推进、同步任务文档并授权进入 Phase 3。
- Host plan input: none。原会话中的临时调研清单不是获批实施计划。

## Required outcome

研究者以论文为主要组织单位，通过类似编程 agent 应用的会话工作台推进从选题到写作的生命周期，同时随时看见当前阶段、状态和需要自己作出的决定。

## Scenarios and detailed acceptance

### 以论文组织研究会话
- Actor / caller: 研究者。
- Trigger: 新建候选论文，或继续一篇已有论文。
- Expected flow: 从左侧选择论文及其会话，在中间讨论和工作，右侧查看同一论文的当前阶段与可用操作。
- [ ] R1: 左侧以论文组织多个会话；会话共享论文阶段状态，阶段变化不强制换会话。模型于 2026-11-17 获接受，布局于 2026-11-22 随完善版 mock 定稿；持久化和运行时尚未实现。
- [ ] R2: 中间主要区域为大模型交互，仅呈现统筹 agent 轻量工作过程（完成后折叠），并在对话流内直接承接研究判断与实验审批交互；2026-11-22 确认首发接入 Codex，并在 adapter 边界预留 Claude / Cursor 扩展位。
- [ ] R3: 右侧可收起悬浮面板以「进度 ｜ 实验 ｜ 材料」三正交 Tab 展示主线三段三层进度、论文内实验投影与材料/Diff；收起态仅留右上角状态胶囊；视觉与信息架构已于 2026-11-22 随完善版 mock 定稿，具体领域状态/操作契约继续对齐。
- [ ] R8: 用户给出目标后，agent 默认连续执行已授权流程到下一项需要用户作出的研究判断；已授权范围内不重复确认。该行为于 2026-11-17 获接受，尚未在产品中实现。

### agent 能找到论文材料及产品规则
- Actor / caller: 研究者与其选择的 agent。
- Trigger: 讨论研究、检查材料、编写实验代码或稿件、调用研究流程。
- Expected flow: agent 可访问论文工作区和 My-Researcher 仓库；论文材料与产品实现/流程知识的用途清楚，操作通过适用的权威边界。
- [ ] R4: 两层上下文均可用（2026-11-03 已确认）；工作目录、引用方式和权限边界已在 `02-architecture.md` 定型，待 Phase 3 实施验证。访问产品源码不自动表示授权修改产品。
- [ ] R5: 取消左下角独立工具区；高频「文献库」（含右侧快速加文献 `+`）置顶于左侧「新建论文 / 搜索」下方，「实验底座」主入口位于右侧「实验」Tab 右上角、「设置 / 外观 / 实验底座」收拢进左下角头像上浮菜单，论文材料归入右侧「材料」Tab；交互模型已于 2026-11-22 确认，旧页面迁移清单与过渡退场边界已在 `02-architecture.md` 与 `00-roadmap.md` 定型，待 Phase 3–5 实施验证。
- [ ] R9: 桌面外壳须同时适配 macOS 与 Windows（2026-11-22 明确），包括无边框顶栏/窗口控制区隔离、跨平台快捷键（`⌘` / `Ctrl+`）及全平台轻量细滚轴；具体打包交付边界已按 R7 / D7 定型（T-158 覆盖双平台本地开发与构建客户端，正式签名安装包另立后续任务）。

### 复用参考项目并考虑产品化
- Actor / caller: 产品开发者与未来安装用户。
- Trigger: 选择重设计落地路线、评估未来桌面分发。
- Expected flow: 参考本地 `t3code` 的交互和 agent 接入实现；明确复用代价、应用/数据边界及打包依赖。
- [ ] R6: 已评估 `/Volumes/DataDisk/Project/_miscellaneous/t3code` 并于 2026-11-22 确认不整体 fork，在现有 `apps/desktop` + `apps/backend` 内直接演进，仅借鉴其流式事件与多 provider adapter 设计。
- [ ] R7: 已于 2026-11-22 确认 T-158 交付范围覆盖 macOS + Windows 本地开发与构建客户端并明确未来打包依赖清单；正式签名安装包（DMG/NSIS）与分发流水线另立后续任务。

## Boundaries

### In scope
- 主交互模型、论文与会话/阶段关系、双层上下文、人工操作入口、辅助工具组织。
- 参考项目复用路线、代表路径验证、旧桌面迁移与未来产品化约束。

### Out of scope
- 当前请求不包含生产代码、Prompt、数据库、部署或真实模型/云费用操作。
- 自动代替研究者作出研究结论、风险接受或新的预算授权。
- 将旧会话列出的写作系统、投稿系统、多端/托管服务等扩展建议自动变成新增产品承诺。

## Constraints and dependencies
- 当前 UI 规范与领域权威继续有效；非平凡界面实现前先获得独立 HTML mock 审阅。
- 原会话的代码量、供应商/条款与接口缺口只证明当时的调研，不能直接作为当前能力或法律结论。
- 当前实验与写作交付设计以 T-156 和现行实现为准；选题准入变化以 T-157 和现行契约为准。

## Unresolved before planning

会改变路线的未决问题统一放在 `00-roadmap.md` 的 Decision alignment；本文件保留需求来源，不维护另一份动态决策表。

## Confirmation

- [x] Outcome, scenarios, boundaries, and constraints are confirmed or their unresolved owners are explicit. D1–D12 全部已获用户确认（含 2026-11-24 定稿 mock `9448f043...` 视觉签收与论文侧栏状态管理边界），当前授权边界为 `through phase 3`。
- [x] The current goal and relevant acceptance references have been transferred to `01-status.md`.
