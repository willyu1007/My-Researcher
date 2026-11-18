# Paper workspace agent UI/UX redesign — Requirements

## Sources and ownership

- Owner / confirmer: 用户（研究者及产品开发者）。
- Source documents: Claude 会话 `337ad8fa-a628-445d-9440-73467c4cc0b1`，标题“论文管理 UI/UX 重设计”，2026-10-21 22:12–22:33（Asia/Singapore）。原始记录：`/Volumes/DataDisk/Data/AI/claude/projects/-Volumes-DataDisk-Project-My-Researcher/337ad8fa-a628-445d-9440-73467c4cc0b1.jsonl`。
- Recovery coverage: 已读完整用户讨论、两份调研回报及后续产品化答复；自动通知、重复回报和 Claude 建议不构成用户确认。
- Latest user instruction: 2026-11-03 明确双层上下文；2026-11-17 接受开题/归属、论文多会话模型及自动推进边界并授权制作、修订 mock。2026-11-18 明确“可以先按照mock定稿”，继续讨论 AI 利用底座能力、论文上下文管理、前端与交互组件。当前授权为方案对齐、设计产物与任务检查点，生产复用及实施路线仍未决定。
- Host plan input: none。原会话中的临时调研清单不是获批实施计划。

## Required outcome

研究者以论文为主要组织单位，通过类似编程 agent 应用的会话工作台推进从选题到写作的生命周期，同时随时看见当前阶段、状态和需要自己作出的决定。

## Scenarios and detailed acceptance

### 以论文组织研究会话
- Actor / caller: 研究者。
- Trigger: 新建候选论文，或继续一篇已有论文。
- Expected flow: 从左侧选择论文及其会话，在中间讨论和工作，右侧查看同一论文的当前阶段与可用操作。
- [ ] R1: 左侧以论文组织多个会话；会话共享论文阶段状态，阶段变化不强制换会话。模型于 2026-11-17 获接受，布局于 2026-11-18 随 mock 定稿；持久化和运行时尚未实现。
- [ ] R2: 中间主要区域为大模型交互；Codex、Cursor、Claude 等 CLI 是用户提出的接入方向，首发选择与接入顺序尚未确认。
- [ ] R3: 右侧悬浮面板展示当前阶段、阶段状态和人在环路操作；视觉与布局已随 mock 定稿，具体阶段/操作契约继续对齐。
- [ ] R8: 用户给出目标后，agent 默认连续执行已授权流程到下一项需要用户作出的研究判断；已授权范围内不重复确认。该行为于 2026-11-17 获接受，尚未在产品中实现。

### agent 能找到论文材料及产品规则
- Actor / caller: 研究者与其选择的 agent。
- Trigger: 讨论研究、检查材料、编写实验代码或稿件、调用研究流程。
- Expected flow: agent 可访问论文工作区和 My-Researcher 仓库；论文材料与产品实现/流程知识的用途清楚，操作通过适用的权威边界。
- [ ] R4: 两层上下文均可用（2026-11-03 已确认）；工作目录、引用方式和权限策略尚未定型。访问产品源码不自动表示授权修改产品。
- [ ] R5: 文献管理等能力保留在左侧辅助工具区域；具体迁移清单由实际使用场景确定。

### 复用参考项目并考虑产品化
- Actor / caller: 产品开发者与未来安装用户。
- Trigger: 选择重设计落地路线、评估未来桌面分发。
- Expected flow: 参考本地 `t3code` 的交互和 agent 接入实现；明确复用代价、应用/数据边界及打包依赖。
- [ ] R6: 评估 `/Volumes/DataDisk/Project/_miscellaneous/t3code` 的直接复用；用户未批准整体 fork、独立仓库或特定技术迁移。
- [ ] R7: 未来打包成产品须进入方案判断；用户未指定默认账号模式、内置 Postgres、进程数量或本任务交付安装包。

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

- [x] Outcome, scenarios, boundaries, and constraints are confirmed or their unresolved owners are explicit. 用户已接受开题范围、论文多会话共享阶段模型、自动推进边界、F-002 归属及当前 mock；D5–D7 保持 proposed，核心技术契约和具体实施路线继续对齐。
- [x] The current goal and relevant acceptance references have been transferred to `01-status.md`.
