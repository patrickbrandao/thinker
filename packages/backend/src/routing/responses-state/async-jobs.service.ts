import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import type { Response as ExpressResponse } from 'express';
import { DetachedResponse, detachedRequest } from './detached-response';
import { isWebhookUrl, JobWebhookService, webhookUrl } from './job-webhook.service';
import { isRecord, type Json, newId } from './responses-items';
import { ownerOf, type ProxyRequest, type ProxyRunner, sendError } from './responses-state.service';
import { ResponsesStoreService, type StateOwner, type StoredRow } from './responses-store.service';

/** A result larger than this is not kept (base64 included). */
const MAX_RESULT_BYTES = 64 * 1024 * 1024;

/**
 * `POST /v1/async/<route>`: the same request and answer as `/v1/<route>`, but
 * the caller gets a job id at once and reads the result later, by polling or
 * on the URL in `x-thinker-webhook`.
 */
@Injectable()
export class AsyncJobsService {
  private readonly logger = new Logger(AsyncJobsService.name);
  private readonly running = new Map<string, { agentId: string; cancel: () => void }>();

  constructor(
    private readonly store: ResponsesStoreService,
    private readonly webhooks: JobWebhookService,
  ) {}

  start(req: ProxyRequest, res: ExpressResponse, route: string, run: ProxyRunner): void {
    const webhook = webhookUrl(req);
    if (webhook && !isWebhookUrl(webhook)) {
      return sendError(res, 400, 'x-thinker-webhook must be an http(s) URL.');
    }
    const owner = ownerOf(req);
    const id = newId('job');
    const createdAt = Math.floor(Date.now() / 1000);
    const body: Json = { ...(isRecord(req.body) ? req.body : {}) };
    delete body.stream;
    delete body.background;
    const job: Json = { id, object: 'async.job', route, status: 'pending', created_at: createdAt };
    const view = detachedRequest(req, body);

    const chunks: Buffer[] = [];
    let size = 0;
    let status = 200;
    let contentType = '';
    const detached = new DetachedResponse(view, {
      onHead: (code, headers) => {
        status = code;
        contentType = headers['content-type'] ?? '';
      },
      onBytes: (bytes) => {
        size += bytes.length;
        if (size <= MAX_RESULT_BYTES) chunks.push(bytes);
      },
      onEnd: () => {
        this.running.delete(id);
        const result =
          size > MAX_RESULT_BYTES
            ? { error: { message: 'The result is too large to keep.', type: 'server_error' } }
            : readResult(Buffer.concat(chunks), contentType);
        const done: Json = {
          ...job,
          status: status < 400 && size <= MAX_RESULT_BYTES ? 'completed' : 'failed',
          completed_at: Math.floor(Date.now() / 1000),
          status_code: status,
          result,
        };
        void this.store.save(owner, {
          id,
          kind: 'async',
          status: String(done.status),
          response: done,
        });
        this.webhooks.deliver(req, done);
      },
    });
    this.running.set(id, { agentId: owner.agentId, cancel: () => detached.cancel() });
    void this.store.save(owner, {
      id,
      kind: 'async',
      status: 'in_progress',
      background: true,
      model: typeof body.model === 'string' ? body.model : null,
      response: job,
    });

    run(view, detached.asExpress()).catch((err) => {
      this.logger.error(`Async job failed: ${String(err)}`);
      if (!detached.writableEnded) {
        sendError(detached.asExpress(), 500, 'The gateway could not run this request.');
      }
    });
    res.status(202).json(job);
  }

  /** The job as the caller reads it; null when unknown. */
  async read(owner: StateOwner, id: string): Promise<{ status: number; job: Json } | null> {
    const row = await this.store.get(owner, 'async', id);
    if (!row) return null;
    return { status: row.status === 'in_progress' ? 202 : 200, job: jobOf(row) };
  }

  async cancel(owner: StateOwner, id: string): Promise<Json | null> {
    const row = await this.store.get(owner, 'async', id);
    if (!row) return null;
    const live = this.running.get(id);
    if (!live || live.agentId !== owner.agentId) return jobOf(row);
    this.running.delete(id);
    const job = { ...jobOf(row), status: 'cancelled' };
    await this.store.save(owner, { id, kind: 'async', status: 'cancelled', response: job });
    live.cancel();
    return job;
  }

  @Interval(30_000)
  async heartbeat(): Promise<void> {
    await this.store.heartbeat([...this.running.keys()]);
  }
}

const jobOf = (row: StoredRow): Json =>
  isRecord(row.response)
    ? { ...row.response, ...(row.status === 'failed' ? { status: 'failed' } : {}) }
    : { id: row.id, object: 'async.job', status: row.status };

function readResult(bytes: Buffer, contentType: string): unknown {
  if (contentType.includes('json')) {
    try {
      return JSON.parse(bytes.toString('utf8')) as unknown;
    } catch {
      return bytes.toString('utf8');
    }
  }
  if (contentType.startsWith('text/')) return bytes.toString('utf8');
  return { content_type: contentType, data: bytes.toString('base64') };
}
