# Phase 5C：固定 CPU 诊断候选配对与材料核对

状态：2026-11-16 完成 **6770c412 的 named-local 关闭能力配对**及固定三文件上传。T-154 持有本证据；不代表真实供应商验收或 T-156 A7/A8 已通过。用户本轮“继续”承接上一回复明确列出的候选配对部署、固定文件上传与独立诊断审阅准备；操作未扩大到开关、后台、业务写入或作业提交。

## 实际部署与恢复边界

| 项目 | 已核实事实 |
|---|---|
| 新候选 | `6770c412d589b37bfd3d13f3a6b5df2c31fae90f`，隔离于 main 的其他开发改动；原应用 `8b47c17c6273042a32456cbae6a6bb2084c94494` 保留 |
| 配对 | Git archive 的 2,368 个导出 blob 精确匹配；两项既有 export-ignore 除外。backend/shared/OpenAPI/两 workload/.ai/llm 配对；离线 frozen-lockfile 安装及 Prisma client 生成成功 |
| 不变范围 | schema、全部 migration、锁文件、`.ai/llm` 和旧科学 workload 与 8b 相同；本次无构建、迁移或业务写入 |
| 静止配置 | `runtime.env` SHA-256 `4c211f0f4e5c2d0ce147b4129854975a7727a8040dce628d100d7a20a4f6072c` 原字节不变；HF intake/control/authorization、continuity、自动采集/模拟关闭，background=false；旧 cutover/local 值保留 |
| 启动与重启 | 旧进程优雅停止、新应用启动并再次优雅重启；实际 PID `67924`、监听 3000、候选/launcher/cwd 匹配；健康 HTTP 200 |
| 历史与已接受准备 | 切换后和再次重启后，**51 项 GET 均与切换前 deep-equal**：27 项 HTTP 200、24 项模拟 reader 对真实 Attempt 的预期 422；不能记为 51 项成功业务读取。旧 receipt/科学状态保留 |
| 关闭门 | 导出 app 的关闭能力 preview 返回 409 / `EXPERIMENT_CONTINUITY_DISABLED`；读取新诊断模板 hash 与旧科学 hash 通过。没有启用原生 preview |
| 持久状态 | 86 migration / 0 未完成；preparation=1、解释 invocation=0、authorization=0、Attempt=26（历史）、未终结 provider command=0、PI pending/leased=1，前后不变。唯一 pending 是原科学 WorkOrder 事件，尚未 drain |
| 双凭据 | 原 Jobs/writer 文件引用及权限不变，均 0600，writer 父目录 0700；无明文进入业务库、命令输出或本证据。Jobs 轮换仍按用户决定暂缓 |

新 launcher SHA-256 为 `736d7bc90ec3eb96acb6bbb076e9d70e78e22ee0c71013acc3af4cf319ccb3f4`。运行根目录的 `state/deployment.json`、`state/backend.pid` 和私有操作文档已同步实际候选/进程及当前源备份。失败恢复以保留的旧 launcher/8b release 为应用回退点；schema 与业务内容未变，不执行 DB 回滚。当前源恢复证据仍为 T-154 `0a02fe51` 的 86 项迁移快照；它不覆盖未来诊断对象、Job 或输出。

## 已上传与精确回读

私有代码仓库 `WillYu1007/my-researcher-canary-code`，新 commit **`5b18ba612c4c7ee999e5fa6010e4b3dc6ddfc059`**，父 commit **`d012c5f361df33b19832b968c6798895a910a259`**。通过已登录的本机 Chrome 单次提交以下三个文件；随后官方 HfApi 以原 Jobs 读凭据按精确 commit 下载并 SHA-256 核对。新增路径集合精确为三项，所有旧 blob ID/size 不变。

路径均以 `workloads/hf-jobs-roundtrip-diagnostic/` 开头：

