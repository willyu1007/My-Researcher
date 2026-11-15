# codex_cli execution line

This note fixes the current meaning of `codex_cli`, the fourth agent execution line beside
`mocked_llm`, `codex_assisted` and `provider_llm`: the backend drives the Codex CLI itself against
a product-served MCP tool surface and keeps the run's event trace as the provenance of record.
`codex_assisted` is unchanged and remains the operator-signed line; see
`codex-assisted-operator.md`.

## Current runtime truth

- The default registry admits product CLI for all 36 qualified topic-selection profiles, covering sampling, evidence/need discovery and convergence, optional Arena, all v1b roles, ordinary promotion support, required risk Debate, delegated decision candidates and downstream feedback.
  Canonical consumers compile their inputs, execute roles and preserve the deterministic gates;
  Human decisions remain explicit. See `codex-assisted-operator.md` for supported
  requests, Human stops and recovery. The separate `provider_llm` Debate dormancy gate and its
  historical `calibration_gate_release` scope remain deferred.
- Canonical HTTP composition is controlled-qualified from managed literature through evidence/need
  discovery, question/value work, Human promotion, bridge/PaperProject intake and feedback.
  T-153 separately recorded PostgreSQL replay across application reconstruction at its own baseline;
  that historical run does not qualify newer memory/feedback source versions for DB durability.
  Current batch5 qualification uses controlled processes, in-memory owners and real Prisma codecs
  over controlled rows, without live DB or model calls. Human choices in tests are controlled inputs.
- T-153 qualified `gpt-6-astra`/high on CLI 0.153.4. On 2026-10-10 the local deployment moved to
  `gpt-6.1-sol` with per-role effort (high, judgment roles xhigh) on CLI 0.162.1 by researcher
  decision, without re-running that qualification.
