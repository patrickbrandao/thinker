import { Injectable, Logger, Optional } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import type { Request, Response as ExpressResponse } from 'express';
import { AgentRecordingConfigService } from '../../common/services/agent-recording-config.service';
import type { IngestionContext } from '../../otlp/interfaces/ingestion-context.interface';
import { DetachedResponse, detachedRequest } from './detached-response';
import { JobWebhookService } from './job-webhook.service';
import {
  asCompactionResponse,
  asSummaryRequest,
  expandSummaries,
  inputItems,
  isCompactionRequest,
  isRecord,
  type Json,
  newId,
  pendingResponse,
  replayItems,
  responseEvents,
  ResponsesStreamTap,
  SseEventReader,
  sseEvent,
  TERMINAL_EVENTS,
} from './responses-items';
import { ResponsesStoreService, type StateOwner } from './responses-store.service';

export type ProxyRequest = Request & { ingestionContext: IngestionContext };
/** Runs one request through the proxy pipeline and writes its answer to `res`. */
export type ProxyRunner = (req: ProxyRequest, res: ExpressResponse) => Promise<void>;

/**
 * Answers a WebSocket connection remembers by itself, so a `store: false`
 * client can still continue from the previous one. Values are whole histories.
 */
export type ConnectionMemory = Map<string, Json[]>;

interface Turn {
  owner: StateOwner;
  /** The client's own body, for the fields the answer echoes. */
  body: Json;
  /** What this request sent, references resolved. */
  own: Json[];
  history: Json[];
  previousResponseId: string | null;
  conversationId: string | null;
  persist: boolean;
  memory?: ConnectionMemory;
}

interface WholeAnswer {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

interface Job {
  id: string;
  turn: Turn;
  events: Json[];
  listeners: Set<(event: Json | null) => void>;
  response: Json;
  done: boolean;
  cancel(): void;
}

/** How long a finished background response can still be streamed by id. */
const FINISHED_JOB_STREAM_MS = 5 * 60_000;
const MAX_REMEMBERED = 4;

export const ownerOf = (req: ProxyRequest): StateOwner => ({
  tenantId: req.ingestionContext.tenantId,
  agentId: req.ingestionContext.agentId,
});

const conversationIdOf = (body: Json): string | null => {
  const conversation = body.conversation;
  if (typeof conversation === 'string') return conversation || null;
  return isRecord(conversation) && typeof conversation.id === 'string' ? conversation.id : null;
};

const previousIdOf = (body: Json): string | null =>
  typeof body.previous_response_id === 'string' && body.previous_response_id
    ? body.previous_response_id
    : null;

export function sendError(
  res: ExpressResponse,
  status: number,
  message: string,
  extra: Json = {},
): void {
  const type = status >= 500 ? 'server_error' : 'invalid_request_error';
  res.status(status).json({ error: { message, type, param: null, code: null, ...extra } });
}

/**
 * The state half of the Responses API (ADR 0021): the gateway keeps answers and
 * rebuilds the whole `input` of a request that names one, so continuing a
 * conversation works on any route, including translated ones. Upstreams always
 * run with `store: false`.
 */
@Injectable()
export class ResponsesStateService {
  private readonly logger = new Logger(ResponsesStateService.name);
  private readonly jobs = new Map<string, Job>();

  constructor(
    private readonly store: ResponsesStoreService,
    private readonly webhooks: JobWebhookService,
    @Optional() private readonly recordingConfig?: AgentRecordingConfigService,
  ) {}

  /** `POST /v1/responses`. `run` is the plain proxy pipeline. */
  async handle(
    req: ProxyRequest,
    res: ExpressResponse,
    run: ProxyRunner,
    memory?: ConnectionMemory,
  ): Promise<void> {
    const body = isRecord(req.body) ? req.body : null;
    if (!body) return run(req, res);
    if (previousIdOf(body) && conversationIdOf(body)) {
      return sendError(
        res,
        400,
        "'previous_response_id' cannot be used together with 'conversation'.",
        { param: 'previous_response_id', code: 'mutually_exclusive_parameters' },
      );
    }

    const turn = await this.openTurn(req, body, memory);
    // A reference that leads nowhere stays in the body: the pipeline refuses
    // it with M303, recorded like any other rejected request.
    if (!turn) return run(req, res);

    req.body = this.upstreamBody(turn);
    if (isCompactionRequest(req.body as Json)) return this.compact(req, res, run, turn);
    if (body.background === true) return this.startBackground(req, res, run, turn);
    if (turn.persist || turn.memory) this.tapAnswer(res, turn);
    return run(req, res);
  }

