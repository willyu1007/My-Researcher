import type { FastifyReply, FastifyRequest } from 'fastify';
import type {
  AdoptPaperWorkspaceRequest,
  ApproveProposalRequest,
  BranchPaperWorkspaceDirectionRequest,
  CreatePaperWorkspaceRequest,
  CreatePaperWorkspaceThreadRequest,
  CreatePaperWorkspaceTurnRequest,
  DeletePaperWorkspaceRequest,
  InterruptPaperWorkspaceThreadRequest,
  PaperWorkspaceOriginChannel,
  ReconcileWorkspaceCommandRequest,
  RejectProposalRequest,
  UpdatePaperWorkspaceRequest,
  UpdatePaperWorkspaceThreadRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import { AppError } from '../errors/app-error.js';
import {
  DESKTOP_PRIVILEGED_TOKEN_HEADER,
  type DesktopPrivilegedAuthManager,
} from '../services/desktop-privileged-auth.js';
import type { PaperWorkspaceBrokerService } from '../services/paper-workspace-broker-service.js';
import type { PaperWorkspaceService } from '../services/paper-workspace-service.js';

function handleError(reply: FastifyReply, error: unknown) {
  if (error instanceof AppError) {
    return reply.status(error.statusCode).send({
      error: {
        code: error.errorCode,
        message: error.message,
        details: error.details,
      },
    });
  }
  const req = (reply as { request?: { log?: { error: (err: unknown, msg?: string) => void } } })
    .request;
  if (req?.log?.error) {
    req.log.error(error, 'paper-workspace error');
  } else {
    console.error('[paper-workspace]', error);
  }
  return reply.status(500).send({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Unexpected paper-workspace failure.',
    },
  });
}

export class PaperWorkspaceController {
  constructor(
    private readonly service: PaperWorkspaceService,
    private readonly broker: PaperWorkspaceBrokerService,
    private readonly authManager: DesktopPrivilegedAuthManager,
  ) {}

  private resolveOriginChannel(request: FastifyRequest): PaperWorkspaceOriginChannel {
    const rawHeader = request.headers[DESKTOP_PRIVILEGED_TOKEN_HEADER];
    const supplied =
      typeof rawHeader === 'string'
        ? rawHeader.trim().length > 0
        : Array.isArray(rawHeader) && rawHeader.some((v) => v.trim().length > 0);
    if (supplied) {
      if (this.authManager.verifyHeader(rawHeader)) {
        return 'desktop_privileged';
      }
      throw new AppError(
        403,
        'INVALID_DESKTOP_PAIRING_TOKEN',
        'Desktop pairing token is invalid or stale after backend restart. Please reload the desktop window.',
      );
    }
    return 'browser_fallback';
  }

  listWorkspaces = async (
    request: FastifyRequest<{ Querystring: { include_archived?: string } }>,
    reply: FastifyReply,
  ) => {
    try {
      const includeArchived =
        request.query.include_archived === 'true' || request.query.include_archived === '1';
      const items = await this.service.listWorkspaces({ includeArchived });
      return reply.status(200).send({ items });
    } catch (error) {
      return handleError(reply, error);
    }
  };

  createWorkspace = async (
    request: FastifyRequest<{ Body: CreatePaperWorkspaceRequest }>,
    reply: FastifyReply,
  ) => {
    try {
      const result = await this.service.createWorkspace(request.body);
      return reply.status(201).send(result);
    } catch (error) {
      return handleError(reply, error);
    }
  };

  adoptWorkspace = async (
    request: FastifyRequest<{ Body: AdoptPaperWorkspaceRequest }>,
    reply: FastifyReply,
  ) => {
    try {
      const result = await this.service.adoptWorkspace(request.body);
      return reply.status(result.adopted_existing ? 200 : 201).send(result);
    } catch (error) {
      return handleError(reply, error);
    }
  };

