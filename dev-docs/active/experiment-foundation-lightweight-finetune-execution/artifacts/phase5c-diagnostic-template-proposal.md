# Phase 5C：固定 CPU 诊断模板最小补齐提案

状态：用户于 2026-11-16 明确确认，授权最小补齐、离线验收/审查、提交和重固定候选；已实施并离线限定通过，候选 6770c412；后续候选配对与固定三文件上传已通过，详见 [部署/材料证据](phase5c-diagnostic-deployment-and-materials.md)；原离线结果见 phase5c-diagnostic-offline-qualification.md。归属 T-154 的原 `real-canary-acceptance`，不转移 T-156 的准备接续/写作验收。事实依据为 T-154 `0a02fe51`，T-156 恢复依赖为 `76a21c45`。

## 问题与目标

固定候选 `8b47c17c` 的 provider 支持 CPU，但原生 preparation 只接受 `hf-ag-news-lora@v1`，渲染两格 GPU 科学训练。真实 intake 和首次 submit 必须核对独立 Human 接受、完成 receipt/current head 及当前 N7 来源。原计划的 CPU 私有代码挂载、writer 上传/精确回读和取消因此缺少合法的原生准备路径。

目标是补齐已有验收的轻量诊断准备，使真实副作用仍经过 EF Attempt、预算、一次 create 和原输出收集链。稳定工作流是验收目标，诊断不测训练效果。

## 方向与取舍

建议只新增一个固定模板 `hf-jobs-roundtrip-diagnostic@v1`，复用现有 preview → HumanConfirmation → receipt → 原生资产/WorkOrder → EF 的入口。

直接 HF CLI 提交无法验证产品 Attempt/费用/恢复链；借用科学 preparation 或把完整训练改跑 CPU 破坏精确来源绑定。通用自定义脚本/模板插件平台超出本次约束。两条都不作为替代路线；不删除真实取消或输出回读验收。

## 最小范围

1. 在现有 shared intent/schema 增加固定模板判别分支。CPU 仅允许该诊断模板，timeout ≤1,200 秒；原 AG News 分支继续拒绝 CPU。沿用现有执行意图与明确 Human 接受，不新增 API、持久状态或迁移。
2. 在原模板 mapper/materializer/service 内按固定 template ID 选择资产、bundle、图和 hash；保持 AG News v1 文件、mapper/hash 算法和 preview 内容原样。不是动态模板注册系统。
3. 增加独立、轻量的诊断 workload 与确定性小 fixture，代码/镜像/输入均固定身份。一个单元完成确定性输入检查并生成受现有输出契约约束的诊断结果，由原 HF payload 的上传步骤写入；另一单元有界等待真实鉴权取消。每格最多一次 Attempt，不下载 Qwen/AG News、不训练、不产生虚构准确率。秘密仅由既有凭据路由处理，workload 不打印环境或 token。
4. 为诊断准备独立 Cycle/branch/assertion 绑定，使用既有工作流诊断断言 `motive_assertion_7dc94edc…`，独立接受精确 frame/preparation。复用当前真实 N7/项目来源，不改旧科学 Cycle、receipt、binding、两格数或阈值。具体对象尚未创建。
5. 诊断使用独立 fixture、协议和指标，保留取消/不完整科学资格的真实状态。不得进入 AG News 两格比较、效果 Claim 或其固定写作数字；独立身份与既有 source/整批门需离线证明。若不改变现有科学/Closure 权威就无法满足，停止报告，不自动扩大修复。

不改 provider、预算算法、一次发送/create 栅栏、凭据回退、科学 validator/Gateway/Closure 语义、Prompt/模型或 UI；不接入 main 的其他改动。私有 HF 仓库上传及真实设计接受在后续具备具体文件/hash 时分别呈现。

## 离线验收与恢复

| 检查 | 必须证明 |
|---|---|
| 原科学链兼容 | 冻结旧输入仍得到 template `c76186a7…`、preview `60576ad1…`、source `b2b10278…`、semantic plan `b2269480…`；旧 receipt `0a6962d4` 可读、关闭能力精确重放复用原 owner；新增模板不会让旧来源失效 |
| 严格分支 | 诊断只允许固定 CPU/时限/载荷；科学模板 CPU、未知模板、任意脚本/参数替换、缺少独立接受或不匹配 binding 拒绝；shared/HTTP/OpenAPI 配对 |
| 原生准备与去重 | 诊断 preview/接受/中断恢复可经原 materializer 完成；相同 key 保持 confirmation/receipt/WorkOrder，来源或图漂移拒绝，不使用科学 receipt |
| 输出与取消 | 本地 fixture 输出通过原 parser/收集契约；受控 transport 验证原 Jobs→私有代码、writer→Dataset 路由，取消/不完整状态不冒充科学通过，不改变科学两格结果；真实效果仍待后续 HF 验收 |
| 原安全边界 | 复跑受影响的缺 writer 同 Attempt 恢复、创建歧义 discovery-only、不重复提交、预算/取消与秘密不入库/日志检查；只保留覆盖实际行为的必要用例 |

隔离于 `8b47c17c` 实施，离线验证和代码审查通过后提交、重新固定精确候选。没有部署/数据库效果时回到旧候选即可；不删除已接受的研究记录。新的独立诊断接受前，保留旧科学 hash、现有 86 项迁移和双 token 引用。

## 本次建议授权停止点

仅授权上述最小补齐、离线验收/审查、提交与重固定候选；**不部署、不启用开关或后台、不上传 HF 文件、不发行 envelope、不提交真实 HF 作业或调用真实 LLM**。

完成后呈现新候选、差异/离线证据、实际诊断文件及后续配对部署范围。具体诊断 Cycle/preparation 的 Human 接受、私有代码上传和真实执行窗口仍在各自具备完整内容时确认；本次规划不预先接受任何研究或科学结论。HF 累计 $3 / 应用 LLM 累计 $1、历史 usage/reserve、Jobs 轮换暂缓均不变。
