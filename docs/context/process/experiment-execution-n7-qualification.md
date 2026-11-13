# 实验执行记录：N7 来源与确认访问资格

本记录保存批次 3 的实验执行审计与受控证据，含 HF 权限边界和替代路线。[选题管理的移交与发布规则](topic-selection-research-stages.md)

研究者已确认 D1–D7 映射。下表保留已定位的入口及当前实现状态：

| 实际路径 | 最早可控边界 | 当前结论 |
|---|---|---|
| 托管确认输入 | EF real-provider worker 首次允许创建作业前。HF payload 将固定 revision 的输入构造成只读 volumes，创建作业即把材料交给外部环境。现有 AG News canary 在 `entrypoint.py::main → load_rows` 读取 Parquet | pin 证明输入版本，不证明访问发生在确认协议冻结之后。若执行使用外部可独立访问的副本，必须另有可信访问证据，不能据作业记录追认。Canary 仅定位托管通道，不是 N2-R 确认实验 |
| 托管确认结果 | worker `collect → HfJobsExactResultReaderV1.readExactResult` 是本地管控下的实际结果读取；作业产出的原始文件也可存在于外部结果仓库 | 输入、结果两侧都需受同一确认协议约束。收集前再验冻结及数据版本，不能用收集时间替代首次数据访问。已提交作业仍允许安全回收，审计不合格的结果不得取得确认资格 |
| N2-R 离线测量 | 现有桌面 query-margin 的 `check-readiness.py::audit` 和 `reader-replay.py` 在首次读取 `d1-cases.json` 与审计/真值前；后者加载后运行 scripted consumer 与账本检查 | 当前是诊断回放，fixture 和真值直接可读，不能作为独立确认。受管 CLI 把 D2–D4 检查置于装载前，并绑定材料、运行批次及账本合同。确认用途须另用可审计隔离分区。产品内 TopicSelection OfflineEvaluationReplay 衡量流程回放，非这条科研测量入口 |
| N7 → 准备 | Prisma preparation context 从项目 intake、晋升快照和当前 N7 检查点重建来源。核对契约 ID/版本、冻结包与人审目标哈希、answerability plan 归属及冻结的依赖/缺口 | 现行原生条目（未解依赖、已知缺口、依赖风险、早期检查）与 N7 版本及快照哈希一起进入准备来源哈希。它们仍是源事实，D1–D7 的行动级证据验收另行闭合 |
| 准备 → 入队 → 首次提交 | Preparation receipt 将来源哈希带入 `admitPrepared`。托管 intake 和 worker 首次创建共用准备检查，重新解析 N7 并比对凭据及当前分支 | 缺绑定、缺当前 N7 来源或来源漂移会阻断新入队或首次创建。旧凭据若未包含该来源，需要重新准备并获现有流程确认。已登记启动的幂等重放及已有作业的收集、取消和恢复沿原路径 |

**受管离线入口。** `apps/backend/scripts/run-n7-offline-access.ts` 从已接受的准备凭据重算当前 N7 来源。操作人使用既有 Human confirmation 记录确认 `n7_access_protocol` 的确切摘要、目标项目和协议 ID。协议列明分区、各动作的文件、输入内容摘要及证据文件摘要。操作人预置由受管读取者独占的访问账本，账本应覆盖分区自建立以来的访问。诊断回放只接收经过核验的副本，在临时目录运行既有 `check-readiness.py` 或 `reader-replay.py`。桌面的直接执行只具诊断用途。

受管回放调用方式如下。确认数据和结果分别使用 `confirmation_data`、`confirmation_result`，省略回放根目录和脚本参数。两者均返回含 released、D5/D6 回执及 Base64 files 的 JSON。阻断时 files 为 null，退出码为 1。预检可用 confirmation_data_preview，未冻结时将 Human confirmation 参数设为 -。结果读取旧的数组输出已替换，调用方须消费带回执的对象。