- Provenance carries an authoritative runner identity, not a metered gateway identity:
  `source_kind: codex_cli_response`, `provider_id: "codex"`, `model_id`, `runner_version` (read
  from the child's `initialize` user agent, never declared), `thread_id`, and
  `trace_artifact_ref` / `_hash`.
  `model_option_id` and `normalized_params_hash` are pinned null. `non_provider` is `true`, which in
  this codebase means "not the `provider_llm` gateway path" rather than "no model ran". An
  invocation blocked before any run keeps the identity and has no run fields.
- The trace artifact (`topic-selection-codex-cli-trace-v1`) holds the App Server notifications
  plus every server request with the product's answer, the `usage` totals, the tool-call list, and
  the `codex_home` the server reported in `initialize`. It is recorded on success and on failure
  alike. Traces written before the `exec` transport was retired also carry a `transport` field.
  `prompt_packet_hash` asserts what the product authored, not what the model consumed; Codex's
  own intra-turn context management is accepted. A hash alone cannot reproduce model output.
  The orchestrator can reuse a protected, completed attempt with matching input and execution
  identity. Canonical consumers separately bind their domain completion receipts to exact frozen
  input and current authority. An interrupted model claim requires an explicit new attempt;
  an interrupted domain commit requires authority inspection before any retry.

Current entry capabilities and their limits have one maintained map in
[research stages U3-A](./topic-selection-research-stages.md#u3-a-已接受方案按实际入口收敛不扩大兼容能力).
Native coordinator N6/N8 freezes complete scoped v2 memory per attempt; raw input without memory
does not mean history was checked and empty. Assisted N6/delta retains its existing source projections
and permissions without automatic CLI research-body equivalence. Caller fixtures do not qualify
native product admission, and read-only desktop/MCP surfaces do not establish write capabilities.
Full feedback intent/source identity and exact old replay retain their original authority boundaries.

## Deployment

Configuration is environment-based on purpose: the Codex home has to be provisioned by whoever runs
the process, because it is where the credential lives, and the line is not a `.ai/llm` route.

```
TOPIC_SELECTION_CODEX_HOME              product-owned CODEX_HOME; absent disables the line
TOPIC_SELECTION_CODEX_MODEL             model slug, e.g. gpt-6.1-sol
TOPIC_SELECTION_CODEX_REASONING_EFFORT  low | medium | high | xhigh | max (default high)
TOPIC_SELECTION_CODEX_JUDGMENT_REASONING_EFFORT  same values, for judgment roles (default xhigh)
TOPIC_SELECTION_CODEX_BINARY            optional path to the codex binary
TOPIC_SELECTION_CODEX_TIMEOUT_MS        optional per-invocation timeout (default 1200000)
```

Effort is chosen per role by `codexCliReasoningTier`: every `deep_critic` and `arbiter`, plus the
single agents whose output is itself a judgment (need adjudication, topic value assessment, N8
bounded Debate, promotion decision support and its micro-debate, delegated promotion decision), run
at the judgment effort; generation, extraction, sampling and support roles run at the base effort.
The tier is part of each attempt's request hash.

Provision the home once with its own login; nothing is copied from a developer's `~/.codex`:

```bash
mkdir -p ~/.codex-my-researcher && chmod 700 ~/.codex-my-researcher
CODEX_HOME=~/.codex-my-researcher codex login
```

A run never writes into that directory. Everything per-invocation travels as `thread/start`
parameters and a per-run scratch directory that is removed afterwards; the App Server keeps its own sqlite state there, as any Codex process does. Isolation
comes from the product-owned home, not from flags: `--ignore-user-config` suppresses a user's
config but not their skills, and a probe run read a developer skill out of `~/.codex` and changed
behaviour because of it.

## Invocation

One fresh thread per invocation attempt; the runner has no resume or fork
path, cross-round carry-over stays product-authored (`delta_hash`, `prior_role_artifact_hashes`),
and forking was measured to amortise nothing.

- The runner reaches Codex over the App Server only. The per-attempt `codex exec` transport kept
  as a fallback by T-152 D-6 was retired on 2026-10-10, once CLI 0.162.1 passed the bindings
  check and all four live checks on the App Server.
- One `codex app-server` child per runner instance, spawned from the product home
  with `CODEX_HOME` and `PATH` only and a neutral working directory, handshaken with
  `initialize` (`capabilities.experimentalApi`, which the granular approval policy needs) — the
  response's `codexHome` is what the trace records as the isolation proof. Per attempt:
  `thread/start` (`ephemeral`, granular no-approvals, `sandbox: read-only`, the attempt's MCP
  servers under `config.mcp_servers`, a per-attempt scratch `cwd`) → `turn/start` (`input`,
  `outputSchema`, `effort`) → notifications until `turn/completed` → `thread/unsubscribe`. An
  ephemeral thread has no rollout, so `thread/archive` and `thread/delete` do not apply and the
  finished thread stays loaded in the child; the runner therefore replaces the child after a
  bounded number of attempts (32), without cutting an attempt still running on the old one. The
  child is detached so a timeout can signal its process group, and it exits on its own when the
  backend dies because that closes its stdin. Server-initiated requests (`item/tool/requestUserInput`,
  approvals, MCP elicitation) are declined by product policy and recorded in the trace with the
  answer given; nothing is approved and nothing is left hanging. Two threads on one child run
  concurrently. After each turn the runner reads `account/rateLimits/read` into the trace as the
  account state beside the usage.
- Two capabilities the App Server makes visible, both observed end to end in a runner trace:
  a compaction inside an attempt appears as `contextCompaction` items (the `thread/compacted`
  notification is deprecated and was not emitted) — accepted, since the line is not replayed by
  input hash; and a model question via `request_user_input` arrives as an
  `item/tool/requestUserInput` server request, declined with `{answers: {}}` and recorded. That
  tool only exists behind the under-development feature `default_mode_request_user_input`, which
  the product does not enable for research threads: plumbing a question to a researcher is the
  orchestration follow-up, and until then a model that asks would only be declined.

- The output schema is prepared exactly as the gateway prepares it — the fail-closed encodability
  guardrail, then strict normalisation — because the CLI enforces the same OpenAI structured-output
  subset. The turn's `outputSchema` is a hard constraint on shape only; a clamped value is a legal value,
  not the semantically nearest one, so scores still need a product-side gate.
- Every thread applies a native tool policy that disables account Apps, shell, browser,
  computer use, image tools, multi-agent, plugins, skill discovery and hooks, plus web search.
  `native_tool_policy` is part of execution identity, so an older policy cannot silently supply a
  reused result. Product MCP grants remain explicit and scoped; a read-only filesystem sandbox
  alone does not restrict account tools. Recheck this policy against the installed CLI after an
  upgrade.
- Tool access is granted per server with a granular no-approvals `approvalPolicy` and
  `mcp_servers.<name>.default_tools_approval_mode = "approve"`. The working value is `approve`;
  `auto` does not work despite its name. This keeps the sandbox read-only and adds no
  `codex-auto-review` call, unlike `--approve-for-me`.
- A failed run is a result, not an exception, and keeps its trace. Configuration problems throw
  before any gate. A timeout interrupts the turn (`CODEX_CLI_TIMEOUT`), a turn that ends
  `failed` or `interrupted` is `CODEX_CLI_TURN_FAILED`, a child that dies fails the attempt at
  once and is respawned for the next, and every other request has its own 60 s timeout so a
  silent server cannot hang an attempt. Aborted turns keep the partial trace.
- Protocol bindings for the App Server are generated from the installed binary
  (`node apps/backend/scripts/codex-app-server-bindings-generate.mjs`, `--check` for drift) into
  `apps/backend/src/generated/codex-app-server/`, with the producing version in `codex-version.ts`.
  Regenerate after a Codex upgrade; the live checks below re-establish behaviour.

## Tool surface

The backend serves MCP at `POST /topic-selection/mcp` (JSON-RPC) with a `GET` stream on the same
path. Codex 0.153.4 health-checked `GET /health` at the origin and would not initialise until it
returned 200, then held the `GET` open for server-to-client notifications; both presented as a hang
when missing. On 0.162.1 (probed 2026-10-10, both transports) neither happens: Codex initialises
even when `/health` answers 404 and opens no `GET` stream. Both endpoints stay for older clients.

- The server speaks MCP `2026-07-28` natively — stateless, `server/discover`, per-request version in
  `_meta`, `resultType: "complete"` — and accepts the handshake-based revisions through a shim at
  the envelope only. A request that declares no version is treated as an older client. Codex
  0.153.4 through 0.162.1 (probed 2026-10-10) negotiate `2025-06-18`; the shim can go once it
  negotiates the native revision.
- Reaching the endpoint is not reaching data. Every tool call carries a handle that the product
  mints per invocation attempt over that attempt's frozen evidence, authors into its own prompt,
  and releases in a finally. A handle reaches only its own scope: a research-role handle is refused
  a workflow-advancing tool before the handler runs. Discovery and listing are open and expose only
  the tool catalogue. The backend has no auth infrastructure; the handle is the gate.
- The read budget is enforced here, because an agentic loop cannot be pre-estimated and this server
  is the only component that sees every call. Reservation precedes the handler and is refunded if it
  throws, so concurrent calls cannot both be served against one unit of budget. A refusal reaches
  the model as a tool result naming the remaining budget; wording is functional — an unactionable
  refusal made a real agent give up, an actionable one made it retry within budget.
- The research-role scope has two tools: a free `list_evidence` index and a charged, batched
  `read_evidence`. The index must carry the fields the node's question actually discriminates on;
  with a flat index a real agent read all forty units one at a time (four times the cost, twenty
  times the wall clock of a stuffed prompt), with a discriminating one it read exactly the relevant
  units in two calls. These are bounded canary measurements, not a requirement that every CLI
  role use tools. Consumers supply verified evidence bodies directly when already available;
  additional reads remain restricted to the admitted scope.

## Live checks

Four live checks call a paid model and are skipped unless opted in; the default suites stay fast and
deterministic. The backend suite runner strips every `TOPIC_SELECTION_CODEX_*` variable before
running tests (the app composes a real runner from them at build time), so run live checks with
`node --test` and an explicit environment as below, or through the suite runner with
`BACKEND_TEST_PRESERVE_REAL_ENV=1`. Re-run them after any Codex upgrade — they are what
re-establish schema enforcement and tool reachability on the binary actually installed.

```bash
cd apps/backend && TOPIC_SELECTION_CODEX_LIVE=1 node --test --import tsx --env-file=../../.env.local \
  src/services/topic-selection-codex-cli-runner.live.test.ts \
  src/routes/topic-selection-mcp-codex.live.test.ts \
  src/services/topic-selection-provider-canary-codex-cli.live.test.ts
```

`src/services/topic-selection-codex-app-server.live.test.ts`
retains schema enforcement and `config.mcp_servers` reachability against the installed binary.
The exploratory compaction, request-user-input and concurrent-thread live permutations were
retired; controlled client tests retain process death/timeout and runner recycling boundaries.
