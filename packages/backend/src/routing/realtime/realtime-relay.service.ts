import { randomUUID } from 'node:crypto';
import type { ClientRequestArgs, IncomingMessage } from 'node:http';
import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { CANCELLED_STATUS, FAILED_STATUS, SUCCESS_STATUS } from 'thinker-shared';
import type { Repository } from 'typeorm';
import type { Request } from 'express';
import { type ClientOptions, type RawData, WebSocket } from 'ws';
import { formatThinkerError } from '../../common/errors/error-codes';
import { ThinkerError } from '../../common/errors/thinker-error';
import { getGlobalProxyConfig } from '../../common/outbound/outbound-proxy';
import { toSqlTimestamp } from '../../common/utils/postgres-sql';
import { allowsPrivateDestination } from '../../common/utils/private-url-policy';
import {
  assertConnectableHost,
  publicOnlyLookup,
  ssrfSafeLookup,
} from '../../common/utils/ssrf-safe-fetch';
import { validatePublicUrl } from '../../common/utils/url-validation';
import { AgentMessage } from '../../entities/agent-message.entity';
import { ThinkerRequest } from '../../entities/request.entity';
import { LimitCheckService } from '../../notifications/services/limit-check.service';
import { AgentKeyAuthGuard } from '../../otlp/guards/agent-key-auth.guard';
import { isRateLimitChecked, ProxyRateLimiter } from '../proxy/proxy-rate-limiter';
import { ResponsesSocketService } from '../responses-state/responses-socket.service';
import { isRecord, type Json } from '../responses-state/responses-items';
import type { ProxyRequest } from '../responses-state/responses-state.service';
import { type ServiceHop, ServiceProxyService } from '../services/service-proxy.service';
import {
  geminiLive,
  openAiRealtime,
  realtimeCost,
  type RealtimeDialect,
  type RealtimeTurn,
} from './realtime-dialects';

const OPEN_TIMEOUT_MS = 15_000;
/** Timeout waiting for Gemini Live's initial setup message before closing an idle socket. */
export const GEMINI_SETUP_TIMEOUT_MS = 15_000;
/** Interval between background credential/org revalidations on open realtime sessions. */
const REVALIDATE_INTERVAL_MS = 30_000;
/** What a client may send before the provider accepted the session. */
const MAX_HELD_BYTES = 4 * 1024 * 1024;
const TRANSCRIPTION_MODEL = 'gpt-realtime-whisper';

interface Held {
  data: Buffer;
  binary: boolean;
}

interface Upstream {
  socket: WebSocket;
  /** Messages that came until the session was accepted, in order. */
  first: Held[];
}

interface Session {
  req: ProxyRequest;
  client: WebSocket;
  dialect: RealtimeDialect;
  /** The model the client named. */
  model: string;
  virtualModel: { id: string; name: string } | null;
  startedAt: number;
  /** Model of the input transcription, billed apart from the conversation. */
  transcriptionModel: string | null;
}

const toBuffer = (data: RawData): Buffer =>
  Buffer.isBuffer(data) ? data : Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data);

