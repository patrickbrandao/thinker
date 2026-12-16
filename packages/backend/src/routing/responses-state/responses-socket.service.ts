import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import {
  HttpException,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { HttpAdapterHost, ModuleRef } from '@nestjs/core';
import type { Request } from 'express';
import { type RawData, WebSocket, WebSocketServer } from 'ws';
import { clientIpMiddleware } from '../../common/middleware/client-ip.middleware';
import { AgentKeyAuthGuard } from '../../otlp/guards/agent-key-auth.guard';
import { runWithEgressAffinity } from '../../common/outbound/egress-balance';
import { detectHarnessSession } from '../proxy/harness-session';
import { ProxyController } from '../proxy/proxy.controller';
import { markRateLimitChecked, ProxyRateLimiter } from '../proxy/proxy-rate-limiter';
import { DetachedResponse, detachedRequest } from './detached-response';
import {
  inputItems,
  isRecord,
  type Json,
  newId,
  pendingResponse,
  SseEventReader,
} from './responses-items';
import {
  type ConnectionMemory,
  errorMessageOf,
  type ProxyRequest,
} from './responses-state.service';
import { UpstreamSocket } from './upstream-socket';

/** OpenAI closes a Responses socket after an hour; clients reconnect. */
const MAX_CONNECTION_MS = 60 * 60_000;
const PING_INTERVAL_MS = 30_000;
const KEY_SUBPROTOCOL = 'openai-insecure-api-key.';
export const MAX_WS_PAYLOAD_BYTES = 16 * 1024 * 1024;
export const MAX_WS_REMEMBERED_ENTRIES = 4;
export const MAX_WS_CONNECTION_MEMORY_BYTES = 8 * 1024 * 1024;
export const MAX_WS_PENDING_TURNS = 1;
export const MAX_WS_CONNECTIONS_GLOBAL = 200;
export const MAX_WS_CONNECTIONS_PER_TENANT = 20;
export const MAX_WS_CONNECTIONS_PER_IP = 30;

/**
 * Bounded per-connection response history map: enforces both entry count and
 * total serialized byte budget so `warmUp` (`generate: false`) and stored turns
 * can never exhaust heap.
 */
export class BoundedConnectionMemory extends Map<string, Json[]> {
  private readonly sizes = new Map<string, number>();
  private totalBytes = 0;

  constructor(
    private readonly maxEntries = MAX_WS_REMEMBERED_ENTRIES,
    private readonly maxBytes = MAX_WS_CONNECTION_MEMORY_BYTES,
  ) {
    super();
  }

  get bytes(): number {
    return this.totalBytes;
  }

  override set(key: string, value: Json[]): this {
    const size = Buffer.byteLength(JSON.stringify(value), 'utf8');
    if (size > this.maxBytes) {
      throw new RangeError('Connection memory limit exceeded.');
    }
    if (this.has(key)) this.delete(key);
    while (this.size >= this.maxEntries || this.totalBytes + size > this.maxBytes) {
      const oldest = this.keys().next().value;
      if (oldest === undefined) break;
      this.delete(oldest);
    }
    super.set(key, value);
    this.sizes.set(key, size);
    this.totalBytes += size;
    return this;
  }

  override delete(key: string): boolean {
    const size = this.sizes.get(key);
    if (size !== undefined) {
      this.sizes.delete(key);
      this.totalBytes = Math.max(0, this.totalBytes - size);
    }
    return super.delete(key);
  }

  override clear(): void {
    this.sizes.clear();
    this.totalBytes = 0;
    super.clear();
  }
}

/** Handles the upgrade of one path; the request is already authenticated. */
export type SocketRoute = (socket: WebSocket, req: ProxyRequest) => void;

/**
 * WebSocket routes of the gateway. `/v1/responses` speaks the Responses
 * WebSocket mode: each `response.create` message runs like a streamed
 * `POST /v1/responses`, its events going out as messages. The connection
 * remembers its last answers, so `store: false` clients can continue from one
 * with `previous_response_id`.
 */
@Injectable()
export class ResponsesSocketService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(ResponsesSocketService.name);
  private readonly server = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_WS_PAYLOAD_BYTES,
  });
  private readonly routes = new Map<string, SocketRoute>([
    ['/v1/responses', (socket, req) => this.serve(socket, req)],
  ]);
  private http: Server | null = null;
  private activeConnections = 0;
  private readonly connectionsByTenant = new Map<string, number>();
  private readonly connectionsByIp = new Map<string, number>();

  constructor(
    private readonly adapter: HttpAdapterHost,
    private readonly modules: ModuleRef,
  ) {}

  /** Adds a WebSocket route, authenticated like every other. */
  register(path: string, route: SocketRoute): void {
    this.routes.set(path, route);
  }

  onApplicationBootstrap(): void {
    const http = this.adapter.httpAdapter?.getHttpServer() as Server | undefined;
    if (!http?.on) return;
    this.http = http;
    http.on('upgrade', this.onUpgrade);
  }

  onApplicationShutdown(): void {
    this.http?.off('upgrade', this.onUpgrade);
    for (const client of this.server.clients) client.close(1012, 'Gateway restarting');
  }

  private tryAcquireConnectionSlot(tenantId: string, ip: string): (() => void) | null {
    const tenantCount = this.connectionsByTenant.get(tenantId) ?? 0;
    const ipCount = ip ? (this.connectionsByIp.get(ip) ?? 0) : 0;
    if (
      this.activeConnections >= MAX_WS_CONNECTIONS_GLOBAL ||
      tenantCount >= MAX_WS_CONNECTIONS_PER_TENANT ||
      (ip && ipCount >= MAX_WS_CONNECTIONS_PER_IP)
    ) {
      return null;
    }
    this.activeConnections += 1;
    this.connectionsByTenant.set(tenantId, tenantCount + 1);
    if (ip) this.connectionsByIp.set(ip, ipCount + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.activeConnections = Math.max(0, this.activeConnections - 1);
      const nextTenant = (this.connectionsByTenant.get(tenantId) ?? 1) - 1;
      if (nextTenant > 0) this.connectionsByTenant.set(tenantId, nextTenant);
      else this.connectionsByTenant.delete(tenantId);
      if (ip) {
        const nextIp = (this.connectionsByIp.get(ip) ?? 1) - 1;
        if (nextIp > 0) this.connectionsByIp.set(ip, nextIp);
        else this.connectionsByIp.delete(ip);
      }
    };
  }

  private getRateLimiter(): ProxyRateLimiter | null {
    try {
      return this.modules.get(ProxyRateLimiter, { strict: false }) ?? null;
    } catch {
      return null;
    }
  }

  private readonly onUpgrade = (raw: IncomingMessage, socket: Duplex, head: Buffer): void => {
    socket.on('error', () => socket.destroy());
    const pathname = (raw.url ?? '').split('?', 1)[0] ?? '';
    const route = this.routes.get(pathname);
    if (!route) return refuse(socket, 404, 'Not Found', 'No WebSocket route here.');
    const req = raw as unknown as ProxyRequest;
    takeSocketKey(raw);
    clientIpMiddleware(req as Request, undefined as never, () => undefined);
    const guard = this.modules.get(AgentKeyAuthGuard, { strict: false });
    guard
      .authenticate(req as Request)
      .then(() => {
        if (socket.destroyed || !socket.readable || !socket.writable) {
          socket.destroy();
          return;
        }
        const rateLimiter = this.getRateLimiter();
        if (rateLimiter) {
          rateLimiter.checkLimit(req.ingestionContext.tenantId);
          rateLimiter.checkIpLimit(req.ip ?? '');
          markRateLimitChecked(req);
        }
        const releaseSlot = this.tryAcquireConnectionSlot(
          req.ingestionContext.tenantId,
          req.ip ?? '',
        );
        if (!releaseSlot) {
          refuse(socket, 429, 'Too Many Requests', 'Too many open WebSocket connections.');
          return;
        }
        // Guarantee slot release even if handleUpgrade aborts the handshake
        // (e.g. missing/invalid Sec-WebSocket-Key) without calling its callback.
        socket.once('close', releaseSlot);
        socket.once('error', releaseSlot);
        let upgraded = false;
        try {
          this.server.handleUpgrade(raw, socket, head, (ws) => {
            upgraded = true;
            ws.once('close', releaseSlot);
            ws.once('error', releaseSlot);
            keepAlive(ws);
            // Cap non-/v1/responses WebSocket routes (Realtime / Gemini Live) at MAX_CONNECTION_MS;
            // /v1/responses schedules its own expiry timer in serve() so it can emit the structured
            // websocket_connection_limit_reached error frame before closing.
            if (pathname !== '/v1/responses') {
              const maxLife = setTimeout(() => {
                if (ws.readyState === WebSocket.OPEN) {
                  ws.close(1000, 'WebSocket connection duration limit reached.');
                }
              }, MAX_CONNECTION_MS);
              maxLife.unref?.();
              ws.once('close', () => clearTimeout(maxLife));
            }
            route(ws, req);
          });
        } catch (err) {
          releaseSlot();
          throw err;
        }
        if (!upgraded && (socket.destroyed || !socket.writable)) {
          releaseSlot();
        }
      })
      .catch((err: unknown) => {
        const status = err instanceof HttpException ? err.getStatus() : 500;
        if (status === 500) this.logger.error(`WebSocket upgrade failed: ${String(err)}`);
        const reason =
          status === 401 ? 'Unauthorized' : status === 429 ? 'Too Many Requests' : 'Refused';
        refuse(
          socket,
          status,
          reason,
          err instanceof HttpException ? err.message : 'Thinker encountered an internal error.',
        );
      });
  };

  private serve(socket: WebSocket, req: ProxyRequest): void {
    const memory: ConnectionMemory = new BoundedConnectionMemory();
    const controller = this.modules.get(ProxyController, { strict: false });
    const guard = this.modules.get(AgentKeyAuthGuard, { strict: false });
    const rateLimiter = this.getRateLimiter();
    const session = detectHarnessSession(req.headers);
    const affinity = {
      sessionKey: session ? (session.parentId ?? session.id) : null,
      agentKey: req.ingestionContext.agentId,
    };
    const upstream = new UpstreamSocket();
    let running: DetachedResponse | null = null;
    // Responses on one connection run one at a time, with bounded queue depth.
    let turn = Promise.resolve();
    let pendingTurns = 0;
    const send = (event: Json) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(event));
    };

    const create = async (body: Json): Promise<void> => {
      if (socket.readyState !== WebSocket.OPEN) return;
      // Re-validate the agent key and organization status on every turn so
      // key revocation, expiration, IP ACL, or org deactivation takes effect
      // immediately on already-open WebSocket connections.
      try {
        await guard.authenticate(req as Request);
      } catch (err) {
        const code = err instanceof HttpException ? err.getStatus() : 401;
        send({
          type: 'error',
          status: code,
          error: {
            type: 'authentication_error',
            message: err instanceof Error ? err.message : 'Credential is no longer valid.',
          },
        });
        socket.close(1008, 'Credential no longer valid');
        return;
      }
      if (socket.readyState !== WebSocket.OPEN) return;
      if (body.generate === false) {
        try {
          rateLimiter?.checkLimit(req.ingestionContext.tenantId);
          rateLimiter?.checkIpLimit(req.ip ?? '');
          warmUp(body, memory, send);
        } catch (err) {
          const isRange = err instanceof RangeError;
          const code = isRange ? 413 : err instanceof HttpException ? err.getStatus() : 500;
          send({
            type: 'error',
            status: code,
            error: {
              type: code === 429 ? 'rate_limit_error' : 'invalid_request_error',
              message:
                code >= 500
                  ? 'Thinker encountered an internal error.'
                  : err instanceof Error
                    ? err.message
                    : String(err),
            },
          });
        }
        return;
      }
      delete body.generate;
      const view = detachedRequest(req, { ...body, stream: true });
      let status = 200;
      let errorText = '';
      const reader = new SseEventReader(send);
      const response = new DetachedResponse(view, {
        onHead: (code) => {
          status = code;
        },
        onChunk: (text) => {
          if (status >= 400) errorText += text;
          else reader.feed(text);
        },
        onEnd: () => {
          if (status < 400) return;
          send({ type: 'error', status, error: errorOf(errorText) });
        },
      });
      running = response;
      try {
        await runWithEgressAffinity(affinity, () =>
          upstream.run(() => controller.runResponses(view, response.asExpress(), memory)),
        );
      } catch (err) {
        const code = err instanceof HttpException ? err.getStatus() : 500;
        if (code >= 500) this.logger.error(`WebSocket response failed: ${String(err)}`);
        send({
          type: 'error',
          status: code,
          error: {
            type: code >= 500 ? 'server_error' : 'invalid_request_error',
            message: code >= 500 ? 'Thinker encountered an internal error.' : String(err),
          },
        });
      } finally {
        running = null;
      }
    };

    socket.on('message', (data: RawData) => {
      if (pendingTurns >= 1 + MAX_WS_PENDING_TURNS) {
        send({
          type: 'error',
          status: 429,
          error: {
            type: 'rate_limit_error',
            code: 'too_many_pending_messages',
            message: 'Too many concurrent messages on this WebSocket connection.',
          },
        });
        return;
      }
      const message = parseMessage(data);
      if (message?.type !== 'response.create') {
        send({
          type: 'error',
          status: 400,
          error: {
            type: 'invalid_request_error',
            code: 'invalid_message',
            message: 'Send a JSON message with type "response.create".',
          },
        });
        return;
      }
      const { type, response, ...body } = message;
      void type;
      pendingTurns += 1;
      turn = turn.then(async () => {
        try {
          await create(isRecord(response) ? { ...body, ...response } : body);
        } finally {
          pendingTurns = Math.max(0, pendingTurns - 1);
        }
      });
    });
    socket.on('close', () => {
      running?.cancel();
      upstream.close();
    });
    const expiry = setTimeout(() => {
      send({
        type: 'error',
        status: 400,
        error: {
          type: 'invalid_request_error',
          code: 'websocket_connection_limit_reached',
          message: 'WebSocket connections last 60 minutes. Open a new one to continue.',
        },
      });
      socket.close(1000);
    }, MAX_CONNECTION_MS);
    expiry.unref?.();
    socket.once('close', () => clearTimeout(expiry));
  }
}