  /** `POST /v1/responses/compact`: the history goes in, its compaction comes out. */
  async compactRoute(req: ProxyRequest, res: ExpressResponse, run: ProxyRunner): Promise<void> {
    const body = isRecord(req.body) ? req.body : {};
    const turn = await this.openTurn(req, { ...body, store: false }, undefined);
    if (!turn) return run(req, res);
    const upstream = this.upstreamBody(turn);
    const items = inputItems(upstream.input);
    const request = {
      ...upstream,
      input: [...items, { type: 'compaction_trigger' }],
      stream: false,
    };
    const answer = await this.runCompaction(req, res, run, request);
    if (!answer) return;
    if (answer.status >= 400 || !isRecord(answer.body)) {
      relayHeaders(res, answer);
      res.status(answer.status).json(answer.body);
      return;
    }
    const compacted = asCompactionResponse(answer.body);
    // Like OpenAI, the user's own messages stay next to the sealed summary.
    const kept = items.filter((item) => item.type === 'message' && item.role === 'user');
    relayHeaders(res, answer);
    res.status(200).json({
      id: newId('resp'),
      object: 'response.compaction',
      created_at: Math.floor(Date.now() / 1000),
      output: [...kept, ...(compacted.output as Json[])],
      usage: compacted.usage ?? null,
    });
  }

  /** The request body with its state expanded, for token counting. */
  async expand(req: ProxyRequest): Promise<Json | null> {
    const body = isRecord(req.body) ? req.body : {};
    const turn = await this.openTurn(req, { ...body, store: false }, undefined);
    return turn && this.upstreamBody(turn);
  }

  // --- Turn ----------------------------------------------------------------

  private async openTurn(
    req: ProxyRequest,
    body: Json,
    memory: ConnectionMemory | undefined,
  ): Promise<Turn | null> {
    const owner = ownerOf(req);
    const previousResponseId = previousIdOf(body);
    const conversationId = conversationIdOf(body);
    const history: Json[] = [];

    if (previousResponseId) {
      const remembered = memory?.get(previousResponseId);
      if (remembered) {
        history.push(...remembered);
      } else {
        const chain = await this.store.chain(owner, previousResponseId);
        if (chain.length === 0) return null;
        for (const row of chain) {
          history.push(...(row.input ?? []));
          if (isRecord(row.response) && Array.isArray(row.response.output)) {
            history.push(...row.response.output.filter(isRecord));
          }
        }
      }
    } else if (conversationId) {
      if (!(await this.store.conversation(owner, conversationId))) return null;
      history.push(...(await this.store.conversationItems(conversationId)));
    }

    const own = await this.resolveReferences(owner, inputItems(body.input), history);
    if (!own) return null;
    return {
      owner,
      body,
      own,
      history,
      previousResponseId,
      conversationId,
      persist: await this.shouldPersist(owner, body),
      ...(memory ? { memory } : {}),
    };
  }

  /**
   * OpenAI stores by default. Thinker does too, except where the owner turned
   * request recording off: there only a request that asks for state keeps any.
   */
  private async shouldPersist(owner: StateOwner, body: Json): Promise<boolean> {
    if (body.background === true || conversationIdOf(body)) return true;
    if (body.store === false) return false;
    if (body.store === true || previousIdOf(body)) return true;
    return (await this.recordingConfig?.isRecording(owner.agentId).catch(() => false)) === true;
  }

