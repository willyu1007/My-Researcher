import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ExperimentFoundationV2AssetType } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-v2-contracts';
import { AppError } from '../errors/app-error.js';
import { ExperimentFoundationExecutionBundleV2ConstraintError } from '../repositories/experiment-foundation-execution-bundle-v2.repository.js';
import type { ExperimentFoundationExecutionBundleV2Service } from '../services/experiment-foundation-execution-bundle-v2-service.js';
import type { ExperimentFoundationV2Service, ExperimentFoundationV2CreateAssetDraftInput } from '../services/experiment-foundation-v2-service.js';

type AssetService = Pick<ExperimentFoundationV2Service, 'createAssetDraft' | 'updateAssetDraft' | 'freezeAssetDraft' | 'appendLifecycleEvent' | 'createReadinessAttestation'>;
type BundleService = Pick<ExperimentFoundationExecutionBundleV2Service, 'putDraft' | 'freezeActiveRevision'>;
export type AssetTypeParams = { asset_type: ExperimentFoundationV2AssetType };
export type AssetParams = AssetTypeParams & { logical_id: string };
export type RevisionParams = AssetParams & { revision: string };
export type CreateBody = Omit<ExperimentFoundationV2CreateAssetDraftInput, 'asset_type'>;
export type UpdateBody = Omit<CreateBody, 'logical_id'> & { expected_state_version: number };
export type FreezeBody = Omit<Parameters<AssetService['freezeAssetDraft']>[0], keyof AssetParams>;
export type LifecycleBody = Omit<Parameters<AssetService['appendLifecycleEvent']>[0], 'asset'> & { revision_sequence: number; content_hash: string };
export type ReadinessBody = Parameters<AssetService['createReadinessAttestation']>[0];
export type BundleParams = { logical_id: string };
export type BundleDraftBody = Omit<Parameters<BundleService['putDraft']>[0], 'bundle_key'>;
export type BundleFreezeBody = Omit<Parameters<BundleService['freezeActiveRevision']>[0], 'bundle_key'>;

export class ExperimentFoundationAssetAuthoringV2Controller {
  constructor(private readonly assets: AssetService, private readonly bundles: BundleService) {}

  create = async (request: FastifyRequest<{ Params: AssetTypeParams; Body: CreateBody }>, reply: FastifyReply) =>
    this.respond(request, reply, async () => reply.status(201).send(await this.assets.createAssetDraft({
      ...request.body, asset_type: request.params.asset_type,
    } as ExperimentFoundationV2CreateAssetDraftInput)));

  update = async (request: FastifyRequest<{ Params: AssetParams; Body: UpdateBody }>, reply: FastifyReply) =>
    this.respond(request, reply, async () => reply.send(await this.assets.updateAssetDraft({
      ...request.body, ...request.params,
    } as ExperimentFoundationV2CreateAssetDraftInput & { expected_state_version: number })));

  freeze = async (request: FastifyRequest<{ Params: AssetParams; Body: FreezeBody }>, reply: FastifyReply) =>
    this.respond(request, reply, async () => {
      const result = await this.assets.freezeAssetDraft({ ...request.body, ...request.params });
      return reply.status(result.replayed ? 200 : 201).send(result);
    });

  lifecycle = async (request: FastifyRequest<{ Params: RevisionParams; Body: LifecycleBody }>, reply: FastifyReply) =>
    this.respond(request, reply, async () => {
      const { revision_sequence, content_hash, ...command } = request.body;
      const { revision, ...identity } = request.params;
      return reply.status(201).send(await this.assets.appendLifecycleEvent({ ...command,
        asset: { ...identity, revision_id: revision, revision_sequence, content_hash },
      }));
    });

  readiness = async (request: FastifyRequest<{ Body: ReadinessBody }>, reply: FastifyReply) =>
    this.respond(request, reply, async () => {
      const result = await this.assets.createReadinessAttestation(request.body);
      return reply.status(result.replayed ? 200 : 201).send(result);
    });

  putBundle = async (request: FastifyRequest<{ Params: BundleParams; Body: BundleDraftBody }>, reply: FastifyReply) =>
    this.respond(request, reply, async () => reply.send(await this.bundles.putDraft({
      ...request.body, bundle_key: request.params.logical_id,
    })));

  freezeBundle = async (request: FastifyRequest<{ Params: BundleParams; Body: BundleFreezeBody }>, reply: FastifyReply) =>
    this.respond(request, reply, async () => reply.send(await this.bundles.freezeActiveRevision({
      ...request.body, bundle_key: request.params.logical_id,
    })));

  private async respond(request: FastifyRequest, reply: FastifyReply, operation: () => Promise<FastifyReply>) {
    try { return await operation(); }
    catch (error) {
      if (error instanceof AppError) {
        return reply.status(error.statusCode).send({ error: { code: error.errorCode, message: error.message, details: error.details } });
      }
      if (error instanceof ExperimentFoundationExecutionBundleV2ConstraintError) {
        const invalid = error.reasonCode === 'EXECUTION_BUNDLE_INVALID';
        return reply.status(invalid ? 400 : 409).send({ error: {
          code: invalid ? 'INVALID_PAYLOAD' : 'VERSION_CONFLICT', message: error.message,
          details: { reason_code: error.reasonCode },
        } });
      }
      request.log.error({ err: error }, 'experiment-foundation asset authoring v2 failed');
      return reply.status(500).send({ error: { code: 'INTERNAL_ERROR', message: 'Unexpected asset authoring failure.' } });
    }
  }
}
