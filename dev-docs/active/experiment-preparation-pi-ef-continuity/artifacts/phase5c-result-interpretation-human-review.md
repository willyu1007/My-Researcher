# Phase 5C：真实解释与受限结论审阅

Disposition: 用户本轮已接受本包410e9cac及列明限制。原审阅内容保留；后续原生执行与固定交付证据见 [验收结果](phase5c-fixed-writing-acceptance.md)。

状态：**待用户接受；没有发送 closure、创建 Claim/Dossier 或固定写作包。** 本地审阅包 **`410e9cacb8b11a35f25940670632f34ea6b3e89b22bd5a9d40713a624a1dbb56`**；原生提案 **`pi_scientific_invocation_bd07483b-f8e5-473a-9c2d-180323ea6a6f.final`** / hash **`a9695cb2c378504cce950c0464f125d938f3b5cdb756b2e3d1702e7c566cbfca`**，精确 watermark **`sha256:2f145d0265ffadd1138eab0d58e6865f56e462dba307bcab5574bf4058ebf79c`**。

## 已经发生并可恢复的效果

原科学 Run 0d908e99 的两格真实 HF Attempt/收集/source-bound Result、整批验证和唯一证据回流已通过，code/design/seed不变。T-154保留CPU首轮失败及一次固定软件复验的历史；全部六Job终结，HF账本累计 **$0.110192**，无在途预留。

ResultAnalysis在9562c22b真实调用 **1次**，input **6,538** / output **4,236** tokens，原生 reported **$0.055436**；加此前embedding累计reported **$0.06452027**，另保留$0.15准备金，仍低于$1。角色/最终产物是同一次响应的两个投影，不重复累计调用/费用。提案及两项准入 passed/admitted，retry=0；receipt **bd07483b**。恢复静止配置/后台关闭并重启后，原命令精确重放返回完全相同结果，native telemetry仍1次/$0.055436，无新付费效果。

## 本次要接受的具体内容

现有科学提案只解释：LoRA-r8−未适配基线差值 **+519,000 ppm（+51.9个百分点）**，超过预设+20,000 ppm，按固定协议为支持方向；不代表显著性、复现或一般性方法有效。正向是本次观察，负/不确定/失败场景是备选解释框架，不能写成发生过的结果。工作流稳定性仍是主要工程目标，准确率提升不是工程通过条件。

后续拟创建的 **weak** Claim 原文（不超过现有 moderate ceiling）：

> 在本次固定 AG News 两格比较中，LoRA-r8 减去未适配基线的 exact-match accuracy 差值为 +519,000 ppm（+51.9 个百分点），超过预设 +20,000 ppm 支持阈值。此结果只描述该固定比较，不声称统计显著性、泛化或复现稳健性。

Claim statement SHA-256 **`6d11f057807535f46a7f86b095748d2342b2173b2525d7e4fd5be5dfb814aef6`**。只支持这一局部测量，不把其他未检验断言写成支持，也不声称整套系统已普遍鲁棒。

## 必须原样保留的限制

- LLM没有取得论文论证的assertion refs，supports/challenges列表为空；不补写成模型已验证核心断言。
- 本次模型上下文只有报告中的差值，没有单格绝对准确率、完整运行失败清单/保留凭据或可寻址follow-up记录。`PER_CELL_ACCURACY_VALUES_NOT_SUPPLIED`、`FAILED_RUN_INVENTORY_AND_RETENTION_UNVERIFIED`等5项warning保留，failed_runs_accounted_for / failed_runs_retained仍false。这是上下文可见性限制，不是观察到实际删失；外部操作证据不能被写成模型看过的材料。
- 单一固定设置/seed、无CI；partial近邻覆盖、rights UNKNOWN、污染不明等此前研究限制保留。不作新颖性、泛化、多seed、显著性、效率或full-finetuning等价主张。
- 数字绝对值及provider commit/path/hash将在固定WritingEntryPacket交付时通过原生source/manifest逐项核对；尚未通过，不先声称写作交付完整。

接受后仅按精确提案/当前watermark提交原生scientific closure，继续同源ResultPacket、上述弱Claim/Dossier、固定写作与恢复核对。门控拒绝、原生数字不齐或来源漂移如实保留，不伪造证据、再训练或再付费解释。HF累计$3 / 应用LLM累计$1不变。用户此次决定只接受该受限解释与明确Claim边界，不把缺失上下文或未完成验收当作已解决。

受限packet和未发送closure请求在运行根目录 `state/phase5c/scientific-handoff-serialization/human-interpretation-review-packet.json`；实际native response、telemetry、restart/disabled replay证明分别在interpretation-send、interpretation-telemetry、qualified-interpretation-and-recovery。未记录凭据。
