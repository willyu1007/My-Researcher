> 当前资格边界（理由型价值准入 v2）：手工 corpus materialization 仅验证 projection/lineage 与 draft schema；它不具备原生 N7 人审来源，结构 preflight 不再冒充实际 N8 runtime/gate 准入。真实生成必须走原生 N7→N8 owner。历史捕获和现有 T1/T3 路由分析仍可使用，分数不承担科学价值准入。

# Topic Selection N8 Calibration

## Purpose

The N8 calibration tools evaluate advisory debate-routing thresholds against four
operator-labeled bands: clear pass, borderline, dimension conflict, and clear fail.
`provisional` records lack of empirical calibration; it is not a product-release gate.
This document owns routing-tool operation only. The agreed research-stage principles and
reason-led admission contract are maintained in
[topic-selection-research-stages.md](topic-selection-research-stages.md).

Routing calibration does not establish research potential, originality or publication
probability. Scores remain routing diagnostics; reason-led scientific admission follows the
paired N8/N9 contract and is not established by a routing calibration run.

## Safety contract

- A synthetic corpus may prove the plumbing only. It must never authorize threshold adoption.
- A real calibration run requires a human-curated, ground-truth-labeled corpus and an independent content-grounded assessor.
- The runner records results and defers any threshold change. It never mutates the deployed policy or flips `provisional`.
- Placeholder corpus entries are rejected.
- Threshold adoption, if ever chosen, is a separate human-reviewed change with its own evidence.

## Maintained entry points

- Runner: `apps/backend/scripts/run-n8-calibration-dry-run.ts`
- Runtime and analysis: `apps/backend/src/services/topic-selection-v1b-n8-calibration-*.ts`
- Placeholder-shape fixture: `apps/backend/src/services/test-fixtures/topic-selection-v1b-n8-calibration-corpus-template.fixture.json`

Run from `apps/backend`:

```bash
pnpm v1b:n8-calibration-dry-run -- --self-test
pnpm v1b:n8-calibration-dry-run -- --corpus <human-curated-corpus.json>
```

The corpus path is operator-supplied. Calibration artifacts belong under the repository-level ignored `artifacts/` directory or another explicit operator path, never inside task documentation.

## Historical provenance

The original decision and evidence were produced by T-123 and T-127. Those task records remain historical provenance; this document owns the maintained operational contract.
