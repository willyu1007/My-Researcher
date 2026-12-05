#!/usr/bin/env node
// Runs the retained transaction/recovery core in databases owned by this process.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const args = process.argv.slice(2).filter((arg) => arg !== '--');
function option(name) {
  const index = args.indexOf(name);
  return index < 0 ? null : args[index + 1];
}
const image = option('--image');
if (!image || args.length % 2 !== 0 || args.some((arg, index) => index % 2 === 0 && !['--image', '--artifacts-dir'].includes(arg))) {
  throw new Error('Usage: retained-postgres-tests.mjs --image <existing pgvector image> [--artifacts-dir <path>]');
}
const backend = path.resolve('apps/backend');
const groups = {
  d19: {
    environmentPrefix: 'EXPERIMENT_FOUNDATION_D19',
    marker: 'experiment-foundation-d19-disposable',
    files: [
      'repositories/prisma/prisma-experiment-foundation-v2-relational.integration.test.ts',
      'repositories/prisma/prisma-experiment-foundation-exploration-spec-v2-relational.integration.test.ts',
      'repositories/prisma/prisma-experiment-foundation-promotion-v2-relational.integration.test.ts',
      'repositories/prisma/prisma-paper-implementation-experiment-v2-relational.integration.test.ts',
      'repositories/prisma/prisma-paper-implementation-experiment-lineage-v2-relational.integration.test.ts',
      'repositories/prisma/prisma-paper-implementation-exploration-attachment-v2-relational.integration.test.ts',
      'repositories/prisma/prisma-paper-implementation-semantic-projection-v2-relational.integration.test.ts',
      'services/experiment-preparation-relational.integration.test.ts',
      'repositories/prisma/prisma-paper-implementation-audit-checkpoint-relational.integration.test.ts',
      'services/paper-implementation-t159-hardened-flow.relational.integration.test.ts',
      'repositories/prisma/prisma-topic-selection-research-checkpoint-repository.integration.test.ts',
      'services/topic-selection-codex-attempt-service.relational.integration.test.ts',
      'repositories/prisma/literature/prisma-literature-pipeline-lock.e2e.test.ts',
      'repositories/prisma/prisma-topic-selection-v1b-transaction-rollback.repository.test.ts',
      'services/topic-selection-v1a-prisma.e2e.test.ts',
      'services/experiment-foundation-lit0204-protocol-import-service.relational.integration.test.ts',
      'services/topic-selection-research-arena-calibration-service.relational.integration.test.ts',
      'repositories/prisma/prisma-paper-workspace-repository.integration.test.ts',
    ],
  },
  t153_p5: {
    environmentPrefix: 'T153_PRODUCT_HTTP',
    marker: 't153-product-http-disposable',
    files: [
      'routes/topic-selection-v1b-routes.integration.test.ts',
      'routes/title-card-management.routes.integration.test.ts',
      'routes/paper-implementation-runtime-routes.integration.test.ts',
    ],
  },
  packb: {
    environmentPrefix: 'EXPERIMENT_FOUNDATION_PACKB',
    marker: 'experiment-foundation-packb-disposable',
    files: [
      'repositories/prisma/prisma-experiment-foundation-execution-v2-relational.integration.test.ts',
      'repositories/prisma/prisma-experiment-foundation-execution-bundle-v2-relational.integration.test.ts',
      'repositories/prisma/prisma-experiment-foundation-execution-authorization-v2-relational.integration.test.ts',
    ],
  },
  packc: {
    environmentPrefix: 'EXPERIMENT_FOUNDATION_PACKC',
    marker: 'experiment-foundation-packc-disposable',
    files: ['repositories/prisma/prisma-experiment-foundation-scientific-validation-v2-relational.integration.test.ts'],
  },
  packc_pi: {
    environmentPrefix: 'PAPER_IMPLEMENTATION_PACKC_PI',
    marker: 'experiment-foundation-packc-pi-disposable',
    files: ['repositories/prisma/prisma-paper-implementation-evidence-closure-v2-relational.integration.test.ts'],
  },
};
const flags = [
  'EXPERIMENT_FOUNDATION_V2_RELATIONAL_PRISMA',
  'EXPERIMENT_FOUNDATION_EXPLORATION_SPEC_V2_RELATIONAL_PRISMA',
  'EXPERIMENT_FOUNDATION_PROMOTION_V2_RELATIONAL_PRISMA',
  'PAPER_IMPLEMENTATION_EXPERIMENT_V2_RELATIONAL_PRISMA',
  'PAPER_IMPLEMENTATION_EXPERIMENT_LINEAGE_V2_RELATIONAL_PRISMA',
  'PAPER_IMPLEMENTATION_EXPLORATION_ATTACHMENT_V2_RELATIONAL_PRISMA',
  'PAPER_IMPLEMENTATION_SEMANTIC_PROJECTION_V2_RELATIONAL_PRISMA',
  'PAPER_IMPLEMENTATION_EXPERIMENT_PREPARATION_RELATIONAL_PRISMA',
  'PAPER_IMPLEMENTATION_AUDIT_CHECKPOINT_RELATIONAL_PRISMA',
  'PAPER_IMPLEMENTATION_T159_HARDENED_FLOW_RELATIONAL_PRISMA',
  'EXPERIMENT_FOUNDATION_EXECUTION_V2_RELATIONAL_PRISMA',
  'EXPERIMENT_FOUNDATION_EXECUTION_AUTHORIZATION_V2_RELATIONAL_PRISMA',
  'EXPERIMENT_FOUNDATION_SCIENTIFIC_VALIDATION_V2_RELATIONAL_PRISMA',
  'PAPER_IMPLEMENTATION_EVIDENCE_CLOSURE_V2_RELATIONAL_PRISMA',
  'EXPERIMENT_FOUNDATION_LIT0204_IMPORT_RELATIONAL_PRISMA',
  'TOPIC_SELECTION_RESEARCH_ARENA_CALIBRATION_PRISMA',
  'TOPIC_SELECTION_CODEX_ATTEMPT_PRISMA', 'RUN_LITERATURE_PIPELINE_LOCK_E2E', 'RUN_TOPIC_SELECTION_V1A_PRISMA_E2E',
  'RUN_PAPER_WORKSPACE_PRISMA_TEST',
];
const nonce = randomBytes(32).toString('hex');
const password = randomBytes(24).toString('hex');
const container = `my-researcher-tests-${nonce.slice(0, 24)}`;
const temporary = await mkdtemp(path.join(tmpdir(), 'my-researcher-postgres-'));
const artifacts = option('--artifacts-dir') ? path.resolve(option('--artifacts-dir')) : temporary;
await mkdir(artifacts, { recursive: true });
const summary = { image, groups: [], success: false, cleanup: false };
let activeChild;
let interrupted = false;
function stop() {
  interrupted = true;
  if (activeChild) {
    try { process.kill(-activeChild.pid, 'SIGTERM'); } catch { activeChild.kill('SIGTERM'); }
  }
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
function run(command, commandArgs, env = process.env, cwd = process.cwd()) {
  if (interrupted) throw new Error('Retained PostgreSQL checks interrupted.');
  return new Promise((resolve, reject) => {
    const child = spawn(command, commandArgs, { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    activeChild = child;
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.stderr.on('data', (chunk) => { output += chunk; });
    child.once('error', reject);
    child.once('close', (code) => {
      if (activeChild === child) activeChild = null;
      const safe = output.replaceAll(password, '[redacted]');
      if (code === 0) resolve(safe);
      else reject(Object.defineProperties(new Error(`${command} exited ${code}:\n${safe.split('\n').slice(-65).join('\n')}`), { output: { value: safe }, exitCode: { value: code } }));
    });
  });
}
let failure;
try {
  for (const group of Object.values(groups)) for (const file of group.files) await access(path.join(backend, 'src', file));
  await run('docker', ['run', '--rm', '-d', '--name', container, '--label', `my-researcher.test-run=${nonce}`, '-e', `POSTGRES_PASSWORD=${password}`, '-p', '127.0.0.1::5432', image]);
  for (let attempt = 0; ; attempt += 1) {
    try { await run('docker', ['exec', container, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres']); break; }
    catch (error) { if (attempt >= 50 || interrupted) throw error; await delay(200); }
  }
  const port = (await run('docker', ['port', container, '5432/tcp'])).trim().split(':').at(-1);
  // Do not inherit provider credentials, product switches or a product Codex home.
  const environment = Object.fromEntries(['PATH', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'SystemRoot', 'PNPM_HOME']
    .filter((key) => process.env[key] !== undefined).map((key) => [key, process.env[key]]));
  Object.assign(environment, { NODE_ENV: 'test', AUTO_PULL_SCHEDULER_ENABLED: 'false', PAPER_ENGINEER_LOCAL_DATA_ROOT: path.join(temporary, 'data') });
  for (const flag of flags) environment[flag] = '1';
  for (const [prefix, group] of Object.entries(groups)) {
    const started = Date.now();
    const result = { prefix, status: 'running', tests: null, passed: null, failed: null, skipped: null, seconds: null };
    summary.groups.push(result);
    const database = `${prefix}_${nonce.slice(0, 12)}`;
    console.log(`[postgres] ${prefix}: replay migrations and run ${group.files.length} files`);
    await run('docker', ['exec', container, 'createdb', '-U', 'postgres', database]);
    await run('docker', ['exec', container, 'psql', '-U', 'postgres', '-d', database, '-c', `COMMENT ON DATABASE "${database}" IS '${group.marker}:${nonce}';`]);
    const url = `postgresql://postgres:${password}@127.0.0.1:${port}/${database}?schema=public`;
    const env = { ...environment, DATABASE_URL: url, EXPERIMENT_V2_TEST_DATABASE_URL: url,
      EXPERIMENT_V2_TEST_DATABASE_NAME: database, EXPERIMENT_V2_TEST_DISPOSABLE_NONCE: nonce,
      [`${group.environmentPrefix}_DATABASE_URL`]: url, [`${group.environmentPrefix}_DISPOSABLE_NONCE`]: nonce,
      [`${group.environmentPrefix}_DATABASE_NAME`]: database };
    if (prefix === 't153_p5') {
      env.T153_PRODUCT_HTTP_DATABASE = database;
      for (const key of ['RESEARCH_LIFECYCLE_REPOSITORY', 'TITLE_CARD_REPOSITORY', 'APPLICATION_SETTINGS_REPOSITORY',
        'AUTO_PULL_REPOSITORY', 'EXPERIMENT_FOUNDATION_REPOSITORY', 'PAPER_IMPLEMENTATION_REPOSITORY']) env[key] = 'prisma';
    }
    await run('pnpm', ['exec', 'prisma', 'migrate', 'deploy', '--schema', 'prisma/schema.prisma'], env);
    const totals = { tests: 0, passed: 0, failed: 0, skipped: 0 };
    for (const file of group.files) {
      // Fixed-ID fixture families and relays must not see another file's rows.
      // Check the independently verified marker before truncating our own DB.
      await run('docker', ['exec', container, 'psql', '-U', 'postgres', '-d', database, '-v', 'ON_ERROR_STOP=1', '-c', `
        DO $$ DECLARE names text; BEGIN
          IF (SELECT shobj_description(oid, 'pg_database') FROM pg_database WHERE datname = current_database())
            IS DISTINCT FROM '${group.marker}:${nonce}' THEN RAISE EXCEPTION 'Unowned test database'; END IF;
          SELECT string_agg(format('%I.%I', schemaname, tablename), ', ') INTO names
            FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations';
          IF names IS NOT NULL THEN EXECUTE 'TRUNCATE TABLE ' || names || ' RESTART IDENTITY CASCADE'; END IF;
        END $$;`]);
      const logFile = path.join(artifacts, `${prefix}-${path.basename(file)}.tap`);
      // This mixed file also declares paid canaries. Select only its retained DB lane;
      // the default suite still discovers every case; preserve the exact selection and raw counts.
      const selectedCase = file === 'routes/paper-implementation-runtime-routes.integration.test.ts'
        ? 'T-114 Prisma runtime HTTP smoke persists P1 runtime and admission rows' : null;
      const escapePattern = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = selectedCase ? [`--test-name-pattern=^${escapePattern(selectedCase)}$`] : [];
      const fileEnv = selectedCase ? { ...env, T114_RUNTIME_PRISMA_SMOKE: '1' } : env;
      const command = await run('pnpm', ['exec', 'node', '--test', '--test-reporter=tap', ...pattern, '--import', 'tsx', `src/${file}`], fileEnv, backend)
        .then((output) => ({ output, exitCode: 0 }), (error) => ({ output: error.output ?? String(error), exitCode: error.exitCode ?? 1 }));
      const { output } = command;
      await writeFile(logFile, output);
      const count = (name) => Number(output.match(new RegExp(`^# ${name} (\\d+)$`, 'm'))?.[1] ?? NaN);
      const executed = { file, exit_code: command.exitCode, tests: count('tests'), passed: count('pass'), failed: count('fail'), skipped: count('skipped') };
      if (selectedCase) {
        const raw = { tests: executed.tests, passed: executed.passed, failed: executed.failed, skipped: executed.skipped };
        const passed = raw.tests > 0 && raw.passed === 1 && raw.failed === 0
          && raw.skipped === raw.tests - 1
          && new RegExp(`^ok [0-9]+ - ${escapePattern(selectedCase)}$`, 'm').test(output);
        Object.assign(executed, { selected_case: selectedCase, raw,
          tests: 1, passed: passed ? 1 : 0, failed: passed ? 0 : 1, skipped: 0 });
      }
      (result.files ??= []).push(executed);
      if (executed.exit_code !== 0 || !executed.tests || executed.passed !== executed.tests || executed.failed !== 0 || executed.skipped !== 0) {
        result.status = 'failed';
        failure ??= new Error(`Native core did not execute completely: ${JSON.stringify(executed)}`);
      }
      for (const key of Object.keys(totals)) totals[key] += executed[key];
    }
    Object.assign(result, totals, { status: result.status === 'failed' ? 'failed' : 'passed', seconds: (Date.now() - started) / 1000 });
    console.log(JSON.stringify(result));
  }
  summary.success = !failure;
} catch (error) {
  failure = error;
  const pending = summary.groups.find((group) => group.status === 'running' || group.status === 'failed');
  if (pending) { pending.status = 'failed'; pending.error = String(error); }
} finally {
  // The daemon may create a container before an interrupted docker client returns.
  interrupted = false;
  try {
    const inspected = await run('docker', ['inspect', container]).catch((error) => {
      if (/No such (object|container)/i.test(error.output ?? '')) return '[]';
      throw error;
    });
    const owned = JSON.parse(inspected)[0];
    if (owned && owned.Config.Labels?.['my-researcher.test-run'] !== nonce) throw new Error('Refusing to clean an unowned test container.');
    if (owned) await run('docker', ['stop', container]);
    summary.cleanup = true;
  } catch (error) {
    summary.cleanup_error = String(error);
    failure ??= error;
  } finally {
    try {
      summary.success = !failure && summary.cleanup;
      await writeFile(path.join(artifacts, 'summary.json'), JSON.stringify(summary, null, 2));
    }
    finally { await rm(temporary, { recursive: true, force: true }); }
  }
}
if (failure) throw failure;