/** `generate: false` prepares the history of the next turn without calling a model. */
function warmUp(body: Json, memory: ConnectionMemory, send: (event: Json) => void): void {
  const id = newId('resp');
  const previous =
    typeof body.previous_response_id === 'string' ? memory.get(body.previous_response_id) : null;
  memory.set(id, [...(previous ?? []), ...inputItems(body.input)]);
  const response = { ...pendingResponse(id, body, 'in_progress'), store: false };
  send({ type: 'response.created', sequence_number: 0, response });
  send({
    type: 'response.completed',
    sequence_number: 1,
    response: { ...response, status: 'completed' },
  });
}

/**
 * Browsers cannot set headers on a WebSocket, so the OpenAI SDK sends the key
 * as a subprotocol and Google's as `?key=`. Either moves to a header here, out
 * of everything logged or recorded.
 */
function takeSocketKey(raw: IncomingMessage): void {
  const offered = String(raw.headers['sec-websocket-protocol'] ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  const key = offered.find((name) => name.startsWith(KEY_SUBPROTOCOL));
  if (key) {
    const others = offered.filter((name) => name !== key);
    if (others.length) raw.headers['sec-websocket-protocol'] = others.join(', ');
    else delete raw.headers['sec-websocket-protocol'];
    raw.headers.authorization ??= `Bearer ${key.slice(KEY_SUBPROTOCOL.length)}`;
  }
  const [path, search] = (raw.url ?? '').split('?', 2);
  const query = new URLSearchParams(search ?? '');
  const inUrl = query.get('key') ?? query.get('access_token');
  if (!inUrl) return;
  query.delete('key');
  query.delete('access_token');
  raw.url = `${path}?${query.toString()}`;
  raw.headers.authorization ??= `Bearer ${inUrl}`;
}

function parseMessage(data: RawData): Json | null {
  try {
    const text = Array.isArray(data)
      ? Buffer.concat(data).toString('utf8')
      : Buffer.from(data as Buffer).toString('utf8');
    const parsed: unknown = JSON.parse(text);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function errorOf(text: string): Json {
  try {
    const body: unknown = JSON.parse(text);
    if (isRecord(body) && isRecord(body.error)) return body.error;
  } catch {
    // Not JSON.
  }
  return { type: 'server_error', message: errorMessageOf(text) ?? 'The request failed.' };
}

/** Proxies in front of the gateway drop idle sockets; terminate half-open peers that miss pong. */
export function keepAlive(socket: WebSocket, intervalMs = PING_INTERVAL_MS): void {
  let alive = true;
  socket.on('pong', () => {
    alive = true;
  });
  const timer = setInterval(() => {
    if (socket.readyState !== WebSocket.OPEN) {
      clearInterval(timer);
      return;
    }
    if (!alive) {
      clearInterval(timer);
      socket.terminate();
      return;
    }
    alive = false;
    socket.ping();
  }, intervalMs);
  timer.unref?.();
  socket.once('close', () => clearInterval(timer));
  socket.on('error', () => socket.terminate());
}

function refuse(socket: Duplex, status: number, reason: string, message: string): void {
  const body = JSON.stringify({ error: { message, type: 'invalid_request_error' } });
  socket.end(
    `HTTP/1.1 ${status} ${reason}\r\nContent-Type: application/json\r\n` +
      `Content-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`,
  );
}
