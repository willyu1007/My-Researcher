import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { getPrismaClient } from '../src/repositories/prisma/prisma-client.js';
import { PrismaExperimentPreparationRepository } from '../src/repositories/prisma/prisma-experiment-preparation-repository.js';
import { assertN7ScoreLedger } from '../src/services/n7-score-ledger.js';
import { digestN7Bytes, N7OfflineAccessService, readN7ManagedReceiptSnapshot, type N7OfflineProtocol } from '../src/services/n7-offline-access-service.js';

const [action, protocolFile, confirmationId, actionArgument, replayScript] = process.argv.slice(2);
const replayRoot = action === 'offline_measurement' ? actionArgument : undefined;
const resultReviewId = action === 'confirmation_result_adoption' ? actionArgument : undefined;
const journal = process.env.N7_MANAGED_ACCESS_JOURNAL;
if (!journal || !isAbsolute(journal) || !protocolFile || !confirmationId
  || (action !== 'offline_measurement' && action !== 'confirmation_data' && action !== 'confirmation_result'
    && action !== 'confirmation_data_preview' && action !== 'confirmation_result_adoption'
    && action !== 'offline_measurement_preview' && action !== 'receipt_readback')
  || (action === 'confirmation_result_adoption' && !resultReviewId)
  || (action === 'offline_measurement' && (!replayRoot || (replayScript !== 'reader-replay.py' && replayScript !== 'check-readiness.py')))) {
  throw new Error('Usage: set N7_MANAGED_ACCESS_JOURNAL to the provisioned absolute journal path, then pass action, protocol JSON, Human confirmation ID, and for offline_measurement the replay root and runner filename. For confirmation_result_adoption, pass the result review ID after the protocol approval ID. For receipt_readback, the third argument is the original receipt snapshot hash; no approval or material access occurs.');
}

