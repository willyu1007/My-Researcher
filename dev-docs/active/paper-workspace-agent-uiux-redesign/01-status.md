# Status

## Goal
将 My-Researcher 的主界面重设计为按论文组织的 agent 会话工作台，贯穿选题至写作，以阶段与人工操作面板及辅助工具承接既有研究能力，并明确未来可打包为产品的应用边界。

## Progress
- State: in-progress
- Current phase: Phase 2 — 技术设计、全部 52 叶精确 owner 契约、安全边界与线级对齐 mock 候选稿（`b60b1578...` 及 10 张签收预览图）已于第 138 轮 `/codex-review`（`gpt-6.2-sol` `xhigh`）取得 **`CLEAN PASS — 0 blocking P1/P2 findings`**（零运行时代码改动）；仅待用户按 `AGENTS.md:29–31` 完成修订后 mock 视觉复核以关闭 `mock-and-reuse-review` / Phase 2 并决定是否授权 Phase 3 代码实施
- Next step: 呈交 Phase 2 审查检查点、线级对齐候选稿 `b60b1578...` 与全部 10 张视觉签收预览图供用户确认：① 视觉签收 `b60b1578...`（勾选 A2、关闭 `mock-and-reuse-review` / Phase 2 并将 `Kickoff gate` 置 `ready`）；② 是否显式授权开启 Phase 3（`Authorized boundary: through phase 3`）。
- Blocker: none; 当前授权边界为 `through phase 2`，Phase 3 生产代码实施待用户显式授权。

## Done when
- [x] A1: 已确认的需求、未确认建议、代表性使用场景及产品化边界清晰，并经用户接受；论文工作区与 My-Researcher 仓库两层上下文均有明确用途。
- [ ] A2: 经用户接受的独立 HTML mock（2026-11-22 10 状态双平台完善版原布局基线 `0330cb17...` 已作为历史证据保留；当前线级契约对齐候选稿 `b60b1578...` 修订了 `s-review`〔含独立 `review_notes[]`〕 / `s-exp-approval` / `s-ambiguous` / `s-writing` / `s-quick-add` 与含 `s-recovery`/`s-park` 状态的窄屏状态栏表面，须经用户按 `AGENTS.md:29–31` 视觉复核批准后方可勾选）展示按论文组织会话、极简对话与流内决策卡、可收起悬浮框（进度三段三层树 ｜ 实验 ｜ 材料）、精简侧栏入口及 macOS/Windows 适配，覆盖运行、人审、中断恢复、歧义中断、搁置、实验审批、材料查看与文献库等关键状态。
- [ ] A3: 选定的首个 agent 接入完成一条“讨论 → 授权内推进 → 人工决定 → 继续/恢复”的真实客户端路径，保留既有来源、重放与人工权限边界。
- [ ] A4: 选题、论文实施、实验及写作材料交付在同一论文上下文中可发现和操作；阶段状态来自原有权威，辅助工具不丢失必要能力。
- [ ] A5: 多会话、重开应用与中断后可重建当前阶段、待处理决定和材料来源；会话历史与文件不构成第二套研究状态权威。
- [ ] A6: 旧桌面替代范围、数据/配置迁移、回退及未来打包依赖得到验证和记录；任务范围内无无主的并行旧路径，相关代码、接口、任务与项目图一致。
