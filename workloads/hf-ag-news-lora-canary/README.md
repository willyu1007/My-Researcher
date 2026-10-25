# AG News LoRA canary

The HF bundle runs `sh /mnt/pea-code/run.sh --cell-key=<key>` with read-only mounts:
input 1 is `fancyzhx/ag_news` (repository root, parquet shards under `data/`),
input 2 is `Qwen/Qwen2.5-0.5B-Instruct`. EF supplies the source binding JSON and output directory.
The absolute script path satisfies the existing exact-code-mount command guard.
Use `pytorch/pytorch:2.5.1-cuda12.4-cudnn9-runtime` (Python 3.11) pinned by digest: it provides
torch and the CUDA stack. `run.sh` creates a job-local venv with `--system-site-packages` under the
output directory and installs `requirements.lock` with `--no-deps --require-hashes`. The lock is the
full hashed closure of `requirements.in` for Linux x86_64 / Python 3.11 minus torch, triton and the
`nvidia-*` wheels the image already ships; its SHA-256 is the bundle `dependency_lock_digest`.
Regenerate it with the command in its header. The model stack uses hub 0.28.1; the venv keeps it
apart from the provider wrapper's hub 2.2.0 CLI used for the final upload.
Both cells load fp32 weights; LoRA trains under fp16 autocast on CUDA.

Both cells sort shard paths, concatenate rows, shuffle indices with Python `random.Random(42)`,
and take 2,000 train / 1,000 test rows. `base-zero-shot` uses the base model.
`lora-r8` trains attention q/k/v/o projections with rank 8, alpha 16, dropout 0,
learning rate 0.0002, one epoch, batch 4, gradient accumulation 4, AdamW, constant
learning rate, zero weight decay, seed 42, and a 384-token sequence limit.
Only response-label tokens contribute to training loss. News text is capped at 192 tokens.
The chat prompt requests exactly one of `World`, `Sports`, `Business`, `Sci/Tech`.
Evaluation uses greedy decoding, batch 8, and at most 8 new tokens.
Normalization applies NFKC, casefold, whitespace collapse, and strips surrounding
ASCII quotes/backticks and `. , : ; ! ?`; only a whole normalized label matches.
Explanations and aliases count as incorrect. Accuracy is `correct * 1000000 // test_rows`.

`result.json` contains the exact source binding plus `outputs.scientific_result` and
`outputs.audit`. Observations contain only integers. JSON is UTF-8, keys sorted,
compact separators, unescaped Unicode, and **no final newline**, matching
`canonicalizeExperimentV2Json` for this envelope (no floating point values).
The audit records counts, seed, library versions, and `smoke`.

Before submitting, create the output **dataset repository as private** and configure
`EXPERIMENT_FOUNDATION_V2_HF_JOBS_OUTPUT_REPO` with its `owner/name`. EF requires an
existing private dataset before creating a job; it never creates the repository.
The workload's `hf upload` can create a missing repository, so this pre-create check
is the submission guard. Keep the repository private and present for the job's lifetime.

## Phase 5 placeholders

Fill the JSON templates in dependency order. Whole-value placeholders can be objects/arrays;
replace their quoted JSON string with the actual JSON value.

| Placeholder | Value / source |
| --- | --- |
| `${AG_NEWS_COMMIT}`, `${QWEN_COMMIT}` | Verified 40-hex commits for the mounted repositories |
| `${CODE_REPO_ID}`, `${CODE_COMMIT}` | HF **model** repository containing this workload at `workloads/hf-ag-news-lora-canary`, and its 40-hex commit |
| `${IMAGE_REF}` | Compatible container image `name@sha256:<64-hex>` |
| `${HF_NAMESPACE}` | Personal HF token owner's namespace; authorization context only |
| `${IMPLEMENTATION_PROJECT_ID}` | Existing PI project's ID; use it in the PI admission route |
| `${AG_NEWS_TRAIN_CHECKSUM_MANIFEST}`, `${AG_NEWS_TEST_CHECKSUM_MANIFEST}` | v1 checksum manifests with each pinned source parquet shard's path, byte size, SHA-256, and aggregate checksum |
| `${AG_NEWS_POLICY_REF}` | Exact ref returned by the ag_news policy freeze. EF v2 has no base-model asset type, so the Qwen model (Apache-2.0) is pinned only through the bundle input and recorded here, not as a DataPolicy |
| `${TRAINING_DATASET_REF}`, `${EVALUATION_DATASET_REF}`, `${METRIC_REF}`, `${BENCHMARK_REF}`, `${PROTOCOL_REF}` | Exact refs returned by each corresponding freeze |
| `${CODE_PIN_DIGEST}`, `${AG_NEWS_PIN_DIGEST}`, `${QWEN_PIN_DIGEST}` | `serverHashExperimentFoundationHfRepoPinV1({repo,path_in_repo})` after filling pins |
| `${READINESS_ATTESTATION_ID}`, `${READINESS_ATTESTATION_HASH}` | Passed protocol readiness response |
| `${ASSET_DEPENDENCIES}` | Ordered protocol readiness dependencies followed by the exact protocol ref |
| `${EXECUTION_BUNDLE_REF}` | Bundle ID, revision ID, sequence and content hash returned by bundle freeze |

