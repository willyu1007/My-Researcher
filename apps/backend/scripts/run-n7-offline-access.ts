import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { getPrismaClient } from '../src/repositories/prisma/prisma-client.js';
import { PrismaExperimentPreparationRepository } from '../src/repositories/prisma/prisma-experiment-preparation-repository.js';
import { N7OfflineAccessService, type N7OfflineProtocol } from '../src/services/n7-offline-access-service.js';

const [action, protocolFile, confirmationId, replayRoot, replayScript] = process.argv.slice(2);
const journal = process.env.N7_MANAGED_ACCESS_JOURNAL;
if (!journal || !isAbsolute(journal) || !protocolFile || !confirmationId
  || (action !== 'offline_measurement' && action !== 'confirmation_data' && action !== 'confirmation_result')
  || (action === 'offline_measurement' && (!replayRoot || (replayScript !== 'reader-replay.py' && replayScript !== 'check-readiness.py')))) {
  throw new Error('Usage: set N7_MANAGED_ACCESS_JOURNAL to the provisioned absolute journal path, then pass action, protocol JSON, Human confirmation ID, and for offline_measurement the replay root and runner filename.');
}

const prisma = getPrismaClient();
try {
  const protocol: N7OfflineProtocol = JSON.parse(await readFile(protocolFile, 'utf8'));
  const preparations = new PrismaExperimentPreparationRepository(prisma);
  const access = new N7OfflineAccessService(journal, {
    resolve: async (preparationId, protocolId, protocolHash) => {
      const [receipt, confirmation] = await Promise.all([
        preparations.find(preparationId),
        prisma.paperImplementationHumanConfirmationRecord.findUnique({ where: { id: confirmationId } }),
      ]);
      if (!receipt || !confirmation || confirmation.implementationProjectId !== receipt.implementation_project_id
        || confirmation.status !== 'active' || confirmation.confirmedByActorType !== 'human'
        || confirmation.confirmationScope !== 'work_order_admission'
        || !Array.isArray(confirmation.targetRefs) || !confirmation.targetRefs.some((ref) =>
          ref && typeof ref === 'object' && !Array.isArray(ref)
          && ref.ref_type === 'n7_access_protocol' && ref.ref_id === protocolId)
        || !Array.isArray(confirmation.reviewedSources) || !confirmation.reviewedSources.some((entry) => {
          if (!entry || typeof entry !== 'object' || Array.isArray(entry) || entry.source_hash !== protocolHash) return false;
          const ref = entry.source_ref;
          return ref && typeof ref === 'object' && !Array.isArray(ref)
            && ref.ref_type === 'n7_access_protocol' && ref.ref_id === protocolId;
        })) throw new Error('N7_PROTOCOL_NOT_FROZEN');
      await preparations.assertAcceptedSource(receipt, { requireN7Source: true });
      return { sourceHash: receipt.preview.source_hash, frozenAt: confirmation.createdAt.toISOString() };
    },
  });

  if (action === 'offline_measurement') {
    const root = resolve(replayRoot!);
    const paths = (protocol.targets?.offline_measurement ?? []).map(({ path }) => relative(root, resolve(path)));
    if (!paths.includes(replayScript!) || new Set(paths).size !== paths.length
      || paths.some((path) => !path || isAbsolute(path) || path === '..' || path.startsWith(`..${sep}`))) {
      throw new Error('N7_REPLAY_FILES_OUTSIDE_SCOPE');
    }
    const files = await access.read(protocol, action);
    const staging = await mkdtemp(join(tmpdir(), 'n7-replay-'));
    try {
      for (const [index, path] of paths.entries()) {
        const target = join(staging, path);
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, files[index]!);
      }
      const result = spawnSync('python3', [replayScript!], { cwd: staging, stdio: 'inherit' });
      if (result.error) throw result.error;
      if (result.status !== 0) throw new Error('N7_OFFLINE_REPLAY_FAILED');
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
  } else {
    const files = await access.read(protocol, action);
    process.stdout.write(JSON.stringify(files.map((file) => file.toString('base64'))) + '\n');
  }
} finally {
  await prisma.$disconnect();
}
