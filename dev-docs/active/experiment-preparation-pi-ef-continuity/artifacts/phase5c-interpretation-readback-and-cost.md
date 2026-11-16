# Phase 5C：解释接线恢复与发送前费用资格

固定候选 **9562c22b** 继承原 adab0086 的真实 CPU/科学结果。规范 `available-actions` 的 handoff 原本把服务端 `interpretation_request` / `replay_request` 序列化成 `{}`，使正常调用与恢复均缺失命令。最小修复只允许这些响应对象保留现有字段，不改变严格 POST validator、来源/预算门或 runtime 行为。实际注册 HTTP 路由 red→green 复现已覆盖初次和恢复命令；6项定向检查及 backend typecheck通过，审查未发现其他缺陷。两个文件已收敛到 main **a766737**。

静止 named-local 上，导出2,368 blobs、离线锁定依赖、配对 Prisma client/app preflight、启动与重启通过。**55项 GET** 仅出现预期命令字段恢复，其余内容无差异；watermark仍 `2f145d02…`。无迁移、Job、LLM或数据owner变化。完整科学报告 `ead7dfb2…` / hash `9c9209de…` 已 passed，原 Cycle/branch 的手动请求精确选择三项原生来源，未借用最新诊断 Cycle。

发送前费用资格以实际封存 report、已接受 protocol 内容及 source identities、原生 handoff request、实际生产 Prompt/schema构造核算保守上界：report3,877字节，protocol在contract ID最大长度下5,140，命令1,700，Prompt2,061，输出schema13,631；四倍总字节并额外32,768覆盖封装、转义、生成trace引用和framing，得到 **138,404 input-token上界**。上界低于272K长上下文计费门。完整渲染Prompt没有公开reader，本次没有声称独立读到了完整最终Prompt或调用token-count API；依据检查过的服务端构造及immutable输入推导，实际snapshot由现有runtime在唯一发送前落定，watermark发送时再次核验。

[官方报价](https://developers.openai.com/api/docs/pricing) 于2026-11-16核对：本路由 gpt-6.1-sol / standard default，无显式缓存写入/优惠计费假设。输入保守采用$2.50/百万token（高于普通$2），输出$10/百万；原生 **max_output_tokens=8192**。单次最坏 **$0.42793**；加已报告embedding **$0.00908427** 及保留准备金 **$0.15**，累计最坏 **$0.58701427 < $1**。这不是实际账单或最终token数。OpenAI设置读回 api_key_set=true；未导出/打印key，真实鉴权仍由这次调用验证。

接下来在既有授权内开启continuity及其既有admission/asset-authoring配对依赖的本地窗口、background/HF能力仍关闭，以规范API返回的精确请求发送一次ResultAnalysis。原生receipt/snapshot/dispatch fence保留；响应丢失先读owner，歧义不重付费。模型输出只是提案；后续实际内容及其科学/Claim边界仍需独立审阅，不能由用户机械闭环授权推定接受。

受限证明：运行根目录 `state/phase5c/scientific-handoff-serialization/` 下deployment、before/after/restart、actual-source-llm-cost-bound.json。未增加费用系统、Prompt路由、迁移或第二工作流。