Dataset benchmark fields retain their legacy names: `corpus_dataset` is training,
`query_workload_dataset` is evaluation. Both datasets describe AG News. Bundle input 2's
required `dataset_revision` is the evaluation authority link; its **model pin** is the
source authority for the Qwen mount, not an assertion that AG News contains model weights.
The Qwen policy is independently authored and attested; the existing graph has no
model-policy edge. Review pinned AG News source terms before enabling the canary;
the template deliberately does not infer redistribution/commercial rights.

With committed cutover and `EXPERIMENT_FOUNDATION_V2_ASSET_AUTHORING_ENABLED=true`
in the durable product composition:

1. For policies, datasets, metric, benchmark, then protocol, POST
   `/experiment-foundation/v2/assets/:asset_type/drafts` with `{logical_id,draft_content}`.
   PUT `.../:logical_id/draft` with `{expected_state_version,draft_content}` when editing.
2. POST `.../:logical_id/freeze` with `{expected_state_version,business_idempotency_key}`;
   keep the returned exact ref. Freeze alone does not activate an asset.
3. POST `.../:logical_id/revisions/:revision/lifecycle-events` where `:revision` is the
   **revision ID**. Body: `{revision_sequence,content_hash,expected_projection_state_version,
   event_type,reason_code,note?}`. Register with expected version null, then activate with
   the returned projection version. Datasets additionally need `location_available`.
4. POST `/experiment-foundation/v2/readiness-attestations` with `{target:<exact ref>}`.
   Use the service's passed outcome; readiness is never caller-authored.
5. PUT `/experiment-foundation/v2/execution-bundles/ag-news-lora-canary/draft` with the
   filled bundle template (`expected_draft_version:null` for create/replay), then POST
   `.../freeze` with `{expected_draft_version:1}`. Bundle freeze activates and attests.
6. Fill `work-order.json`. Its `admission` member is the existing PI v2 admission body;
   the outer project/namespace fields are operator context, not HTTP body fields.
   The exact cells are ordered base then LoRA; the comparison is ordinal 2 minus 1.

No idempotency key is added where the service does not accept one: asset freeze uses
its business key, bundle create replays exact content, bundle mutations use draft CAS,
and lifecycle commands use projection CAS. Readiness replays by its evaluated scope.

The PI → EF materializer accepts any protocol whose WorkOrder dependencies exactly equal the
protocol target plus its readiness closure, so this seven-asset authority materializes a Run.
Neither authoring nor these templates grant execution/spending authority.

## Offline checks and local smoke

`python3 -m unittest discover -s workloads/hf-ag-news-lora-canary -p 'test_*.py'`
needs only the stdlib. `python3 workloads/hf-ag-news-lora-canary/generate_fixture.py`
regenerates the small synthetic fixture; Python tests enforce freshness and TypeScript
checks its exact bytes and scientific-source sealing. It is not a measured result.

For Claude's prepared local environment, use `entrypoint.py --cell-key=base-zero-shot
--local-smoke --model-dir=/path/to/tiny-qwen --train-rows=8 --test-rows=8` with the same
EF environment variables and local parquet files. Use a tiny Qwen-compatible model
with a chat template and q/k/v/o projections for a LoRA smoke. Overrides require all
three explicit flags and `--local-smoke`. The bundle never sets them. Smoke outputs
mark `audit.smoke=true` and use the actual small sample size; they are plumbing checks.
