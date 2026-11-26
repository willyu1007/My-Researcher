# Status

## Goal
将 My-Researcher 的主界面重设计为按论文组织的 agent 会话工作台，贯穿选题至写作，以阶段与人工操作面板及辅助工具承接既有研究能力，并明确未来可打包为产品的应用边界。

## Progress
- State: done
- Current phase: Closed — Phase 3–5 实施、独立 `gpt-6.2-sol` (`xhigh`) 质量审查与 13 项修复（`410c22e4`）、`/cleanup-project-residue`（`592e91db`）、`/prune-tests`（`1e58a5fa`）、合入 `main`（`6694bd27`），以及本机隔离 PostgreSQL（24/24 文件、68/68 用例通过）、macOS 真机 Electron 开发态与生产构建冷启动全链路交互/视觉验收（22/22 项通过、8 张实机截图目视核验、0 控制台错误）与 6 处真机修复（`0138601f`）均已闭环完成。
- Next step: No further T-158 implementation is required. Windows 物理主机实机运行核验与正式签名 DMG/NSIS 安装包分发按 D7 留待独立后续发布任务；本地开发库应用新迁移前须先备份再执行 `pnpm db:dev:migrate`。
- Blocker: none

## Done when
- [x] A1: 已确认的需求、未确认建议、代表性使用场景及产品化边界清晰，并经用户接受；论文工作区与 My-Researcher 仓库两层上下文均有明确用途。
- [x] A2: 经用户接受的独立 HTML mock（2026-11-24 最终定稿 `/Users/yurui/Desktop/html-communication/paper-workspace-review/index.html` Panel B，SHA-256 `9448f043037069f443467f97349db84c6e1c9c749d24bb5f133f06f177fb5945`，与重建的当前实际桌面界面对照页 `50790e3f...` 并排核验；2026-11-18 初版 `577c31e0...` 保留在 Panel A 作历史对照）展示按论文组织会话、极简去嵌套单表面对话与流内决策卡、自然研究者中文文案、紧凑自适应用户气泡、可收起悬浮框（进度三段三层树 ｜ 实验 ｜ 材料）、精简侧栏入口与每篇论文 `···` 状态管理菜单及 macOS/Windows 适配，覆盖运行、人审、中断恢复、歧义中断、搁置、实验审批、材料查看与文献库等关键状态。
- [x] A3: 选定的首个 agent 接入完成一条“讨论 → 授权内推进 → 人工决定 → 继续/恢复”的真实客户端路径，保留既有来源、重放与人工权限边界。（已由 `6f351242` / `1e58a5fa` 集成套件、隔离 PostgreSQL 24/24 文件 68/68 关系型验证，以及 macOS 真机 Electron 开发态与生产构建冷启动实测 `0138601f` 证明；Windows 物理主机实机运行留待后续跨平台发布任务。）
- [x] A4: 选题、论文实施、实验及写作材料交付在同一论文上下文中可发现和操作；阶段状态来自原有权威，辅助工具不丢失必要能力。（已由 `cf270554` / `410c22e4` / `1e58a5fa` 契约与集成验证及 macOS 真机 Electron 对 3×16×52 进度树、材料 Tab、实验 Tab + `desktop:check-ef-provider-identity`、双视图文献库、快速加文献、实验底座切换保草稿的端到端实测证明。）
- [x] A5: 多会话、重开应用与中断后可重建当前阶段、待处理决定和材料来源；会话历史与文件不构成第二套研究状态权威。（已由 `prisma-paper-workspace-repository.integration.test.ts` 4/4 真 PostgreSQL 验证、单写者 `WORKSPACE_DB_WRITER_ALREADY_ACTIVE` 快速失败实测、生产构建 Electron 冷启动恢复、后端重启配对令牌轮换与 `REPEATABLE READ` 快照重建实测证明。）
- [x] A6: 旧桌面替代范围、数据/配置迁移、回退及未来打包依赖得到验证和记录；任务范围内无无主的并行旧路径，相关代码、接口、任务与项目图一致。（旧壳/旧样式已于 `2d8d82f2` / `592e91db` 彻底退役，同 `TitleCard` 双直建 `PaperProject` 真 PostgreSQL 无损纳管、D12 删除守卫、生产构建 `pnpm desktop:build`、T-150 协调及 DMG/NSIS 依赖清单均已验证落盘。）