  private async resolveReferences(
    owner: StateOwner,
    items: Json[],
    history: Json[],
  ): Promise<Json[] | null> {
    const wanted = items.flatMap((item) =>
      item.type === 'item_reference' && typeof item.id === 'string' ? [item.id] : [],
    );
    if (wanted.length === 0) return items;
    const known = new Map(history.map((item) => [item.id, item]));
    const missing = wanted.filter((id) => !known.has(id));
    if (missing.length > 0) {
      for (const [id, item] of await this.store.itemsById(owner, missing)) known.set(id, item);
    }
    if (wanted.some((id) => !known.has(id))) return null;
    return items.map((item) => (item.type === 'item_reference' ? known.get(item.id)! : item));
  }

  private upstreamBody(turn: Turn): Json {
    const { body } = turn;
    const request: Json = { ...body };
    const referenced = Array.isArray(body.input)
      ? body.input.some((item) => isRecord(item) && item.type === 'item_reference')
      : false;
    if (turn.history.length > 0 || referenced) {
      const own = isCompactionRequest(body)
        ? [...replayItems(turn.own), { type: 'compaction_trigger' }]
        : replayItems(turn.own);
      request.input = [...replayItems(turn.history), ...own];
    }
    request.input = expandSummaries(request.input);
    if (!turn.persist && !turn.memory && turn.history.length === 0) return request;

    for (const field of [
      'previous_response_id',
      'conversation',
      'background',
      'background_options',
    ]) {
      delete request[field];
    }
    request.store = false;
    // Without the sealed content a stored reasoning item could not be replayed.
    const include = Array.isArray(body.include) ? body.include : [];
    if (!include.includes('reasoning.encrypted_content')) {
      request.include = [...include, 'reasoning.encrypted_content'];
    }
    return request;
  }

  // --- Answer --------------------------------------------------------------

  /** The answer as the client expects it, with the state fields it asked for. */
  private describe(turn: Turn, response: Json): Json {
    return {
      ...response,
      previous_response_id: turn.previousResponseId,
      store: turn.persist,
      ...(turn.conversationId ? { conversation: { id: turn.conversationId } } : {}),
      ...(isRecord(turn.body.metadata) ? { metadata: turn.body.metadata } : {}),
    };
  }

  private remember(turn: Turn, response: Json): void {
    const output = Array.isArray(response.output) ? response.output.filter(isRecord) : [];
    const id = String(response.id);
    if (turn.memory) {
      turn.memory.set(id, [...turn.history, ...turn.own, ...output]);
      for (const old of [...turn.memory.keys()].slice(0, -MAX_REMEMBERED)) turn.memory.delete(old);
    }
    if (!turn.persist) return;
    void this.store.save(turn.owner, {
      id,
      kind: 'response',
      status: String(response.status ?? 'completed'),
      model: typeof response.model === 'string' ? response.model : null,
      previousResponseId: turn.previousResponseId,
      conversationId: turn.conversationId,
      background: response.background === true,
      metadata: turn.body.metadata,
      input: turn.own,
      response,
    });
    if (turn.conversationId && response.status !== 'failed' && response.status !== 'cancelled') {
      this.store
        .appendItems(turn.conversationId, [...turn.own, ...output])
        .catch((e) => this.logger.warn(`Failed to extend a conversation: ${String(e)}`));
    }
  }

  /** Stores the answer of a request while it is written to its client. */
  private tapAnswer(res: ExpressResponse, turn: Turn): void {
    const json = res.json.bind(res);
    const write = res.write.bind(res) as (chunk: string) => boolean;
    const end = res.end.bind(res) as (chunk?: string) => ExpressResponse;
    const tap = new ResponsesStreamTap((response, type) => {
      const described = this.describe(turn, response);
      if (TERMINAL_EVENTS.has(type)) this.remember(turn, described);
      return described;
    });
    let streaming = false;
    res.json = ((body: unknown) => {
      if (!isRecord(body) || body.object !== 'response') return json(body);
      const described = this.describe(turn, body);
      this.remember(turn, described);
      return json(described);
    }) as typeof res.json;
    res.write = ((chunk: unknown) => {
      streaming = true;
      const out = tap.feed(textOf(chunk));
      return out ? write(out) : true;
    }) as typeof res.write;
    res.end = ((chunk?: unknown) => {
      if (!streaming) return end(chunk as string);
      const out = (chunk === undefined ? '' : tap.feed(textOf(chunk))) + tap.flush();
      return out ? end(out) : end();
    }) as typeof res.end;
  }

