# Verification

## Evidence

| Claim / reference | Check / procedure | Latest result | Baseline / source | Evidence / limitation |
|---|---|---|---|---|
| 会话上下文已恢复 | 完整阅读用户需求、两份调研回报、方案和产品化问答，区分用户与 agent 消息 | passed | Claude session `337ad8fa-a628-445d-9440-73467c4cc0b1`，2026-10-21；2026-11-03 恢复 | 原会话只有讨论，未形成正式任务；历史建议不算用户决定，历史能力/条款未经当前复核 |
| 双层上下文需求 | 当前会话询问并记录用户明确答案 | passed | 2026-11-03，用户选择“两者都需要：论文工作区 + My-Researcher 仓库” | 证明访问范围意图，不证明具体权限或工作目录已定 |
| 开题前治理基线 | `node .ai/scripts/ctl-project-governance.mjs lint` | passed | My-Researcher `464e5b06`，2026-11-03；开始时 worktree 干净 | 随后观察到 T-156 文档的其他会话改动；本任务不修改或提交它们 |
| 无相同已有任务 | governance query 的 `uiux`、`redesign`、`paper-workspace` 多词检索，并核对可疑历史任务 | passed | 同日所有 linked worktrees | 只命中已归档的 topic-selection decision-chain redesign；没有相同主界面重设计任务 |
| 当前能力与参考项目 | 阅读现行 UI/operator 约束、T-153/T-156/T-157 记录及读取/接受入口，定位 t3code adapter/界面 owner | observed | My-Researcher `464e5b06`；t3code `680152e2` | 只读静态证据；没有启动应用、构建、供应商/费用调用或修改参考仓库 |
| 初始开题身份与投影 | global sync 先 dry-run 再 apply；按 ID 和完整 slug 查询；governance lint | passed | 2026-11-03，新开题 worktree | 分配 T-158，唯一有效记录；当时为 planned / kickoff pending / F-000。后续批准及归属以以下当前证据为准 |
| 开题及论文模型批准 | 用户对上一轮两个确认点回复“两点都没问题” | accepted | 2026-11-17，当前会话 | 接受论文下多会话共享论文阶段、开题范围及 F-002 归属，允许落开题检查点；未确认 D4–D7 或生产实施 |
| 现行依赖与客户端验收归属 | resume T-158；重读 T-156/T-157 的 status、verification 与当前 HEAD | observed | My-Researcher `f5fc5c37`，2026-11-17 | T-156 的旧客户端项已撤出而未执行，当前是 API/固定交付验收；T-157 完成范围排除 UI。T-158 的 `first-client-path` / `lifecycle-and-tool-review` 负责新客户端验证，不能以领域测试代替 |
| 开题确认后的治理核对 | 经 map dry-run 后应用 F-002 映射；scoped sync 先预览再应用；task lint、精确 ID 查询及 `git diff --check` | passed | 2026-11-17，`f5fc5c37` 上的 T-158 开题文档/投影候选 | 唯一有效 T-158，in-progress / F-002 / M-001，kickoff pending；项目图增量仅为本任务及派生视图，无运行时改动；D4–D7 及实际 UI 验证仍开放 |
| 自动推进决定与 mock 授权 | 读取用户当前明确回复 | accepted | 2026-11-17，当前会话 | D4 已决定，授权先制作独立 mock；不代表接受 mock 或具体 t3code 复用路线 |
| 浅/深五状态静态 mock | Chrome 逐项切换两个主题和五个研究状态；核对实际可见论文/面板阶段、通知、字体及单主题宽度；检查研究判断、写作材料和紧凑布局截图 | passed within artifact scope | `/Users/yurui/Desktop/html-communication/paper-workspace/index.html`；SHA-256 `577c31e0d03f92f786d1631eecb86fd12857869b0d97daaa3bb5c73ffbc45090`；2026-11-17 | 1560×1100 桌面正文 16px / 元信息 12px；390×844 模拟视口正文 15px、单主题均无横向溢出。五状态与对应阶段一致。原生控件可操作、命令按钮禁用；零脚本、零远程加载资源。只证明静态设计产物，不证明后端、实际恢复或研究效果 |
| 系统外观及并排对照 | 分别模拟 prefers-color-scheme light/dark；选择系统模式；2600×1160 下核对两个主题的相同内容及边界 | passed within artifact scope | 同一 SHA-256 的 HTML；Chrome 原生主题与视口模拟 | 系统模式分别选择正确主题；并排状态左右各 1274px，应用高度均 1016px，正文均 16px。窄视口的并排区域允许局部水平查看，不挤压为不可读的小画面 |
| 文字配色抽查 | 从实际 DOM 的前景/背景计算正文、辅助信息、主要操作三组对比度 | passed for sampled pairs | 同一 HTML；浅/深主题，默认研究判断状态 | 三类抽查最小值分别为 7.84:1、4.56:1、6.38:1；只覆盖这些配色组合，不构成全界面无障碍审计 |
| Mock 可恢复产物与旧界面对照 | 检查原目录单文件、UTF-8、唯一 ID 及稳定预览位置 | observed | 同一 HTML；`previews/research-review.png`、`research-review-dark.png`、`theme-comparison.png`、`writing-materials.png` | 直接更新原文件，预览均在仓库外；31 个唯一 ID、无冲突。旧桌面运行画面对照仍未采集，保留空位和明确标注，不以旧 mock 或重绘冒充运行界面 |
| 最新参考与修订授权 | 只读核对 t3code `680152e2` → `ea6d3fc30f` 的 UI 差异与实际字体/主题/组件消费者，读取用户“按照建议继续” | accepted revision | 2026-11-17 当前会话；参考 apps/web tracked worktree 无改动 | 当时仅授权修订；视觉认可见下一项。未决定 t3code fork/仓库组织或生产实施 |
| 定稿界面 / A2（初版，已由 2026-11-22 完善版替代） | 用户明确“可以先按照mock定稿”；重新核对原 HTML 的 SHA-256 | superseded by 2026-11-22 refined mock | 2026-11-18 当前会话；原 `paper-workspace/index.html` SHA-256 `577c31e0d03f92f786d1631eecb86fd12857869b0d97daaa3bb5c73ffbc45090` 原样保留 | 原文件未修改并原样嵌入完善版对照页 Panel A；当前界面实现匹配基线已更新为下述 2026-11-22 完善版 |
| 完善版 10 状态双平台静态 mock | 无头 Chrome 覆盖 `1800×1080`、`1520×900`、`1440×860` 笔记本高度及 `2440×1080` 并排视口，逐项验证 10 状态、浅/深主题、macOS/Windows 切换、悬浮框展开/方案 A 收起胶囊、三层进度树下钻、材料无横滚轴与 `5px` 轻量纵滚轴、纯 CSS 头像菜单点击外部收起（真实 CDP 鼠标点击）及静态卫生检查 | passed within artifact scope | `/Users/yurui/Desktop/html-communication/paper-workspace-review/index.html`（Panel B）；SHA-256 `0330cb17c2fe7b7d47fa7b7acde354d99c4cc06b6206e3ec3fab038b0b7acb3c`；2026-11-22 | 全视口 `outerOverflowY/X: false`，卡片与输入框右缘对齐误差 `0px`、侧栏与悬浮框间距对称（`198/198`、`58/58`、`24/24`）；`.file-pills` 无横向溢出；头像上浮菜单距触发器 `4px`、真实点击聊天区/侧栏即折叠；左侧顶部 `⌘ N / ⌘ K / +` 右缘对齐 `237px`；零 `<script>`、零外链、零重名 ID 与未使用符号。只证明静态设计产物，不证明后端、运行时或真实恢复 |
| D6 阶段/工具呈现与完善版 mock 接受 / A2 | 多轮迭代审阅后用户确认全部细节（三段三层进度树、独立「实验」Tab、取消左下角工具区、无横滚轴、Windows 适配、头像菜单去路径与点击外部收起）并指示同步任务文档 | accepted | 2026-11-22 当前会话；`paper-workspace-review/index.html` SHA-256 `0330cb17c2fe7b7d47fa7b7acde354d99c4cc06b6206e3ec3fab038b0b7acb3c`；预览位于 `paper-workspace-review/previews/` | D6 与新版 D9 已确认，A2 保持 accepted；仅代表设计基线与任务文档同步，D5/D7 实施规划与生产代码修改尚未授权 |
| 仓库内现有 agent/desktop 基础盘点 | 只读检查 `apps/desktop/package.json`、`apps/desktop/src/main/main.ts`、`apps/backend/src/services/topic-selection-codex-app-server-client.ts`、`apps/backend/src/routes/topic-selection-mcp-routes.ts` 与本地 `t3code` 包结构 | observed | My-Researcher `4610ec37`；本地 `t3code` 目录，2026-11-22 | 确认仓库已自带 Electron 30 + React 18 + Vite 5 桌面壳、Fastify `/topic-selection/mcp` HTTP/SSE 端点及 `codex app-server` JSON-RPC 客户端；`t3code` 为 33+ 包 Effect-TS / vite-plus / Rust monorepo。仅用于支撑 D5 路线讨论，不代表路线已定 |