function parse(data: Buffer): Json | null {
  try {
    const value: unknown = JSON.parse(data.toString('utf8'));
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

/** Messages worth parsing: the rest (audio, mostly) is relayed untouched. */
const FROM_CLIENT = /"session\.update"|"setup"/;
const FROM_PROVIDER =
  /"response\.(?:created|done)"|transcription\.completed"|"usageMetadata"|"serverContent"/;

/**
 * Realtime voice (`WS /v1/realtime` in the OpenAI protocol, and Gemini Live on
 * its own path): a relay to the connection that serves the model, with the key
 * swapped. Each finished turn becomes a request with its tokens and cost. When
 * a route refuses the session, the next one of the chain is tried.
 */
@Injectable()
export class RealtimeRelayService implements OnModuleInit {
  private readonly logger = new Logger(RealtimeRelayService.name);

  constructor(
    private readonly sockets: ResponsesSocketService,
    private readonly services: ServiceProxyService,
    @InjectRepository(ThinkerRequest) private readonly requests: Repository<ThinkerRequest>,
    @InjectRepository(AgentMessage) private readonly messages: Repository<AgentMessage>,
    @Optional() private readonly limits?: LimitCheckService,
    @Optional() private readonly rateLimiter?: ProxyRateLimiter,
    @Optional() private readonly agentKeyGuard?: AgentKeyAuthGuard,
  ) {}

  onModuleInit(): void {
    this.sockets.register('/v1/realtime', (client, req) => void this.openAi(client, req));
    for (const version of ['v1alpha', 'v1beta']) {
      this.sockets.register(
        `/ws/google.ai.generativelanguage.${version}.GenerativeService.BidiGenerateContent`,
        (client, req) => void this.gemini(client, req),
      );
    }
  }

  private openAi(client: WebSocket, req: ProxyRequest): Promise<void> {
    const query = queryOf(req);
    const transcription = query.get('intent') === 'transcription';
    const model = query.get('model') ?? (transcription ? TRANSCRIPTION_MODEL : '');
    return this.serve(client, req, openAiRealtime, model, query, hold(client));
  }

  /** Gemini names the model in its first message. */
  private async gemini(
    client: WebSocket,
    req: ProxyRequest,
    setupTimeoutMs = GEMINI_SETUP_TIMEOUT_MS,
  ): Promise<void> {
    const held = hold(client);
    const first = await held.next(setupTimeoutMs);
    if (!first) {
      if (client.readyState === WebSocket.OPEN) {
        client.close(1008, 'Timed out waiting for setup message.');
      }
      return;
    }
    const setup = parse(first.data)?.setup;
    const named = isRecord(setup) && typeof setup.model === 'string' ? setup.model : '';
    const model = named.replace(/^.*models\//, '');
    await this.serve(client, req, geminiLive, model, new URLSearchParams(), held);
  }

  private async serve(
    client: WebSocket,
    req: ProxyRequest,
    dialect: RealtimeDialect,
    model: string,
    query: URLSearchParams,
    held: ClientQueue,
  ): Promise<void> {
    const session: Session = {
      req,
      client,
      dialect,
      model,
      virtualModel: null,
      startedAt: Date.now(),
      transcriptionModel: null,
    };
    const tenantId = req.ingestionContext.tenantId;
    let slotAcquired = false;
    const releaseSlot = () => {
      if (!slotAcquired) return;
      slotAcquired = false;
      this.rateLimiter?.releaseSlot(tenantId);
    };
    try {
      if (client.readyState !== WebSocket.OPEN) return;
      if (this.rateLimiter) {
        if (!isRateLimitChecked(req)) {
          this.rateLimiter.checkLimit(tenantId);
          this.rateLimiter.checkIpLimit(req.ip ?? '');
        }
        this.rateLimiter.acquireSlot(tenantId);
        slotAcquired = true;
        client.once('close', releaseSlot);
        if (client.readyState !== WebSocket.OPEN) {
          releaseSlot();
          return;
        }
      }
      if (!model) {
        releaseSlot();
        return this.refuse(session, 'Name a model.', 'missing_model');
      }
      const limit = await this.exceeded(session);
      if (limit) {
        releaseSlot();
        return this.refuse(session, limit, 'M200');
      }
      const { hops, virtualModel } = await this.services.hops(req.ingestionContext, model);
      session.virtualModel = virtualModel;
      let failure = formatThinkerError('M302', { model, dashboardUrl: '/providers' });
      let code = 'M302';
      let failed: ServiceHop | null = null;
      for (const hop of hops) {
        const problem = this.unusable(hop, dialect);
        const result = problem ?? (await this.connect(session, hop, query, held));
        if (typeof result !== 'string') {
          if (client.readyState !== WebSocket.OPEN) {
            result.socket.close();
            releaseSlot();
            return;
          }
          return this.relay(session, hop, result, held);
        }
        failure = result;
        code = 'provider_error';
        failed = hop;
        if (client.readyState !== WebSocket.OPEN) {
          releaseSlot();
          return;
        }
      }
      releaseSlot();
      this.refuse(session, failure, code, failed);
    } catch (err) {
      releaseSlot();
      if (err instanceof ThinkerError) {
        this.refuse(session, err.message, err.code);
        return;
      }
      this.logger.error(`Realtime session failed: ${String(err)}`);
      this.refuse(session, 'Thinker encountered an internal error.', 'server_error');
    }
  }

  private unusable(hop: ServiceHop, dialect: RealtimeDialect): string | null {
    if (!dialect.serves(hop.target)) {
      return `Provider ${hop.route.provider} has no realtime route in Thinker.`;
    }
    // The relay dials the provider itself: never around an outbound profile.
    if (hop.egress?.some((item) => item.kind !== 'direct') || getGlobalProxyConfig()) {
      return `The ${hop.route.provider} connection leaves through an outbound proxy, which realtime sessions do not support.`;
    }
    return null;
  }

  /** The provider's socket once it accepted the session, or why it did not. */
  private async connect(
    session: Session,
    hop: ServiceHop,
    query: URLSearchParams,
    held: ClientQueue,
  ): Promise<Upstream | string> {
    const { dialect, req } = session;
    const headers = { ...hop.authHeaders };
    for (const name of Object.keys(headers)) {
      if (name.toLowerCase() === 'content-type') delete headers[name];
    }
    const beta = req.headers['openai-beta'];
    if (typeof beta === 'string') headers['OpenAI-Beta'] = beta;
    const upstreamUrl = dialect.url(hop.target, query);
    const wsOptions: ClientOptions & ClientRequestArgs = {
      headers,
      handshakeTimeout: OPEN_TIMEOUT_MS,
      followRedirects: false,
    };
    if (hop.urlSecurity?.overridden) {
      const allowPrivate = allowsPrivateDestination(hop.urlSecurity.allowPrivate);
      try {
        const parsed = new URL(upstreamUrl);
        if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
          throw new Error(`Unsupported WebSocket protocol: ${parsed.protocol}`);
        }
        assertConnectableHost(parsed.hostname, { allowPrivate });
        const httpEquivalent = `${parsed.protocol === 'wss:' ? 'https:' : 'http:'}//${parsed.host}${parsed.pathname}${parsed.search}`;
        await validatePublicUrl(httpEquivalent, { allowPrivate });
      } catch (err) {
        this.logger.warn(
          `Blocked realtime upstream URL for ${hop.route.provider}: ${err instanceof Error ? err.message : String(err)}`,
        );
        return `Provider ${hop.route.provider} URL is not allowed.`;
      }
      wsOptions.lookup = allowPrivate ? ssrfSafeLookup : publicOnlyLookup;
    }
    const socket = new WebSocket(upstreamUrl, wsOptions);
    const first: Held[] = [];
    return new Promise((resolve) => {
      let reason = `Provider ${hop.route.provider} did not accept the session.`;
      const settle = (result: Upstream | string) => {
        clearTimeout(timer);
        socket.off('message', onMessage);
        socket.off('close', onClose);
        session.client.off('close', onGone);
        if (typeof result === 'string') socket.terminate();
        resolve(result);
      };
      const timer = setTimeout(() => settle(reason), OPEN_TIMEOUT_MS * 2);
      const onGone = () => settle('Client disconnected.');
      const onClose = (_code: number, text: Buffer) => settle(text.toString('utf8') || reason);
      const onMessage = (data: RawData, binary: boolean) => {
        const message = { data: toBuffer(data), binary };
        const event = parse(message.data);
        const refusal = event && dialect.refused?.(event);
        if (refusal) return settle(refusal);
        first.push(message);
        if (event && dialect.opened(event)) settle({ socket, first });
      };
      socket.on('message', onMessage);
      socket.on('close', onClose);
      session.client.once('close', onGone);
      socket.on('error', (err) => {
        this.logger.warn(`Realtime upstream error for ${hop.route.provider}: ${err.message}`);
        reason = `Provider ${hop.route.provider} did not answer.`;
      });
      socket.once('unexpected-response', (_req: unknown, res: IncomingMessage) => {
        let text = '';
        res.on('data', (chunk: Buffer) => (text += chunk.toString('utf8').slice(0, 2000)));
        res.on('end', () => settle(refusalText(text) ?? `${reason} (HTTP ${res.statusCode})`));
      });
      socket.once('open', () => {
        // Gemini waits for the setup; the OpenAI protocol speaks first.
        const setup = dialect === geminiLive ? held.peek() : null;
        if (setup) this.toProvider(session, hop, socket, setup);
      });
    });
  }

  private relay(session: Session, hop: ServiceHop, upstream: Upstream, held: ClientQueue): void {
    const { client, dialect } = session;
    const { socket } = upstream;
    if (client.readyState !== WebSocket.OPEN) {
      socket.close();
      return;
    }
    if (dialect === geminiLive) held.shift();
    held.drain((message) => this.toProvider(session, hop, socket, message));

    // Re-validate credential/org periodically while the realtime socket stays open.
    const revalidate = async () => {
      if (!this.agentKeyGuard || client.readyState !== WebSocket.OPEN) return;
      try {
        await this.agentKeyGuard.authenticate(session.req as Request);
      } catch {
        socket.close();
        if (client.readyState === WebSocket.OPEN) {
          client.close(1008, 'Credential no longer valid');
        }
      }
    };
    const revalidateTimer = this.agentKeyGuard
      ? setInterval(() => void revalidate(), REVALIDATE_INTERVAL_MS)
      : null;
    revalidateTimer?.unref?.();

    client.on('close', () => {
      if (revalidateTimer) clearInterval(revalidateTimer);
      socket.close();
    });
    const fromProvider = (message: Held) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(message.data, { binary: message.binary });
      }
      const text = message.data.toString('latin1');
      if (FROM_PROVIDER.test(text)) {
        void this.follow(session, hop, message.data, socket).catch((err) => {
          this.logger.warn(`Realtime turn follow failed: ${String(err)}`);
        });
      }
    };
    upstream.first.forEach(fromProvider);
    socket.on('message', (data, binary) => fromProvider({ data: toBuffer(data), binary }));
    socket.on('close', (code, reason) => {
      if (revalidateTimer) clearInterval(revalidateTimer);
      client.close(closeCode(code), reason);
    });
    if (socket.readyState !== WebSocket.OPEN) {
      if (revalidateTimer) clearInterval(revalidateTimer);
      client.close(1011);
    }
  }

  private toProvider(session: Session, hop: ServiceHop, socket: WebSocket, message: Held): void {
    if (socket.readyState !== WebSocket.OPEN) return;
    let data: Buffer | string = message.data;
    if (FROM_CLIENT.test(message.data.toString('latin1'))) {
      const event = parse(message.data);
      if (event) {
        session.transcriptionModel = transcriptionModelOf(event) ?? session.transcriptionModel;
        data = JSON.stringify(session.dialect.fromClient?.(event, hop.target) ?? event);
      }
    }
    socket.send(data, { binary: message.binary });
  }

  private async follow(
    session: Session,
    hop: ServiceHop,
    data: Buffer,
    upstreamSocket?: WebSocket,
  ): Promise<void> {
    const event = parse(data);
    if (!event) return;
    if (event.type === 'response.created') session.startedAt = Date.now();
    const turn = session.dialect.turn(event);
    if (!turn) return;
    const startedAt = session.startedAt;
    session.startedAt = Date.now();
    await this.record(session, hop, turn, startedAt);
    if (this.agentKeyGuard && session.client.readyState === WebSocket.OPEN) {
      try {
        await this.agentKeyGuard.authenticate(session.req as Request);
      } catch {
        upstreamSocket?.close();
        session.client.close(1008, 'Credential no longer valid');
        return;
      }
    }
    if (this.rateLimiter && session.client.readyState === WebSocket.OPEN) {
      try {
        this.rateLimiter.checkLimit(session.req.ingestionContext.tenantId);
        this.rateLimiter.checkIpLimit(session.req.ip ?? '');
      } catch (err) {
        if (err instanceof ThinkerError) {
          upstreamSocket?.close();
          session.client.send(JSON.stringify(session.dialect.error(err.message, err.code)));
          session.client.close(1008);
          return;
        }
        throw err;
      }
    }
    const limit = await this.exceeded(session);
    if (!limit || session.client.readyState !== WebSocket.OPEN) return;
    upstreamSocket?.close();
    session.client.send(JSON.stringify(session.dialect.error(limit, 'M200')));
    session.client.close(1008);
  }

  private async exceeded(session: Session): Promise<string | null> {
    const { tenantId, agentName } = session.req.ingestionContext;
    const limit = await this.limits?.checkLimits(tenantId, agentName);
    return limit
      ? formatThinkerError('M200', {
          metric: limit.metricType,
          used: limit.actual,
          threshold: limit.threshold,
          period: limit.period,
          dashboardUrl: '/limits',
        })
      : null;
  }

  private refuse(
    session: Session,
    message: string,
    code: string,
    hop: ServiceHop | null = null,
  ): void {
    const { client, dialect, startedAt } = session;
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify(dialect.error(message, code)));
      client.close(code === 'server_error' ? 1011 : 1008);
    }
    const turn: RealtimeTurn = { status: 'failed', error: message, usage: null };
    void this.record(session, hop, turn, startedAt, /^M\d{3}$/.test(code) ? code : null);
  }

  /** One request with one attempt per turn. Never rejects. */
  private async record(
    session: Session,
    hop: ServiceHop | null,
    turn: RealtimeTurn,
    startedAt: number,
    errorCode: string | null = null,
  ): Promise<void> {
    const { req, virtualModel } = session;
    const ctx = req.ingestionContext;
    const requestId = randomUUID();
    const failed = turn.status === 'failed';
    const isRateLimit =
      errorCode === 'M200' || errorCode === 'M201' || errorCode === 'M202' || errorCode === 'M203';
    const common = {
      tenant_id: ctx.tenantId,
      agent_id: ctx.agentId,
      agent_name: ctx.agentName,
      user_id: ctx.userId ?? null,
      timestamp: toSqlTimestamp(new Date(startedAt)),
      duration_ms: Math.max(0, Date.now() - startedAt),
      status: { success: SUCCESS_STATUS, failed: FAILED_STATUS, cancelled: CANCELLED_STATUS }[
        turn.status
      ],
      ...(failed
        ? {
            error_message: (turn.error ?? 'The turn failed.').slice(0, 500),
            error_code: errorCode,
            error_origin: hop ? ('provider' as const) : ('request' as const),
            error_http_status: isRateLimit ? 429 : hop ? 502 : 400,
          }
        : {}),
    };
    try {
      await this.requests.save(
        this.requests.create({
          ...common,
          id: requestId,
          requested_model: session.model || null,
          api_mode: 'realtime',
        }),
      );
      if (!hop) return;
      const { usage } = turn;
      const transcription = turn.kind === 'transcription';
      const model = transcription
        ? (session.transcriptionModel ?? hop.route.model)
        : hop.route.model;
      await this.messages.save(
        this.messages.create({
          ...common,
          id: randomUUID(),
          request_id: requestId,
          attempt_number: 1,
          model,
          provider: hop.route.provider,
          auth_type: hop.route.authType,
          tenant_provider_id: hop.credentials.tenantProviderId,
          provider_key_label: hop.credentials.keyLabel,
          virtual_model_id: virtualModel?.id ?? null,
          virtual_model_name: virtualModel?.name ?? null,
          service_type: transcription ? 'realtime_transcription' : 'realtime',
          input_tokens: usage
            ? usage.textIn +
              usage.audioIn +
              usage.imageIn +
              usage.cachedTextIn +
              usage.cachedAudioIn
            : 0,
          output_tokens: usage ? usage.textOut + usage.audioOut : 0,
          cache_read_tokens: usage ? usage.cachedTextIn + usage.cachedAudioIn : 0,
          cache_creation_tokens: 0,
          cost_usd: realtimeCost(hop.target.endpointKey, model, usage),
          upstream_generation_id: turn.id?.slice(0, 128) ?? null,
        }),
      );
    } catch (err) {
      this.logger.warn(`Failed to record a realtime turn: ${String(err)}`);
    }
  }
}