| 文件 | 字节 | SHA-256 |
|---|---:|---|
| `entrypoint.py` | 3,037 | `4fd8275de56bfee6763126120122bd435f645900d4e71cff89b97e34fdc91371` |
| `requirements.lock` | 135 | `f7f6ad0dafeca65ee7297d6e87f8d7861067fc08f8ff74627521d123345f4644` |
| `fixtures/fixture.txt` | 34 | `64052042518b848347c2b9ca96b87f057e3e189c152746369a39ddae9b5f2f62` |

**旧科学 preparation 继续引用 d012c5f3，不切换到新 commit。** Dataset `WillYu1007/my-researcher-canary-results` 仍为既有私有输出目标；这次没有上传 Dataset 结果。writer 的有效上传能力仍待真实诊断。

## 当前余额、镜像与价格

- 已登录 HF Billing 本轮读到 **Credits $10.00 / current-period usage $0.00**；未更改充值或支付设置。只读 Jobs 列表为 **0**。账户余额不是本项目可任意花费的授权。
- 诊断镜像固定为 `docker.io/library/python@sha256:e8c69d86735f6df3efa06b324694fe51f0422785f83a3bd463052636c2421944`，`linux/amd64`，Python 3.11.18；匿名官方 registry manifest/config 字节摘要核对通过。它是本次诊断材料提议，不替换已接受科学镜像。
- 本地 Docker 以该 digest 拉取并运行、无 HF 凭据注入：原 provider 的 `huggingface_hub==2.2.0` 安装、`hf upload --help`、固定 entrypoint 参数解析通过；容器已删除。第一次辅助 probe 在安装成功后检查了实现未使用的不存在 SDK 方法而失败，改为实际 CLI 表面后通过；没有产品代码修复。镜像本地缓存保留，无临时任务脚本、上传暂存目录或下载凭据缓存残留。
- 本地 probe 不调用 HF API、不运行诊断主体、不创建产品对象；不证明 HF 的镜像启动/挂载、网络、writer、取消或计费。provider 原有安装固定顶层 SDK 版本，并非完整传递依赖锁，此边界不因本地检查通过而消失。
- 当前公开硬件 API（`2026-11-16T05:49:59.129327+00:00`）返回 CPU **167 micro-USD/分钟**、T4 **6,667 micro-USD/分钟**。按原预算算法整分钟预留：CPU 两格各 1,200 秒共 **6,680 micro-USD（$0.00668）**，T4 两格各 3,600 秒共 **800,040 micro-USD（$0.80004）**；合计 **$0.80672** 是此快照下的超时预留估算，不是实际费用或 standing authorization。执行前重新核对价格、余额、已提交/预留账本和 $3 剩余额度。

## 证据位置与未完成项

受限目录：`/Volumes/DataDisk/Data/Runtime/My-Researcher/named-local/state/phase5c/diagnostic-candidate-deployment/`。`deployment.json`、pre/post/restart 51 项读回、前后 operational census、HF 上传核对、镜像 pin/local probe、当前报价和冻结研究上下文分别保存原始证据；无第二套产品业务权威。

配对检查点尚无诊断 Cycle/preparation/HumanConfirmation、standing envelope 或 Job。其后的[独立诊断框架](phase5c-diagnostic-cycle-human-review.md)已获用户接受并生成 Cycle c0405643；三开关原生 preview/restart/restore 已通过，[具体 preparation 包 c711a151](phase5c-diagnostic-preparation-human-review.md)待独立接受。仍无诊断 preparation/HumanConfirmation、envelope 或 Job。后续精确原生 preview/preparation、受控 drain/真实执行及科学/PI/固定写作验收仍各有原门。两项已复现的旧基线套件限制继续见[离线资格](phase5c-diagnostic-offline-qualification.md)，不写成全套通过。HF 累计 $3 / 应用 LLM 累计 $1、已发生 LLM $0.00908427 与 held $0.15 reserve 均不变。
