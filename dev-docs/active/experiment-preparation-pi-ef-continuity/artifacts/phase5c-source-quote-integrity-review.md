# Phase 5C 引用字段核对与修正准备

状态：**诊断完成；修正版数据包已准备但未发送；未创建新 EvidenceMap，也未改旧接受链**。候选仍 72dfaa7c，关闭能力运行。用户已接受的三篇全局来源质量均已记录，评分保持 null；本页不撤销这三个来源判断，也不把它们扩大为 claim-level 证据合格。

## 已确认根因

质量通过后，完全相同的 N7 logical attempt `t154-agnews-n7-readmission-47c90528-0292-4efd-b67e-8857e9f804c4` 只恢复一次，HTTP 422：第一条 LoRA EvidenceUnit quote integrity failed。N7 仍 2 次既有 attempt、N8 仍 1 次原 loopback；未生成新 support/readmission。

六个旧 EvidenceUnit 的 source_statement 都是此前 Codex 整理的概述，而 source_statement 在原 EvidencePacket 解析中须能逐字或 NFKC/大小写/空白规范化后匹配原文。它们在两种匹配下都失败；段落/document 的 ID、版本和 checksum 与实际原文一致，没有来源被替换。对六条逐项调用规范 `evidence-packets/resolve`（只读、零 provider）均得到 quote-integrity 422。根因是准备材料的字段使用错误，校验门本身正确；不是本次质量 API 的类型/部署故障。

## 已准备的最小数据修正

私有 `state/phase5c/source-quote-repair-prepared.json`，request hash **`d962639386a69e127ae40a7e83317cdd23e34a45bbe384984db5075b7072ebcf`**，状态 not_sent：

- 沿用同一 SearchRun、文献/document/paragraph/版本、六条角色及原科学范围；1 support / 2 challenge / 2 baseline / 1 context 不变。
- source_statement 使用对应 canonical 原文段落的逐字文本（每条 278–1,382 字符，小于原 8,000 字符边界）；原概述保留在 normalized_statement 和明确的旧字段迁移说明中，解释与原文分开。没有提高 extraction confidence、价值分数或主张。
- 加入旧 EvidenceMap/Unit 的明确修正来源，建议版本 `t154-agnews-primary-landscape-literal-v2`，created_by=llm、machine_checked 仅表示机械核对，不冒充 Human 审阅。
- 已验证六条新 literal 字节来自各自的实际段落且 checksum/locator 未改，现有 OpenAPI 结构验证通过。**未执行 canonical materialization 与修正版 native packet resolve，不能把草稿匹配说成已通过原生验收。**

## 需要对齐的版本边界

原接口创建新的 EvidenceMap/Unit ID，并物化新的 evidence_landscape Human checkpoint。没有允许覆盖旧 source_statement 的规范入口；不得直接改业务表、换 frozen payload 或将旧 Human 决定复制到新 hash。

建议仅使用现有 API 做版本化修正，保留旧证据和旧失败，再逐项核对新版本对 Need、切片、N7 合同/接受与原 N8 feedback 的 currentness/lineage 影响；哪些需要重审以原生门为准。三篇文献的版本/内容不变，已完成的全局来源质量判断无需凭空重做。不能承诺原 Attempt 可以直接改体迁移到新源，也不能把历史接受误说成从未发生。

这属于已接受源链的版本调整，不是继续同一冻结 N7 请求的简单重试；在用户确认这个恢复边界前不创建新头。研究设置、风险、阈值和原低原创性评分不变；不新增代码、迁移、部署、开关或 HF/LLM 调用。候选保持 72dfaa7c，HF $3 / 应用侧 LLM $1 上限、既有费用与预留不变。

## 后续验收

用户确认后，先规范创建/回读修正版，逐项 native packet resolve 至六条 exact/normalized_match，再检查新 checkpoint 与所有受影响 owner/currentness。需要的精确 Human 材料先整理后提出，不自动继承旧接受。来源合格且原生授权链恢复后才继续 N7/N8；不修改校验来获得通过。

诊断没有引入代码探针、临时开关或调试脚本；单次原始段落副本已删除，保留必要的原文 ID/checksum、六条原生拒绝及未发送修正数据作为恢复证据。