  // --- Compaction ----------------------------------------------------------

  private async compact(
    req: ProxyRequest,
    res: ExpressResponse,
    run: ProxyRunner,
    turn: Turn,
  ): Promise<void> {
    const answer = await this.runCompaction(req, res, run, {
      ...(req.body as Json),
      stream: false,
    });
    if (!answer) return;
    relayHeaders(res, answer);
    if (answer.status >= 400 || !isRecord(answer.body)) {
      res.status(answer.status).json(answer.body);
      return;
    }
    const response = this.describe(turn, asCompactionResponse(answer.body));
    this.remember(turn, response);
    if (turn.body.stream !== true) {
      res.status(200).json(response);
      return;
    }
    res.status(200).setHeader('Content-Type', 'text/event-stream');
    for (const event of responseEvents(response)) res.write(sseEvent(event));
    res.end();
  }

  /**
   * The harness can name the model that writes summaries; its answer then has
   * to be readable by any other model, so the native sealed form is not used.
   */
  private async runCompaction(
    req: ProxyRequest,
    res: ExpressResponse,
    run: ProxyRunner,
    request: Json,
  ): Promise<WholeAnswer | null> {
    const model = await this.store.compactionModel(req.ingestionContext.agentId).catch(() => null);
    const body = model ? { ...asSummaryRequest(request), model } : request;
    return runWhole(req, res, body, run);
  }

  // --- Background ----------------------------------------------------------

  private startBackground(
    req: ProxyRequest,
    res: ExpressResponse,
    run: ProxyRunner,
    turn: Turn,
  ): void {
    const id = newId('resp');
    const upstream = detachedRequest(req, { ...(req.body as Json), stream: true });
    let errorText = '';
    let status = 200;
    const finish = (response: Json) => {
      if (job.done) return;
      job.done = true;
      job.response = response;
      this.remember(turn, response);
      for (const listener of job.listeners) listener(null);
      job.listeners.clear();
      setTimeout(() => this.jobs.delete(id), FINISHED_JOB_STREAM_MS).unref?.();
      this.webhooks.deliver(req, response);
    };
    const emit = (event: Json) => {
      const numbered = { ...event, sequence_number: job.events.length };
      job.events.push(numbered);
      for (const listener of job.listeners) listener(numbered);
    };
    const fail = (message: string, code = 'server_error') => {
      const response: Json = { ...job.response, status: 'failed', error: { code, message } };
      emit({ type: 'response.failed', response });
      finish(response);
    };
    const reader = new SseEventReader((event) => {
      if (job.done) return;
      const type = String(event.type);
      if (type === 'response.created' || type === 'response.queued') return;
      if (type === 'error') {
        fail(String(event.message ?? 'The request failed.'), String(event.code ?? 'server_error'));
        return;
      }
      if (!isRecord(event.response)) return emit(event);
      const response = {
        ...this.describe(turn, event.response),
        id,
        background: true,
        created_at: job.response.created_at,
      };
      emit({ ...event, response });
      if (TERMINAL_EVENTS.has(type)) return finish(response);
      job.response = response;
      void this.store.save(turn.owner, { id, kind: 'response', status: 'in_progress', response });
    });
    const detached = new DetachedResponse(upstream, {
      onHead: (code) => {
        status = code;
      },
      onChunk: (text) => {
        if (status >= 400) errorText += text;
        else reader.feed(text);
      },
      onEnd: () => {
        if (!job.done) fail(errorMessageOf(errorText) ?? 'The request ended without an answer.');
      },
    });
    const job: Job = {
      id,
      turn,
      events: [],
      listeners: new Set(),
      done: false,
      response: this.describe(turn, pendingResponse(id, turn.body, 'queued')),
      cancel: () => {
        const response = { ...job.response, status: 'cancelled' };
        finish(response);
        detached.cancel();
      },
    };
    this.jobs.set(id, job);
    void this.store.save(turn.owner, {
      id,
      kind: 'response',
      status: 'queued',
      model: typeof turn.body.model === 'string' ? turn.body.model : null,
      previousResponseId: turn.previousResponseId,
      conversationId: turn.conversationId,
      background: true,
      metadata: turn.body.metadata,
      input: turn.own,
      response: job.response,
    });
    emit({ type: 'response.created', response: job.response });
    emit({ type: 'response.queued', response: job.response });

    if (turn.body.stream === true) this.streamJob(job, res, 0);
    else res.status(200).json(job.response);

    run(upstream, detached.asExpress()).catch((err) => {
      this.logger.error(`Background response failed: ${String(err)}`);
      if (!job.done) fail('The gateway could not run this request.');
    });
  }

