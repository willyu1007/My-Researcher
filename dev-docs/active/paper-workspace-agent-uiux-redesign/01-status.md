# Status

## Goal
将 My-Researcher 的主界面重设计为按论文组织的 agent 会话工作台，贯穿选题至写作，以阶段与人工操作面板及辅助工具承接既有研究能力，并明确未来可打包为产品的应用边界。

## Progress
- State: in-progress
- Current phase: Phase 3–5 全部代码实施、Phase 4–5 独立 `gpt-6.2-sol` (`xhigh`) 质量审查与 13 项修复（`410c22e4`）、`/cleanup-project-residue` 旧版残留与样式文档退役（`592e91db`）以及 `/prune-tests` 测试精简与全量自动化回归（`1e58a5fa`）均已完成；剩余环境门控项（真机交互式 macOS/Windows Electron 窗口视觉验收、Docker 一次性 PostgreSQL 容器复跑，以及独立后续任务的正式签名 DMG/NSIS 安装包）按 `dev-docs/AGENTS.md` 诚实保留于 `verification.md`。
- Next step: 同步任务治理投影并合入 `main`；后续在具备图形界面与 Docker 守护进程的真机环境补跑交互式 Electron 双平台目视验收与一次性 PostgreSQL 集成套件后关闭 A3–A6。
- Blocker: none

## Done when
- [x] A1: 已确认的需求、未确认建议、代表性使用场景及产品化边界清晰，并经用户接受；论文工作区与 My-Researcher 仓库两层上下文均有明确用途。
- [x] A2: 经用户接受的独立 HTML mock（2026-11-24 最终定稿 `/Users/yurui/Desktop/html-communication/paper-workspace-review/index.html` Panel B，SHA-256 `9448f043037069f443467f97349db84c6e1c9c749d24bb5f133f06f177fb5945`，与重建的当前实际桌面界面对照页 `50790e3f...` 并排核验；2026-11-18 初版 `577c31e0...` 保留在 Panel A 作历史对照）展示按论文组织会话、极简去嵌套单表面对话与流内决策卡、自然研究者中文文案、紧凑自适应用户气泡、可收起悬浮框（进度三段三层树 ｜ 实验 ｜ 材料）、精简侧栏入口与每篇论文 `···` 状态管理菜单及 macOS/Windows 适配，覆盖运行、人审、中断恢复、歧义中断、搁置、实验审批、材料查看与文献库等关键状态。
- [ ] A3: 选定的首个 agent 接入完成一条“讨论 → 授权内推进 → 人工决定 → 继续/恢复”的真实客户端路径，保留既有来源、重放与人工权限边界。（服务端/Broker/特权 IPC/前端集成测试已于 `6f351242` / `1e58a5fa` 通过；待真机 macOS+Windows 交互式 Electron 实机走查与 Docker PG 容器集成复核。）
- [ ] A4: 选题、论文实施、实验及写作材料交付在同一论文上下文中可发现和操作；阶段状态来自原有权威，辅助工具不丢失必要能力。（Phase 4 PI/EF 授权、两段式 N7 队列预览、PI 人工决策队列与写作交付前端及 API 契约测试已于 `cf270554` / `410c22e4` / `1e58a5fa` 通过；待真机 Electron 交互走查确认。）
- [ ] A5: 多会话、重开应用与中断后可重建当前阶段、待处理决定和材料来源；会话历史与文件不构成第二套研究状态权威。（`REPEATABLE READ` 快照、单写者租约、孤儿恢复与幂等重放自动化测试已通过；待 Docker PG 一次性容器实测 `prisma-paper-workspace-repository.integration.test.ts` 与真机重启走查。）
- [ ] A6: 旧桌面替代范围、数据/配置迁移、回退及未来打包依赖得到验证和记录；任务范围内无无主的并行旧路径，相关代码、接口、任务与项目图一致。（旧壳/旧样式已于 `2d8d82f2` / `592e91db` 彻底退役，同 `TitleCard` 无损纳管测试、CSS 单入口、OpenAPI 3.1 与 T-150 协调及未来 DMG/NSIS 依赖清单已落地并经全量 `typecheck`/`lint` 通过；待真机双平台构建冷启动确认。）
