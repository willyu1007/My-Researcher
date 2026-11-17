# Phase 5C：真实 EF → PI → 固定写作验收

用户本轮“接受”对应原审阅包 **410e9cacb8b11a35f25940670632f34ea6b3e89b22bd5a9d40713a624a1dbb56**。接受的是该固定比较的原生解释及受限弱 Claim，未接受统计显著性、泛化、多 seed 稳健性或普通 LLM 研究准备编排。机械闭环沿原授权执行，没有追加 HF Job 或 LLM 请求。

本文件记录原始接受与固定数字。当前能力关闭部署已由356b27c2更新至质量修复候选edb71bee；原交付身份、数字、来源和费用未变。后继代码检查、重启/重放与清理依据见[质量复核记录](post-closeout-quality-and-cleanup.md)。

## 原生身份与数字

| 环节 | 已核对的 owner / 冻结身份 |
|---|---|
| PI / Cycle | `implementation_project_d075de1a-b2b9-42e9-8558-40369facf08a` / `validation_cycle_601dd438-2cc6-45bd-8340-3b333cec0cb9` |
| 接受的 preparation | `pi_preparation_0a6962d4-883d-4fb6-8d2f-c54482455f2b`；preview `60576ad1…`、source `b2b10278…`；原 WorkOrder revision `8744a51d…` |
| 真实科学 Run | `ef_run_v2_0d908e99-d415-445e-9e8e-eefa500c3868`；manifest `sha256:ab7e8dbc9e1352dd7590c142d63a65188196332d31c4763742ee252ec3578517` |
| 解释 / proposal | `pi_scientific_invocation_bd07483b-f8e5-473a-9c2d-180323ea6a6f` / `.final`；proposal hash `a9695cb2c378504cce950c0464f125d938f3b5cdb756b2e3d1702e7c566cbfca` |
| Closure | `pi_validation_cycle_closure_v2_11846891e0dd9a5bcbd52769392d26389bd48bd1d3f7651aec473394e4ca4798`；稳定 key `phase5c-agnews-scientific-closure-v1`；positive |
| ResultPacket | `pi_scientific_invocation_bd07483b-f8e5-473a-9c2d-180323ea6a6f.packet`；hash `sha256:4d118c46357d746ed11d35f9432459c350dff6fcb0759b16bbe3873ca15ea8b6` |
| Claim / Dossier | `claim_phase5c_agnews_fixed_difference_v1` / `dossier_phase5c_agnews_fixed_difference_v1`；原生强度 **tentative**；Dossier ready_for_writing |
| WritingEntryPacket | `writing_entry_packet_dc4df17d8e15d3be51933b8ff9eab7c1afae0642132b3129bed7c4bfc2c5d189` |
| delivery hash | `sha256:19ff6df5702ac220080b18af305faa69b166c6cf586de6d7f6b5114c3ea8cd5b` |

| 固定行 | 原生整数 ppm | 确定性显示 | 取数 |
|---|---:|---|---|
| base-zero-shot | 386000 | 38.6000% | 合格基线 Result 的 exact observation，test n=1000 |
| lora-r8 | 905000 | 90.5000% | 合格 LoRA Result 的 exact observation，test n=1000 |
| difference | 519000 | 51.9000 个百分点 | 已验证 comparison.raw_effect；不从解释文本或两项显示值反推 |

原科学设置与代码 pin `d012c5f361df33b19832b968c6798895a910a259` 不变。数字/observation ID、ordinal、内容 hash、Result、sealed ScientificSourceManifest、Run manifest、TaskSpec/协议与接受 preview/binding 逐项对齐。JSON/CSV 直接读取固定快照，原生 reader 校验 schema/content hash。provider locator 为已封存的 `result-manifest://sha256:…`；原 HF commit/path/raw hash 属 T-154 单独的操作审计，不能声称写作 JSON 内含原下载 URL。没有独立重算未保存的逐样本预测，也没有逐资产完整 body/readiness 的公共读回断言。

## 接受及限制传播

原 Claim 文本 SHA-256 **6d11f057807535f46a7f86b095748d2342b2173b2525d7e4fd5be5dfb814aef6**：

> 在本次固定 AG News 两格比较中，LoRA-r8 减去未适配基线的 exact-match accuracy 差值为 +519,000 ppm（+51.9 个百分点），超过预设 +20,000 ppm 支持阈值。此结果只描述该固定比较，不声称统计显著性、泛化或复现稳健性。

自然语言“弱”映射既有 API enum `tentative`；`weak` 初次请求被 400 拒绝，随后按原生契约更正，没有重复效果或引入新枚举。Claim trace 使用真实 REU；六条原文单元仅作 planning context，不伪造 assertion 支持。原生 Closure/relay 产生 ResultPacket，未手填 Packet/数值。

