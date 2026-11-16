# Phase 5C：协议修复后的原生 CPU 验收

基线 **adab0086**，named-local / 86 migrations / 原双 token 引用。用户任务闭环授权覆盖这一轮固定软件复验；源/模板/完整 semantic graph 与已接受诊断准备相同，只有独立 branch key `hf-diagnostic-compat` 不同。它不是科学重采样，不替换首次失败记录，也没有增加累计预算。

- preparation **pi_preparation_4645f86a-4814-4fc9-8fb5-82763f1a21a2**，revision **pi_experiment_revision_v2_13cfbcea-1071-465f-891a-4b646c1e5fca**；原生确认记录明确标注 Codex 依据用户委托执行，不宣称新增独立 Human 审阅。来源/template hash 不变；重启和 completed continuity-off 精确重放复用原 owner。
- Run **ef_run_v2_4626a534-853d-4521-b72e-daf35d6e80fd**，manifest **sha256:0ef348e4b19b9ec8a72dae31b77709d4a4f59bf2cc0bc0589f8cba468daf6b21**；两格 `cpu-basic` / timeout ≤1,200s / 每格一次 Attempt、retry_budget=0。
- 上传格 Attempt **13a462de…**，HF Job **6afabec723985fb9cd84585f**；原生 **succeeded / real_provider_succeeded**，collection **collected / real_provider_result_envelope**。
- 等待格 Attempt **00f64eb9…**，HF Job **6afabec823985fb9cd845861**；固定 `diagnostic_cancel_ready` 标记实际出现后，原生取消返回 **202**，后台读回 **cancelled / operator_cancelled**，HF **CANCELED**。本轮没有外部应急取消。
- 原生并发边界：诊断预留占用并发时，原科学两格同一 logical key 的提交返回 **422 / EXECUTION_AUTHORIZATION_CONCURRENCY_EXCEEDED**；读回科学 Attempt=0。没有为此创建额外 envelope 或 Job。
- 后端受控重启后，原 Run/两 Attempt/收集终态保持；同一真实启动 key 返回 **200 / replayed=true**，完全相同 Attempt IDs。HF 历史仍只有四个 Job（首次失败批次二个、本轮二个），无重复 create。
- 同一 envelope **38be4cfc** 原生账本累计 committed **10,187 micro-USD（$0.010187）**，remaining **2,989,813**，active=0；其中首轮保守记账6,680、本轮3,507。账本值不是 HF 发票实付证明，不按外部时间人工退款。
- writer 另按私有 Dataset commit **4d41eebdc2fef396b0f84b39bb9b085429996f53** / path **attempts/950764eeaa10a21480207b2adf96ced4/result.json** 精确读取：1127 bytes，raw SHA-256 **f58f14e02f94ff87b8765342b8c9b87d68d517a5b9e759ae06e06ad0829b9d95**；Run/manifest/cell 等 envelope 绑定及34-byte fixture hash匹配。原生收集终态由 PI lineage 确认；**lineage 未独立暴露其持久化收集 commit/原文，因此这份外部读取不能冒充原生 exact-source reader，T-156 的完整取数追溯仍开放。**

诊断输出只含 `engineering_only_no_scientific_result` 审计，没有科学 schema/binding、科学 Result/合格 REU 或 AG News 准确率结论。取消格也不构成完整科学批次。第一批两个失败 Attempt 不重开、不删除；本轮仅证明修复后的原生执行/收集/取消/重放及并发拒绝子链。

当前处于经核对的受控后台/HF窗口，自动采集/模拟关闭，无其他待付费队列。接下来沿已存在科学 Run **0d908e99**、原 code pin **d012c5f3** 与原已接受设计继续；每格一次Attempt，遵守同一累计HF $3 /应用LLM $1。完整科学门、实际输入解释预算、Claim/Dossier和固定WritingEntryPacket仍未通过。完成/异常时先停 intake，保留控制与凭据直到 Job/命令终结，再恢复原静止配置。

受限证据在运行根目录 `state/phase5c/jobinfo-correction-revalidation/`：execution、即时census、activation、原生materialized lineage、provider-start、native-cancel、out-of-envelope-refusal和qualified-native-revalidation。临时静止配置/launcher副本仅供本次活跃窗口恢复，终结后删除；没有token明文进入这些证明。