```sh
N7_MANAGED_ACCESS_JOURNAL=/managed/access.jsonl pnpm --dir apps/backend exec tsx   scripts/run-n7-offline-access.ts offline_measurement /managed/protocol.json HUMAN_CONFIRMATION_ID   /managed/replay-source reader-replay.py
```

首次读取前，受管入口在账本锁内复核人工冻结时间、现行准备来源、共同 N7 身份、访问顺序及证据文件。读取前先落盘记录。所有结果读取（含兼容 read 调用）还要求精确分区与输入 pin 的数据已成功放行，且历史中的结果首次读取严格晚于数据放行；缺来源或顺序不合格时不读取、不追加事件。协议在冻结时限定结果位置，结果产出的实际评分账本及产物来源仍须在采用结果前核验。旧访问早于或等于冻结、协议切换、或已用于探索的同一材料都会阻断确认释放。对未纳入账本的共享目录、外部副本和历史访问，仍不能授予独立确认资格。

| 义务 | 完成证据与本单元覆盖 |
|---|---|
| D1 模型与环境 | 新入队的 D1 回执绑定共同 N7 身份和实际执行元组，首次提交再核验当前来源、配置及授权。此入队回执不证明外部平台确认访问已合格 |
| D2 材料 | 来源、材料清单、语义检查及生成/解析器版本。受管离线测量和确认数据释放要求人工冻结的 D2 文件摘要，实际读取时校验材料摘要 |
| D3 接口与账本 | 冻结 I/O、来源校验、缓存隔离、计量与预算的合同及离线回放。受管读要求 D3 文件摘要。受管 N2-R 回放在交付输出前从逐调用 trace 重建分数和用量。真实模型或通用托管结果的采用仍需专属账本契约 |
| D4 探索批次 | 样本/种子、资源上限、停止与失败计入规则。受管离线测量要求确切 D4 批次证据，后续批次走新协议 |
| D5 确认采样 | 独立分区、样本及停止规则、功效或精度与实用阈值依据。受管确认读取要求确切 D5 文件摘要及早于访问的人工冻结 |
| D6 确认分析 | 估计量、比较族、错误率、控制及缺失/排除规则。与 D5 共用冻结，确认数据和结果访问均核验摘要和顺序 |
| D7 扩大主张 | 扩展域的对照结果、追踪链和批准的主张边界。ClaimCandidate 写入前核验扩展证据及人工批准的精确范围 |

托管端对 PI 周期中已有 confirmatory 标记的计划拒绝新入队和首次创建，并在收集前阻断结果读取。当前本地账本不能证明 HF 输入卷或结果仓库的首次访问，因此托管确认尚无合格放行路径。取消和状态控制沿现有路径。D1–D7 的文件摘要与人工冻结绑定，只证明受审文件的身份。检查员仍需判断文件内容是否足以完成该义务。

**已有执行节点回执。** 受管 offline_measurement_preview 可读 D2/D3/D4 待验状态。执行前重新核验经审阅的证据与材料，CLI 输出回执。采用动作另验实际账本。新入队的 D1/D3 由现有 API 返回，错误响应保留阻断原因。D1 绑定当前执行元组，D3 绑定原子预留动作。真实执行前继续使用原有来源、配置和授权复核。