  private streamJob(job: Job, res: ExpressResponse, from: number): void {
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    for (const event of job.events.slice(from)) res.write(sseEvent(event));
    if (job.done) {
      res.end();
      return;
    }
    const listener = (event: Json | null) => {
      if (event) res.write(sseEvent(event));
      else res.end();
    };
    job.listeners.add(listener);
    const keepAlive = setInterval(() => res.write(': keep-alive\n\n'), 15_000);
    res.once('close', () => {
      clearInterval(keepAlive);
      job.listeners.delete(listener);
    });
  }

  /** Streams a background response by id; false when it is no longer in memory. */
  resumeStream(owner: StateOwner, id: string, res: ExpressResponse, after: number | null): boolean {
    const job = this.jobs.get(id);
    if (!job || job.turn.owner.agentId !== owner.agentId) return false;
    this.streamJob(job, res, after === null ? 0 : after + 1);
    return true;
  }

  /** Stops a background response; null when it is not running here. */
  cancel(owner: StateOwner, id: string): Json | null {
    const job = this.jobs.get(id);
    if (!job || job.turn.owner.agentId !== owner.agentId) return null;
    if (!job.done) job.cancel();
    return job.response;
  }

  @Interval(30_000)
  async heartbeat(): Promise<void> {
    await this.store.heartbeat([...this.jobs.values()].filter((j) => !j.done).map((j) => j.id));
  }
}

const textOf = (chunk: unknown): string =>
  typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString('utf8');

/** The message inside a JSON error body, as any of the three protocols write it. */
export function errorMessageOf(text: string): string | null {
  try {
    const body: unknown = JSON.parse(text);
    const error = isRecord(body) ? body.error : null;
    if (isRecord(error) && typeof error.message === 'string') return error.message;
  } catch {
    // Not JSON.
  }
  return text.trim().slice(0, 500) || null;
}

function relayHeaders(res: ExpressResponse, answer: WholeAnswer): void {
  for (const [name, value] of Object.entries(answer.headers)) {
    if (name.startsWith('x-thinker-')) res.setHeader(name, value);
  }
}

/**
 * Runs a request to the end and hands back its answer instead of writing it.
 * Null when the client left meanwhile.
 */
export async function runWhole(
  req: ProxyRequest,
  res: ExpressResponse,
  body: Json,
  run: ProxyRunner,
): Promise<WholeAnswer | null> {
  const view = detachedRequest(req, body);
  const chunks: Buffer[] = [];
  const answer: WholeAnswer = { status: 200, headers: {}, body: null };
  const detached = new DetachedResponse(view, {
    onHead: (status, headers) => Object.assign(answer, { status, headers }),
    onBytes: (bytes) => chunks.push(bytes),
  });
  const onClose = () => {
    if (!res.writableEnded) detached.cancel();
  };
  res.once('close', onClose);
  try {
    await run(view, detached.asExpress());
  } finally {
    res.off('close', onClose);
  }
  if (res.destroyed && !res.writableEnded) return null;
  const text = Buffer.concat(chunks).toString('utf8');
  try {
    answer.body = JSON.parse(text) as unknown;
  } catch {
    answer.body = { error: { message: text.slice(0, 500), type: 'server_error' } };
  }
  return answer;
}