if (action === 'receipt_readback') {
  const protocol: N7OfflineProtocol = JSON.parse(await readFile(protocolFile, 'utf8'));
  process.stdout.write(JSON.stringify(await readN7ManagedReceiptSnapshot(journal, protocol, confirmationId)) + '\n');
} else {
  const prisma = getPrismaClient();
  type HumanApproval = Awaited<ReturnType<typeof prisma.paperImplementationHumanConfirmationRecord.findUnique>>;
  function exactHumanApproval(
    confirmation: HumanApproval, projectId: string, type: string, id: string, hash: string,
  ) {
    if (!confirmation || confirmation.implementationProjectId !== projectId
      || confirmation.status !== 'active' || confirmation.confirmedByActorType !== 'human'
      || confirmation.confirmationScope !== 'work_order_admission') return null;
    const matches = (ref: unknown) => {
      if (!ref || typeof ref !== 'object' || !('ref_type' in ref) || !('ref_id' in ref)) return false;
      return ref.ref_type === type && ref.ref_id === id;
    };
    if (!Array.isArray(confirmation.targetRefs) || !confirmation.targetRefs.some(matches)
      || !Array.isArray(confirmation.reviewedSources) || !confirmation.reviewedSources.some((entry) =>
        entry && typeof entry === 'object' && !Array.isArray(entry) && entry.source_hash === hash && matches(entry.source_ref))) {
      return null;
    }
    return confirmation.createdAt.toISOString();
  }

  try {
    const protocol: N7OfflineProtocol = JSON.parse(await readFile(protocolFile, 'utf8'));
    const preparations = new PrismaExperimentPreparationRepository(prisma);
    const access = new N7OfflineAccessService(journal, {
      resolve: async (preparationId, protocolId, protocolHash) => {
        const [receipt, confirmation] = await Promise.all([
          preparations.find(preparationId),
          confirmationId === '-' ? null
            : prisma.paperImplementationHumanConfirmationRecord.findUnique({ where: { id: confirmationId } }),
        ]);
        if (!receipt) throw new Error('N7_CONFIRMED_SOURCE_MISSING');
        const n7Source = await preparations.readAcceptedN7Source(receipt);
        if (confirmationId === '-') return { sourceHash: receipt.preview.source_hash, frozenAt: null, n7Source };
        const frozenAt = exactHumanApproval(confirmation, receipt.implementation_project_id, 'n7_access_protocol', protocolId, protocolHash);
        if (!frozenAt) throw new Error('N7_PROTOCOL_NOT_FROZEN');
        return { sourceHash: receipt.preview.source_hash, frozenAt, n7Source };
      },
      verifyResultAdoption: async ({ preparation_id, protocol_id, result_sha256 }) => {
        if (!resultReviewId) return null;
        const [receipt, confirmation] = await Promise.all([
          preparations.find(preparation_id),
          prisma.paperImplementationHumanConfirmationRecord.findUnique({ where: { id: resultReviewId } }),
        ]);
        if (!receipt) return null;
        return exactHumanApproval(
          confirmation, receipt.implementation_project_id, 'n7_confirmation_result', protocol_id, result_sha256,
        );
      },
    });

    if (action === 'offline_measurement_preview') {
      const { receipts, recorded_obligation_receipt, deferred_mapping_review } = await access.offlineMeasurement(protocol, 'preview');
      process.stdout.write(JSON.stringify({ released: false, receipts, recorded_obligation_receipt, deferred_mapping_review }) + '\n');
    } else if (action === 'offline_measurement') {
      const root = resolve(replayRoot!);
      const paths = (protocol.targets?.offline_measurement ?? []).map(({ path }) => relative(root, resolve(path)));
      if (!paths.includes(replayScript!) || new Set(paths).size !== paths.length
        || paths.some((path) => !path || isAbsolute(path) || path === '..' || path.startsWith(`..${sep}`))) {
        throw new Error('N7_REPLAY_FILES_OUTSIDE_SCOPE');
      }
      const { bytes: files, receipts, recorded_obligation_receipt, deferred_mapping_review } = await access.offlineMeasurement(protocol, 'release');
      if (!files) {
        process.stdout.write(JSON.stringify({ released: false, receipts, recorded_obligation_receipt, deferred_mapping_review }) + '\n');
        process.exitCode = 1;
      } else {
        const staging = await mkdtemp(join(tmpdir(), 'n7-replay-'));
        try {
          for (const [index, path] of paths.entries()) {
            const target = join(staging, path);
            await mkdir(dirname(target), { recursive: true });
            await writeFile(target, files[index]!);
          }
          const result = spawnSync('python3', [replayScript!], { cwd: staging, encoding: 'utf8' });
          if (result.error) throw result.error;
          if (result.status !== 0) throw new Error('N7_OFFLINE_REPLAY_FAILED');
          if (replayScript === 'reader-replay.py') {
            const summaryBytes = await readFile(join(staging, 'reader-replay.json'));
            const trace = await readFile(join(staging, 'replay-traces.jsonl.gz'));
            const pinnedJson = (name: string): unknown => {
              const index = paths.indexOf(name);
              if (index < 0) throw new Error('N7_SCORE_LEDGER_FROZEN_INPUT_MISSING');
              return JSON.parse(files[index]!.toString('utf8'));
            };
            const ledger = assertN7ScoreLedger({
              contract: pinnedJson('execution-contract.json'), fixtures: pinnedJson('d1-cases.json'),
              summary: JSON.parse(summaryBytes.toString('utf8')), trace,
            });
            process.stdout.write(JSON.stringify({
              qualification: 'scripted_diagnostic', preparation_source_hash: protocol.source_hash,
              protocol_id: protocol.protocol_id, receipts, recorded_obligation_receipt, deferred_mapping_review,
              summary_sha256: digestN7Bytes(summaryBytes), trace_sha256: digestN7Bytes(trace), ledger,
            }) + '\n');
          } else process.stdout.write(JSON.stringify({ receipts, recorded_obligation_receipt, deferred_mapping_review, diagnostic_output: result.stdout }) + '\n');
        } finally {
          await rm(staging, { recursive: true, force: true });
        }
      }
    } else if (action === 'confirmation_data_preview' || action === 'confirmation_data') {
      const result = await access.confirmationData(protocol, action === 'confirmation_data_preview' ? 'preview' : 'release');
      process.stdout.write(JSON.stringify({
        released: result.released, receipts: result.receipts, recorded_obligation_receipt: result.recorded_obligation_receipt,
        deferred_mapping_review: result.deferred_mapping_review,
        files: result.bytes?.map((file) => file.toString('base64')) ?? null,
      }) + '\n');
      if (action === 'confirmation_data' && !result.bytes) process.exitCode = 1;
    } else if (action === 'confirmation_result_adoption') {
      const result = await access.adoptConfirmationResult(protocol);
      process.stdout.write(JSON.stringify(result) + '\n');
      if (!result.adopted) process.exitCode = 1;
    } else if (action === 'confirmation_result') {
      const result = await access.confirmationResult(protocol);
      process.stdout.write(JSON.stringify({
        released: result.released, receipts: result.receipts, recorded_obligation_receipt: result.recorded_obligation_receipt,
        deferred_mapping_review: result.deferred_mapping_review,
        files: result.bytes?.map((file) => file.toString('base64')) ?? null,
      }) + '\n');
      if (!result.released) process.exitCode = 1;
    }
  } finally {
    await prisma.$disconnect();
  }
}