**受管原生映射资格。** 原生目录与协议格式由[选题管理移交规则](topic-selection-research-stages.md#来源链核查与首个实施切口)维护。CLI 从既有 preparation 的已验收来源派生同一目录；映射参与现有完整协议哈希及 Human 冻结。受管动作在读取保护字节前核对条目覆盖、行动和单分区范围，以及每项到期证据的实际文件 pin；不接受项目引用替代实际文件。缺证的预检返回待验，申请放行则阻断；来源、映射、证据漂移或先访问后冻结直接阻断。到期原生 D2/D3 也进入确认访问的类别回执及放行前检查。成功历史保存目录摘要及原生义务 ID，旧记录保持原样。入队按下一段承接既有回执，D7 另由主张 owner 验收；不证明科学内容充分、外部访问独占性或完整批次闭环。

**入队原生资格与恢复。** 入队保留经准备 owner 核验的完整原生来源和准备 ID/来源哈希。非空目录要求 `n7_deferred_review`，以现有 `work_order_admission` 人工记录审阅 Run/manifest、业务键、映射、准备来源及预算授权。D1 核对精确 Run/WorkOrder，D3 核对固定授权并在事务中预留预算。D2/D4 仅接受可信 `N7_MANAGED_ACCESS_JOURNAL` 中同一准备来源的受管离线原回执；引用读取只看账本元数据，不新增保护材料访问，不接受调用者文件路径。报告内容与本 Run 的适配由精确 Human 审阅承担。缺证、来源/证据漂移或错范围在入队前拒绝。再次核验后按既有 consume-before-write 消耗批准；随后仓储/预算事务失败可能烧掉批准，未形成历史时重试须新确认。成功事件保存 `native_review` 及逐项 ID；同键必须携带原完整审阅，来源撤回或批准消耗后仍返回原历史，改动或省略审阅则冲突。保留原 intake/Run 前提，不把入队验收当作真实首次执行或托管确认访问的资格。本地环境的可选日志路径已列入环境合同，未实际配置、部署或调用模型。

**历史读回。** 新入队将原 D1/D3 回执快照随 created 尝试事件与预算预留一同提交。同 Run/原业务键重放返回 `recorded_obligation_receipt`，不新增验收回执或预算；仍受 intake 开关及 Run prerequisite 约束。旧事件不补快照。受管访问成功时将原回执、实际目标和已读字节摘要保存于完成事件，以快照摘要分组核验全目标，防止目标漂移、缺完成记录和同时间混组。预检/失败不保存已验收快照。

受管 CLI 可传 `receipt_readback /managed/protocol.json ORIGINAL_SNAPSHOT_SHA256`。第三个参数在此模式是原快照摘要，无须人工批准 ID。它只读取既有账本和原协议元数据，不连接数据库、读取材料或追加访问事件；返回原快照，不为当前行动授权。没有快照的旧账本不回填。账本须由可信访问 owner 独占维护；哈希不替代权限隔离或科学审阅。当前没有真实数据库重启或外部存储独占性验证。

**受管确认结果采用。** 使用 confirmation_result_adoption，传入协议 JSON、协议批准 ID、结果复核 ID。确认记录须在数据成功放行后由研究者签发，使用现有 work_order_admission 范围，目标和 reviewed source 指向 n7_confirmation_result（协议 ID），并绑定确切结果 SHA-256。结果格式和验收条件见选题管理过程记录。CLI 输出采用状态、回执和摘要，失败退出码为 1。原确认结果读取仍是访问行为。

**托管首次访问审计。** 现有 HF Jobs 提交只钉住输入 repo/revision/path，结果读取只钉住结果对象版本。它们无法确认外部副本、其他读者或同一分区历史访问的覆盖。已通过受控验证的审计合同要求可信访问 owner 提供从分区建立开始的完整历史，并绑定准备来源、冻结协议、run/cell、数据 pin 和结果位置。事件须连续且严格晚于冻结，先释放数据再读结果。托管 worker 回归验证了冻结前已访问时不会调用结果传输。生产仍以缺权威账本拒绝放行。启用前须由实际管理输入挂载和结果读权限的 owner 原子记录并放行，单独的摘要、工单时间或用户自报历史均不足。

**托管权限核查与路线选择。** 当前 HF 路径的权限和 N7 审计分别由不同节点掌握：

| 边界 | 实际掌权节点 | 原子放行核查 |
|---|---|---|
| 确认数据 | HF Hub 仓库 ACL 决定谁能直接读取。Jobs 服务按创建请求授权挂载，容器按需取文件。My-Researcher worker 可拦截本产品的创建请求 | 创建时间只能界定这条路径授予访问的时点。它既无法代表挂载后首次取字节，也无法覆盖此前由其他获权主体访问 |
| 确认结果 | 容器用 Dataset writer 上传。HF Hub 仓库 ACL 决定谁能读取；本地 result reader 用同一 writer 凭据定位 commit 并下载 | 私有仓库限制读者集合。当前 writer 与其他获权主体可以在本地 collect 之外访问结果。固定 commit 证明结果版本 |
| 平台记录 | HF 组织管理员可导出官方 Audit Logs，Download Analytics 提供下载流量统计 | 公开事件清单覆盖 Job 创建/取消和仓库管理，未列出逐对象首次下载或挂载读取。Download Analytics 明确不记录 repo/revision/file 且只覆盖 CDN 流量。两者均不足以在 N7 协议约束下校验、记账并放行 |

源码核对使用 `experiment-foundation-hf-jobs-payload-v1-service.ts` 的 `volumes` 和 writer 上传、`experiment-foundation-hf-jobs-transport-v1.ts` 的凭据路由，以及 `experiment-foundation-hf-jobs-exact-result-reader-v1.ts` 的 `paths-info → resolve/{commit}`。外部依据见 [HF Jobs 挂载](https://huggingface.co/docs/hub/en/jobs-configuration#volumes)、[组织仓库 ACL](https://huggingface.co/docs/hub/organizations-security)、[Audit Logs](https://huggingface.co/docs/hub/audit-logs) 和 [Download Analytics](https://huggingface.co/docs/hub/download-analytics)。本结论限定于当前接线与公开接口，未以账号特权或现场测量验证平台内部遥测。

| 可选路线 | 确认数据与结果权威 | 适用条件 |
|---|---|---|
| 首选：隔离受管执行器 | 独立的分区保管进程是明文和读取权限的唯一持有方。复用本地冻结与账本语义，在隔离 runner 启动或首次读取前由保管进程发放数据。结果先入受管目录，由同一进程放行给分析者 | 小规模确认且可控的本地或专用机器。须证明 runner、分析用户、缓存和备份的权限隔离。现有 CLI 能复用校验，不能替代隔离 |
| 保留 HF 算力：独立访问代理 | 数据明文保留在受管存储，由独立代理在协议校验后向单个已认证的 run/cell 释放。HF 只持不具直接明文访问能力的输入引用或密文。结果交到受管存储，或在写入 HF 前加密且解密权留在代理 | 需要托管算力。改用单次授权，移除确认性明文 HF volume 和可绕过读门的明文结果上传，证明作业日志、缓存及临时文件也不暴露确认内容 |

原子边界应设在独占控制的**授权发放**。在同一事务内读取当前来源和冻结协议、核验分区历史和精确 pin、以唯一键记录 release/read intent，再发放字节或可解密能力。返回后独立记录成功交付。若提交后响应丢失，保留原事件和同一动作身份，对不确定交付按可能已接触处理。不能承诺把远端实际收到第一个字节与数据库写入做成跨系统原子事务。进入实现验证的前提是定位唯一保管节点及新隔离分区，验收并发或重试只发一份授权、旧协议与错 pin 零放行、失败发放不解锁结果、数据先于结果，并证明直读/日志/缓存不可绕过。当前 HF 生产路径继续拒绝确认性放行。

**评分账本采用。** 受管 `reader-replay.py` 执行结束后，CLI 从冻结的用例及预算推导应有单元，从压缩逐调用记录重建分数、原始 notes、读出所见账本、缓存和计费 token。缺帧、汇总或读出漂移、未知用量、预算违规或失败单元会阻断合格输出。当前只接受该回放格式，输出明确标记为脚本诊断。现有材料核验为 32 个单元、776 帧，输入/输出 token 合计 1,015,038/32,792。实际模型、来源真值、设备计量及效应结论仍由各自的权威证据承担。

**D7 写入门。** 扩大主张通过 `boundary.scope_change=expanded` 和 `scope_extension_evidence_refs` 显式声明。现有入口也拦截部分明确扩展措辞。扩展证据须为版本固定、已闭环且绑定结果包的运行证据，并匹配 ClaimTrace 的范围及表述。Human confirmation 的 `reviewed_sources` 要包含 `n7_claim_expansion`、候选 ID 和 `hashClaimExpansionReview` 的摘要。摘要同时绑定措辞、强度、范围、结果包、扩展及支持证据和追踪引用。范围或证据变化必须重新确认。显式范围声明仍承担语义责任，自然语言规则只覆盖有限措辞。原有主张上限和禁止主张仍由现有门控执行。

当前生产主张入口还从严格 topic-context 读取原生目录，要求 `boundary.n7_deferred_mapping` 对非空目录逐项给出理由和处置；到期 D7 的 `required_evidence_refs` 只接受当前项目、固定内容哈希、v2 已闭环且绑定所列结果包的扩展 RunEvidenceUnit。映射包含在同一人工批准摘要中，写入前复核完整目录哈希。缺项、错范围、证据或目录漂移会在消耗批准及写入前阻断。引用形态不让 HTTP 读取任意本地路径，也不证明研究者的科学判断正确。原生 ID 与映射一起保存在既有 Claim 历史；普通有界主张不受无关 D7 阻断。入队原生映射已按上文承接，自动 Claim 生成与回放的资格另见入口清单 U06。

新的 D7 回执在同一次 Claim 写入中保存于已有 boundary JSON 的版本化内部元数据，公开读取时恢复为原回执和固定摘要引用。读回不会复核后补签当前来源；原时间、来源和证据保持原样。旧 Claim 不补回执，快照摘要漂移则拒绝读回有效回执。该序列化边界已受控验证，未进行实际数据库恢复或新的科研执行。

**2026-11-13 入口审计及本轮实施。** 逐项状态、证据及回执路径只维护在[选题管理入口清单](topic-selection-research-stages.md#剩余受影响入口清单2026-11-13)。首次 submit 现消费原入队快照并重核当前完整准备来源、目录及授权/预留，仍验证 exact payload/bundle。缺失、漂移、错范围，或当前非空目录仅有旧无 native_review 快照时，首次 create 前拒绝。原 Human 入队批准已消费时不重审。submitted 事件保存固定 `n7_queue_acceptance_ref`；丢响应后的纯发现/取消不产生新 create，元数据无效时保留恢复控制并记录未验证原因，不签接受引用。旧 LocalScript/直接研究脚本仅作诊断，不能借这些控制记录取得确认资格，旧科学 collect 继续封闭。

生产组合仍对标记为 confirmatory 的计划拒绝创建及结果收集；`assertN7HostedFirstAccess` 只有受控校验测试，未接生产访问放行 owner。未重新核查平台接口或现场权限，既有 HF 审查受原基线限制。

U01 的 `N7ConfirmationScoredResult@v1` 与 EF 的科学来源字节/结果格式尚无权威转换。新闭环及写作链保留 not_established，显式 independent_confirmation 用途拒绝；这证明不升级未验结果，不能证明正向采用已贯通。事后 Run/协议/结果哈希侧车不能倒补已发生的 provider collect 首次访问。研究者于 2026-11-14 选择 A：按现有支持范围闭环，保留本地正向采用，PI 独立确认仍阻断。原正向 PI 桥接要求退出本批范围，未标为通过；不另开科学源接入工程。实现 `ed5f4bf6` 已提交，Phase 8 只在这个支持范围内闭环，N7 配对迁移尚未启动。选题过程文件是这一边界的唯一维护位置。本轮仅受控测试，无模型、费用、真实科研数据访问或部署；现行 N7 准入不变。