  getWorkspace = async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply,
  ) => {
    try {
      const result = await this.service.getWorkspace(request.params.id);
      return reply.status(200).send(result);
    } catch (error) {
      return handleError(reply, error);
    }
  };

  updateWorkspace = async (
    request: FastifyRequest<{ Params: { id: string }; Body: UpdatePaperWorkspaceRequest }>,
    reply: FastifyReply,
  ) => {
    try {
      const workspace = await this.service.updateWorkspace(request.params.id, request.body);
      return reply.status(200).send({ workspace });
    } catch (error) {
      return handleError(reply, error);
    }
  };

  deleteWorkspace = async (
    request: FastifyRequest<{
      Params: { id: string };
      Body?: DeletePaperWorkspaceRequest;
      Querystring?: { confirm_delete?: string };
    }>,
    reply: FastifyReply,
  ) => {
    try {
      const confirmDelete =
        request.body?.confirm_delete === true
        || request.query?.confirm_delete === 'true'
        || request.query?.confirm_delete === '1';
      const result = await this.service.deleteWorkspace(request.params.id, {
        confirm_delete: confirmDelete,
      });
      return reply.status(200).send(result);
    } catch (error) {
      return handleError(reply, error);
    }
  };

  branchNewDirection = async (
    request: FastifyRequest<{
      Params: { id: string };
      Body: BranchPaperWorkspaceDirectionRequest;
    }>,
    reply: FastifyReply,
  ) => {
    try {
      const result = await this.service.branchNewDirection(request.params.id, request.body);
      return reply.status(201).send(result);
    } catch (error) {
      return handleError(reply, error);
    }
  };

  getProjection = async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply,
  ) => {
    try {
      const projection = await this.service.getProjection(request.params.id);
      return reply.status(200).send(projection);
    } catch (error) {
      return handleError(reply, error);
    }
  };

  listMaterials = async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply,
  ) => {
    try {
      const result = await this.service.listMaterials(request.params.id);
      return reply.status(200).send(result);
    } catch (error) {
      return handleError(reply, error);
    }
  };

  getMaterialDiff = async (
    request: FastifyRequest<{ Params: { id: string }; Querystring: { path?: string } }>,
    reply: FastifyReply,
  ) => {
    try {
      const relPath = request.query.path ?? '';
      const result = await this.service.getMaterialDiff(request.params.id, relPath);
      return reply.status(200).send(result);
    } catch (error) {
      return handleError(reply, error);
    }
  };

  listThreads = async (
    request: FastifyRequest<{ Params: { id: string }; Querystring: { include_archived?: string } }>,
    reply: FastifyReply,
  ) => {
    try {
      const includeArchived =
        request.query.include_archived === 'true' || request.query.include_archived === '1';
      const items = await this.service.listThreads(request.params.id, { includeArchived });
      return reply.status(200).send({ items });
    } catch (error) {
      return handleError(reply, error);
    }
  };

  createThread = async (
    request: FastifyRequest<{ Params: { id: string }; Body: CreatePaperWorkspaceThreadRequest }>,
    reply: FastifyReply,
  ) => {
    try {
      const thread = await this.service.createThread(request.params.id, request.body ?? {});
      return reply.status(201).send({ thread });
    } catch (error) {
      return handleError(reply, error);
    }
  };

  updateThread = async (
    request: FastifyRequest<{
      Params: { id: string; threadId: string };
      Body: UpdatePaperWorkspaceThreadRequest;
    }>,
    reply: FastifyReply,
  ) => {
    try {
      const thread = await this.service.updateThread(
        request.params.id,
        request.params.threadId,
        request.body,
      );
      return reply.status(200).send({ thread });
    } catch (error) {
      return handleError(reply, error);
    }
  };

  getThreadSnapshot = async (
    request: FastifyRequest<{ Params: { id: string; threadId: string } }>,
    reply: FastifyReply,
  ) => {
    try {
      const snapshot = await this.service.getThreadSnapshot(
        request.params.id,
        request.params.threadId,
      );
      return reply.status(200).send(snapshot);
    } catch (error) {
      return handleError(reply, error);
    }
  };

  startTurn = async (
    request: FastifyRequest<{
      Params: { id: string; threadId: string };
      Body: CreatePaperWorkspaceTurnRequest;
    }>,
    reply: FastifyReply,
  ) => {
    try {
      const originChannel = this.resolveOriginChannel(request);
      const result = await this.broker.startTurn(
        request.params.id,
        request.params.threadId,
        request.body,
        { originChannel },
      );
      return reply.status(201).send(result);
    } catch (error) {
      return handleError(reply, error);
    }
  };

  interruptThread = async (
    request: FastifyRequest<{
      Params: { id: string; threadId: string };
      Body?: InterruptPaperWorkspaceThreadRequest | null;
    }>,
    reply: FastifyReply,
  ) => {
    try {
      const originChannel = this.resolveOriginChannel(request);
      const body = request.body && typeof request.body === 'object' ? request.body : undefined;
      const result = await this.broker.interruptThread(
        request.params.id,
        request.params.threadId,
        {
          originChannel,
          expectedRunId: body?.expected_run_id ?? null,
          expectedSubmissionId: body?.expected_submission_id ?? null,
        },
      );
      return reply.status(200).send(result);
    } catch (error) {
      return handleError(reply, error);
    }
  };

  streamThreadEvents = async (
    request: FastifyRequest<{
      Params: { id: string; threadId: string };
      Querystring: { after_seq?: string; once?: string };
    }>,
    reply: FastifyReply,
  ) => {
    try {
      const queryAfterSeq = Math.max(0, Number.parseInt(request.query.after_seq ?? '0', 10) || 0);
      const rawLastEventId = request.headers['last-event-id'];
      const headerEventIdStr = Array.isArray(rawLastEventId) ? rawLastEventId[0] : rawLastEventId;
      const headerAfterSeq = headerEventIdStr
        ? Math.max(0, Number.parseInt(headerEventIdStr.trim(), 10) || 0)
        : 0;
      const afterSeq = Math.max(queryAfterSeq, headerAfterSeq);
      const once = request.query.once === '1' || request.query.once === 'true';

      const REPLAY_PAGE_SIZE = 500;
      const drainReplayBacklog = async (
        startCursor: number,
        onEvent: (evt: { seq: number; event_type: string; [key: string]: unknown }) => void,
        shouldStop?: () => boolean,
      ): Promise<{ reset_required: boolean; snapshot_seq: number }> => {
        let cursor = startCursor;
        for (;;) {
          if (shouldStop?.()) {
            return { reset_required: false, snapshot_seq: 0 };
          }
          const page = await this.broker.listThreadEventsForStream(
            request.params.id,
            request.params.threadId,
            cursor,
          );
          if (shouldStop?.()) {
            return { reset_required: false, snapshot_seq: page.snapshot_seq };
          }
          if (page.reset_required) {
            return { reset_required: true, snapshot_seq: page.snapshot_seq };
          }
          for (const evt of page.events) {
            if (shouldStop?.()) {
              return { reset_required: false, snapshot_seq: page.snapshot_seq };
            }
            onEvent(evt as unknown as { seq: number; event_type: string; [key: string]: unknown });
          }
          const lastEvt = page.events[page.events.length - 1];
          if (!lastEvt || page.events.length < REPLAY_PAGE_SIZE || lastEvt.seq <= cursor) {
            return { reset_required: false, snapshot_seq: page.snapshot_seq };
          }
          cursor = lastEvt.seq;
        }
      };

      if (once) {
        let body = '';
        const drained = await drainReplayBacklog(afterSeq, (evt) => {
          body += `id: ${evt.seq}\nevent: ${evt.event_type}\ndata: ${JSON.stringify(evt)}\n\n`;
        });
        if (drained.reset_required) {
          body = `event: reset_required\ndata: ${JSON.stringify({ snapshot_seq: drained.snapshot_seq })}\n\n`;
        }
        return reply
          .status(200)
          .header('content-type', 'text/event-stream; charset=utf-8')
          .header('cache-control', 'no-cache, no-transform')
          .send(body);
      }

      // Subscribe and buffer BEFORE reading persisted replay so no event committed between
      // replay query and live subscription can ever be dropped.
      type StreamEventItem = { seq: number; event_type: string; [key: string]: unknown };
      let replaying = true;
      let lastSentSeq = afterSeq;
      let streamClosed = false;
      let heartbeat: NodeJS.Timeout | null = null;
      const bufferedEvents: StreamEventItem[] = [];
      const pendingLiveEvents = new Map<number, StreamEventItem>();
      let gapDrainInFlight = false;
      let gapDrainRequested = false;
      const isDisconnected = () =>
        streamClosed
        || reply.raw.destroyed
        || reply.raw.writableEnded
        || Boolean(request.raw.socket?.destroyed);

      const writeEvent = (evt: StreamEventItem) => {
        if (isDisconnected()) return;
        if (evt.seq <= lastSentSeq) return;
        lastSentSeq = evt.seq;
        reply.raw.write(`id: ${evt.seq}\nevent: ${evt.event_type}\ndata: ${JSON.stringify(evt)}\n\n`);
      };

      const flushContiguousPending = () => {
        while (!isDisconnected()) {
          const nextEvt = pendingLiveEvents.get(lastSentSeq + 1);
          if (!nextEvt) break;
          pendingLiveEvents.delete(lastSentSeq + 1);
          writeEvent(nextEvt);
        }
        for (const seq of pendingLiveEvents.keys()) {
          if (seq <= lastSentSeq) {
            pendingLiveEvents.delete(seq);
          }
        }
      };

      // R49-P2-3: Deliver live thread events strictly in sequence order. When concurrent DB
      // transactions resolve out of order (e.g. N+1 fires before N), buffer N+1 and backfill
      // missing persisted events via drainReplayBacklog before advancing the cursor.
      const drainLiveGap = async () => {
        if (gapDrainInFlight || isDisconnected()) {
          gapDrainRequested = true;
          return;
        }
        gapDrainInFlight = true;
        try {
          do {
            gapDrainRequested = false;
            flushContiguousPending();
            if (isDisconnected() || pendingLiveEvents.size === 0) break;
            const drained = await drainReplayBacklog(lastSentSeq, writeEvent, isDisconnected);
            if (isDisconnected()) break;
            if (drained.reset_required) {
              cleanup();
              if (!reply.raw.destroyed && !reply.raw.writableEnded) {
                reply.raw.write(
                  `event: reset_required\ndata: ${JSON.stringify({ snapshot_seq: drained.snapshot_seq })}\n\n`,
                );
                reply.raw.end();
              }
              return;
            }
            flushContiguousPending();
          } while (!isDisconnected() && (gapDrainRequested || pendingLiveEvents.size > 0));
        } catch {
          // Next live event or client reconnect will recover from persisted sequence cursor.
        } finally {
          gapDrainInFlight = false;
        }
      };

      const deliverLiveEvent = (evt: StreamEventItem) => {
        if (isDisconnected()) return;
        if (evt.seq <= lastSentSeq) return;
        pendingLiveEvents.set(evt.seq, evt);
        if (!gapDrainInFlight) {
          flushContiguousPending();
        }
        if (pendingLiveEvents.size > 0) {
          void drainLiveGap();
        }
      };

      const unsubscribe = this.broker.subscribeThreadEvents(request.params.threadId, (evt) => {
        if (streamClosed) return;
        if (replaying) {
          bufferedEvents.push(evt as unknown as StreamEventItem);
          return;
        }
        deliverLiveEvent(evt as unknown as StreamEventItem);
      });

      const cleanup = () => {
        if (streamClosed) return;
        streamClosed = true;
        bufferedEvents.length = 0;
        pendingLiveEvents.clear();
        if (heartbeat) {
          clearInterval(heartbeat);
          heartbeat = null;
        }
        unsubscribe();
      };

      // R16-P2-4: Install disconnect cleanup immediately after subscribing (BEFORE awaiting replay)
      // so client disconnects or rapid thread switches during replay never leak listeners or timers.
      reply.raw.once('close', cleanup);
      request.raw.once('aborted', cleanup);
      request.raw.socket?.once('close', cleanup);

      // Validate workspace/thread and drain first page BEFORE hijacking reply so 404/400 still return JSON errors.
      let firstPage: Awaited<ReturnType<PaperWorkspaceBrokerService['listThreadEventsForStream']>>;
      try {
        firstPage = await this.broker.listThreadEventsForStream(
          request.params.id,
          request.params.threadId,
          afterSeq,
        );
      } catch (replayErr) {
        cleanup();
        throw replayErr;
      }

      if (isDisconnected()) {
        cleanup();
        reply.hijack();
        return;
      }

      reply.hijack();
      reply.raw.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });

      if (firstPage.reset_required) {
        cleanup();
        if (!reply.raw.destroyed && !reply.raw.writableEnded) {
          reply.raw.write(
            `event: reset_required\ndata: ${JSON.stringify({ snapshot_seq: firstPage.snapshot_seq })}\n\n`,
          );
          reply.raw.end();
        }
        return;
      }

      for (const evt of firstPage.events) {
        if (isDisconnected()) {
          cleanup();
          return;
        }
        writeEvent(evt as unknown as { seq: number; event_type: string; [key: string]: unknown });
      }
      // R6-P2-7: Drain any remaining backlog pages (> 500 retained events) BEFORE switching to live delivery!
      if (firstPage.events.length >= REPLAY_PAGE_SIZE && !isDisconnected()) {
        let tail: { reset_required: boolean; snapshot_seq: number };
        try {
          tail = await drainReplayBacklog(lastSentSeq, writeEvent, isDisconnected);
        } catch {
          cleanup();
          if (!reply.raw.destroyed && !reply.raw.writableEnded) {
            reply.raw.end();
          }
          return;
        }
        if (isDisconnected()) {
          cleanup();
          return;
        }
        if (tail.reset_required) {
          cleanup();
          if (!reply.raw.destroyed && !reply.raw.writableEnded) {
            reply.raw.write(
              `event: reset_required\ndata: ${JSON.stringify({ snapshot_seq: tail.snapshot_seq })}\n\n`,
            );
            reply.raw.end();
          }
          return;
        }
      }
      if (isDisconnected()) {
        cleanup();
        return;
      }
      bufferedEvents.sort((a, b) => a.seq - b.seq);
      replaying = false;
      for (const evt of bufferedEvents) {
        if (isDisconnected()) {
          cleanup();
          return;
        }
        deliverLiveEvent(evt);
      }
      bufferedEvents.length = 0;

      if (isDisconnected()) {
        cleanup();
        return;
      }

      heartbeat = setInterval(() => {
        if (isDisconnected()) {
          cleanup();
          return;
        }
        reply.raw.write(': keepalive\n\n');
      }, 15_000);
      heartbeat.unref();
    } catch (error) {
      return handleError(reply, error);
    }
  };

  listProposals = async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply,
  ) => {
    try {
      const items = await this.broker.listProposals(request.params.id);
      return reply.status(200).send({ items });
    } catch (error) {
      return handleError(reply, error);
    }
  };

  approveProposal = async (
    request: FastifyRequest<{
      Params: { id: string; proposalId: string };
      Body?: ApproveProposalRequest;
    }>,
    reply: FastifyReply,
  ) => {
    try {
      this.authManager.assertPrivilegedRequest(request);
      const result = await this.broker.approveProposal(
        request.params.id,
        request.params.proposalId,
        request.body ?? {},
      );
      return reply.status(200).send(result);
    } catch (error) {
      return handleError(reply, error);
    }
  };

  rejectProposal = async (
    request: FastifyRequest<{
      Params: { id: string; proposalId: string };
      Body: RejectProposalRequest;
    }>,
    reply: FastifyReply,
  ) => {
    try {
      this.authManager.assertPrivilegedRequest(request);
      const proposal = await this.broker.rejectProposal(
        request.params.id,
        request.params.proposalId,
        request.body,
      );
      return reply.status(200).send({ proposal });
    } catch (error) {
      return handleError(reply, error);
    }
  };

  listCommands = async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply,
  ) => {
    try {
      const items = await this.broker.listCommands(request.params.id);
      return reply.status(200).send({ items });
    } catch (error) {
      return handleError(reply, error);
    }
  };

  reconcileCommand = async (
    request: FastifyRequest<{
      Params: { id: string; commandId: string };
      Body: ReconcileWorkspaceCommandRequest;
    }>,
    reply: FastifyReply,
  ) => {
    try {
      this.authManager.assertPrivilegedRequest(request);
      const command = await this.broker.reconcileCommand(
        request.params.id,
        request.params.commandId,
        request.body,
      );
      return reply.status(200).send({ command });
    } catch (error) {
      return handleError(reply, error);
    }
  };

  reconcileNativeCodexClaim = async (
    request: FastifyRequest<{
      Params: { claimArtifactId: string };
      Body: { disposition: 'allow_retry' | 'mark_completed' | 'mark_failed_terminal'; rationale: string };
    }>,
    reply: FastifyReply,
  ) => {
    try {
      this.authManager.assertPrivilegedRequest(request);
      const result = await this.broker.reconcileNativeCodexClaim(
        request.params.claimArtifactId,
        request.body,
      );
      return reply.status(200).send(result);
    } catch (error) {
      return handleError(reply, error);
    }
  };

  rematerializeN7Checkpoint = async (
    request: FastifyRequest<{
      Params: { id: string };
      Body?: {
        expected_checkpoint_id?: string;
        expected_target_snapshot_hash?: string | null;
        expected_workflow_run_id?: string | null;
      };
    }>,
    reply: FastifyReply,
  ) => {
    try {
      this.authManager.assertPrivilegedRequest(request);
      const body = request.body ?? {};
      const result = await this.broker.rematerializeN7Checkpoint(request.params.id, {
        expected_checkpoint_id: body.expected_checkpoint_id ?? '',
        expected_target_snapshot_hash: body.expected_target_snapshot_hash ?? null,
        expected_workflow_run_id: body.expected_workflow_run_id ?? null,
      });
      return reply.status(200).send(result);
    } catch (error) {
      return handleError(reply, error);
    }
  };

  parseLiteratureImportFile = async (
    request: FastifyRequest<{ Body: { file_path: string } }>,
    reply: FastifyReply,
  ) => {
    try {
      this.authManager.assertPrivilegedRequest(request);
      const result = await this.broker.parseLocalLiteratureImportFile(request.body.file_path);
      return reply.status(200).send(result);
    } catch (error) {
      return handleError(reply, error);
    }
  };
}
