# Phase 5C：原科学 Run 的真实 HF 结果

实际执行基线 **adab0086**，同一 project/envelope **38be4cfc**，原 Run **0d908e99** / manifest **ab7e8dbc…**，原 preparation **0a6962d4** / revision **8744a51d**，私有科学代码仍固定 **d012c5f3**。没有重建科学 Run、调参、改 seed 或补买科学 Attempt。

| 单元 | Attempt | HF Job | 原生状态 |
|---|---|---|---|
| base-zero-shot | `de8d7856…` | `6afabffa23985fb9cd8458cd` | succeeded；collected，含 real_provider_result_envelope / scientific_result_manifest |
| lora-r8 | `d0d5004f…` | `6afabffb29dd05ff0369dc9f` | succeeded；collected，含 real_provider_result_envelope / scientific_result_manifest |

自动确定性接续生成两项 source-bound Result（`9c83f32d…` / `9107818a…`），整批报告 **ef_scientific_validation_report_v2_ead7dfb25b54846aae1f4acce409d845a4f56ab32c98d2d82bc17be35d376e0a** / validation hash **sha256:9c9209de083d53d10665a46d63620bb941e0569310432cd4ab2553f8100a2701** 为 **passed**，metric 和 comparison rule 均通过；合格证据已原生回流，精确科学 Cycle 的 handoff 为 interpretation_ready。比较事实 **ef_scientific_comparison_fact_v1_240f379d8216e0b93ede019f881d8b6736dd7a0fb6e6f90a187390ded849765b** 记录 LoRA−基线 **519,000 ppm（51.9个百分点）**，按已接受 ±20,000 ppm 规则为 supports_registered_expectation。这只是该固定任务/样本/seed 的方向分类，准确率提升不是工程通过条件；不证明统计显著性、泛化、多 seed 稳健性或新颖性，也未接受 PI 解释或论文结论。

原生 HF 账本已结算到累计 committed **110,192 micro-USD（$0.110192）**、remaining **2,889,808**、active=0；它保留首轮失败/复验费用，不宣称等同 HF 发票实付。全部六个 HF Job 已终结，原两次失败 Attempt 保留。原静止 env **4c211f0f…**、后台关闭已恢复；没有应用 LLM 调用或科学重试。

后续只沿这一科学 Cycle/branch 的既有解释、closure、Packet、Claim/Dossier 和 T-156 固定 WritingEntryPacket 继续。实际输入费用资格与完整 native 取数追溯尚开放。实际检查又发现 handoff HTTP 把服务端请求序列化成空对象；T-156 最小修复候选 **9562c22b** 已 red→green、6项检查/typecheck通过，并在静止 named-local 配对/重启、55项读回核对中只改变预期命令体，无来源/owner/迁移/HF/LLM变化。

本任务隔离代码已收敛到主分支 **f8691ac4**（6770c412 + adab0086），保留主分支 N7 safeguards。定向25项/类型检查、随机标记独立 PostgreSQL 上科学/诊断准备恢复2项通过；独立审查36项通过，无Must/Should。默认关系测试中的12项跳过不计通过；两项选中关系测试在真实独立DB另跑通过。两个既有广泛套件限制未被宣称解决。当前部署采用隔离候选链，未把其他任务的后端/界面改动带入目标。

受限证明：运行根目录 `state/phase5c/jobinfo-correction-revalidation/` 的 science-start/progress/terminal-check、science-static-restoration；修复配对证明 `state/phase5c/scientific-handoff-serialization/deployment.json`。输入/数字均来自规范HTTP与真实provider封存，未用业务SQL伪造结果。