模型的五条 warning、空 assertion refs、`failed_runs_retained=false` / `failed_runs_accounted_for=false` 原样保留。Dossier 另存三项真实失败/取消诊断 Attempt 引用作为工程历史；它们不是科学反驳，也没有被补写成模型已审阅。partial 来源覆盖、rights UNKNOWN、污染不明及单一固定比较限制持续传递。Codex 手工准备保持 `created_by=llm`，不伪装普通研究 LLM 编排或独立多角色审阅。

## 验收与恢复

| 检查 | 决定性结果 / 基线 |
|---|---|
| 原生命令 / 同源交付 | Closure、Claim、Dossier、WritingEntryPacket 和 JSON/CSV 全链通过于 **9562c22b**；无新 HF/LLM 请求 |
| 拒绝 / 重放 | 调用方自填数字 400、错误诊断 Cycle 409、错误项目读取 404；包 inventory 不变；Closure 同 key 返回同 owner |
| 实际重启与关闭能力恢复 | 包/JSON/CSV 不变；WritingEntryPacket completed replay 与已关闭 Cycle 原解释 completed replay 相同；实际调用计数仍为 1 |
| 最终候选配对 | **356b27c213bf5b0664a5fd0bc99b2f49eb3f4409** 仅由 9562c22b 更新生成参数清单，使其反映已存在的原生输出上限；2368 blobs、离线锁定依赖、Prisma 生成与清单 freshness 通过；启动/独立重启后 **62 项读取逐项相等**（37×200、24×422、1×409） |
| 候选完整 backend suite | **505 total / 426 passed / 79 conditional skipped / 0 failed**，61.5秒；原 manifest freshness 排除项已关闭。此结果属于隔离候选，不冒充 main 的全仓验收 |
| main 保留测试 | **11a0498a**；原完整写作 HTTP case 补齐当前 N7 来源、catalogue、逐 key/预算 Human 冻结与 worker current-source 检查；PostgreSQL 17 / 86 migrations 随机 nonce/marker 库 **12/12**，来源/义务检查 **13/13**，backend typecheck 通过；测试库/容器已移除 |
| 复核 | 作者及原独立 reviewer 续审；无待解决 Must/Should；生产来源、预算、科学门未放宽，共享 fixture 默认语义不变 |
| 手工 API 契约 | 维护操作索引覆盖实际 Motive/Board/Trace/Cycle/Human/Claim/Dossier/交付入口；注册路由相同，六项实际下游请求通过 deployed 与 main AJV schemas。main 新增可选 N7 Claim 字段未混入本部署；不宣称 aggregate OpenAPI 已覆盖全部旧手工入口 |
| 最终恢复备份 | `t154-final-evidence-20261116T175919`；全 archive 10,645,557,095 bytes，SHA `7c68d5717c1d344ac97a28e6c5cab6892ee5aa4d94f282756fdee4f1ed449730`；包含本轮付费结果至固定交付、86 migrations/272 表及 12 外部源文件 |
| 有界 restore | 恢复 **119 PI/EF 表数据**，数量及首三行 canonical JSON 摘要与源一致；恢复库 **9 项原生 immutable GET** 与当前实例相同；owned shadow DB 移除。不是第二次完整 272 表数据/post-data 约束恢复；原独立 full restore 证据仍分别保留 |
| 费用 / 静止 | 六项 HF reservation 全 settled，累计 **110192 microUSD = $0.110192**，active 0；解释一调用6538/4236tokens、reported $0.055436，含旧 embedding 累计 reported **$0.06452027**，另保留 $0.15；均低于原 $3/$1，上述值不是平台最终账单 |
| 明文 / 队列 | 最终 8 张相关表1681行、403份受限日志/receipt 对两枚已知 HF 凭据精确匹配为0；文件0600；PI/EF outbox 已投递，provider 命令均终态，无可恢复采集作业。只证明该范围及这两枚已知值 |

最终运行后台及本轮所有能力开关关闭，静止配置 SHA `4c211f0f4e5c2d0ce147b4129854975a7727a8040dce628d100d7a20a4f6072c` 不变，无迁移/秘密值变化。授权读取 API 在其开关关闭时预期 **409**；最终账本 census 为只读行政核对，不能写成关闭开关仍可 GET 授权详情。

## 证据归属

T-154 保有原真实供应商、预算、诊断/科学执行与 Claim/Dossier 验收；T-156 消费同一运行，持有准备接续、单次解释、固定数字交付和自身部署恢复验收。UI 与普通模型驱动的完整研究准备编排未在本任务验收。

受限原始证据位于 named-local `state/phase5c/scientific-closure-delivery/`；最终配对在 `state/phase5c/final-candidate-pairing/`，最终备份 manifest 指向私有备份目录。它们是核对凭证，不是第二套业务工作流。恢复始终先读原生 owner、原命令和既有回执。