/** What the client sends while its provider is being chosen. */
class ClientQueue {
  private readonly items: Held[] = [];
  private bytes = 0;
  private sink: ((message: Held) => void) | null = null;
  private waiting: ((message: Held | null) => void) | null = null;

  constructor(private readonly client: WebSocket) {
    client.on('message', (data, binary) => {
      const message = { data: toBuffer(data), binary };
      if (this.sink) return this.sink(message);
      this.bytes += message.data.length;
      if (this.bytes > MAX_HELD_BYTES) return client.close(1009);
      this.items.push(message);
      this.waiting?.(message);
      this.waiting = null;
    });
    client.once('close', () => this.waiting?.(null));
  }

  /** The first message, without taking it; null when the client left or timed out. */
  next(timeoutMs?: number): Promise<Held | null> {
    if (this.items[0]) return Promise.resolve(this.items[0]);
    if (this.client.readyState !== WebSocket.OPEN) return Promise.resolve(null);
    return new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const done = (msg: Held | null) => {
        if (timer) clearTimeout(timer);
        if (this.waiting === done) this.waiting = null;
        resolve(msg);
      };
      this.waiting = done;
      if (timeoutMs && timeoutMs > 0) {
        timer = setTimeout(() => done(null), timeoutMs);
        timer.unref?.();
      }
    });
  }

  peek(): Held | null {
    return this.items[0] ?? null;
  }

  shift(): void {
    this.items.shift();
  }

  drain(sink: (message: Held) => void): void {
    this.items.splice(0).forEach(sink);
    this.sink = sink;
  }
}

const hold = (client: WebSocket): ClientQueue => new ClientQueue(client);

const queryOf = (req: ProxyRequest): URLSearchParams =>
  new URLSearchParams((req.url ?? '').split('?')[1] ?? '');

/** The transcription model a `session.update` sets, in the GA or the beta shape. */
function transcriptionModelOf(event: Json): string | null {
  const session = isRecord(event.session) ? event.session : {};
  const audio = isRecord(session.audio) && isRecord(session.audio.input) ? session.audio.input : {};
  for (const value of [audio.transcription, session.input_audio_transcription]) {
    if (isRecord(value) && typeof value.model === 'string') return value.model;
  }
  return null;
}

function refusalText(text: string): string | null {
  try {
    const body: unknown = JSON.parse(text);
    const error = isRecord(body) ? body.error : null;
    if (typeof error === 'string') return error;
    return isRecord(error) && typeof error.message === 'string' ? error.message : null;
  } catch {
    return null;
  }
}

/** Codes a server may send; the rest describe a connection that broke. */
const closeCode = (code: number): number =>
  code === 1000 || (code >= 1007 && code <= 1014) || (code >= 3000 && code <= 4999) ? code : 1011;