## Outstanding verification

- `alignment-review` — Phase 1，A1。开题范围、D1–D4、D6、D8 与 2026-11-22 双平台完善版 mock（D9）已获接受；仍需对齐 D5（复用路线）与 D7（首发切片、首发 provider、旧入口替代与 macOS/Windows 打包边界）。Evidence: 用户明确回复与相应决策/场景记录；Condition: 下一步实施规划对齐 D5/D7；Owner: T-158。当前 mock 接受不等于 Phase 1 已关闭或实现已获授权。
- `mock-and-reuse-review` — Phase 2，A2/A3。已完成 10 状态双平台完善版 mock 认可；剩余证明 D5 复用路线、首发 agent、会话-论文身份模型与双层上下文边界有据可查，并把完善版 mock 的 10 个状态、三层进度树及流内决策/审批动作绑定到实际 owner。Evidence: 2026-11-22 已接受 HTML（`0330cb17...`）、用户路线选择与契约核对；Condition: Phase 1 的 D5/D7 决策足以支撑该审阅；Owner: T-158。旧运行界面对照仍缺失，不能替代新客户端验证。
- `first-client-path` — Phase 3，A3/A5。证明首条论文会话路径在 shipping 配置实际客户端中能推进、停在人审、接受精确决定、继续及恢复，双层上下文正确，失败/歧义不重复执行。Evidence: 具名客户端/后端候选、构建/开关/角色/业务状态、实际路径记录与相关 focused checks；受控回复和真实模型效果分别标明。Condition: Phase 2 通过、实现及相应运行/构建已获授权；真实模型/费用部分另需既有或明确授权；Owner: 本任务。首次路径可用即执行，不推迟到迁移结束。
- `finalized-ui-match` — Phase 3，A2/A3。证明首条切片的实际客户端在浅/深主题、macOS 与 Windows 双平台顶栏/快捷键、代表性桌面与笔记本视口及悬浮框展开/收起态下，与 `/Users/yurui/Desktop/html-communication/paper-workspace-review/index.html`（Panel B，SHA-256 `0330cb17c2fe7b7d47fa7b7acde354d99c4cc06b6206e3ec3fab038b0b7acb3c`）的已定稿布局、三层进度树、无横滚轴/轻量纵滚轴及已实现状态一致；明确样例内容和实际业务数据的差异。Evidence: 配对的客户端版本/配置、相同视口与状态截图及差异处理；Condition: 首条切片可运行时立即执行；Owner: T-158。用户路径验证不能替代此项。
- `lifecycle-and-tool-review` — Phase 4，A4/A5。证明新外壳的扩展阶段、必要辅助工具与既有 owner 的来源/currentness 和人工操作一致，换会话或重开不丢研究上下文。Evidence: 明确的覆盖清单及客户端恢复/来源检查；Condition: Phase 3 通过，相应领域与 T-156 后端/API 证据适用于接入版本；Owner: T-158。客户端交互由本任务验证，领域事实引用 `pi-writing-api-delivery` / `integrated-hf-preparation-to-writing`；旧 `pi-writing-client-walk` 已撤出而未执行，不作为仍等待或已通过的依赖。
- `migration-and-product-boundary` — Phase 5，A6。证明已接受的旧入口退出范围、用户数据/配置恢复与回退可行，且打包依赖和未交付边界准确；相关检查/文档与实现一致。Evidence: 配对版本、能力/迁移覆盖、恢复结果及产品化边界审阅；Condition: Phase 4 完成、D7 确认目标范围及环境；Owner: 本任务。若后续选择实际部署环境，须在实施前新增该目标环境的部署确认项，不预造安装包或发布结论。

## Deployment changes

- None — 本次只新增任务记录及治理投影；无生产代码、Prompt、DB schema、开关、密钥或部署变化。未来运行时增量与目标环境在对应路线确定后记录，不把 t3code fork、内置数据库或安装包交付当作已批准方案。
