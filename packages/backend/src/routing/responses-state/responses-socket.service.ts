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
import { PROXY_BODY_KEY_SHARE_BYTES } from '../../common/middleware/body-parser-limits';
import { clientIpMiddleware } from '../../common/middleware/client-ip.middleware';
import { AgentKeyAuthGuard } from '../../otlp/guards/agent-key-auth.guard';
import { runWithEgressAffinity } from '../../common/outbound/egress-balance';
import { detectHarnessSession } from '../proxy/harness-session';
import { ProxyController } from '../proxy/proxy.controller';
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
    maxPayload: PROXY_BODY_KEY_SHARE_BYTES,
  });
  private readonly routes = new Map<string, SocketRoute>([
    ['/v1/responses', (socket, req) => this.serve(socket, req)],
  ]);
  private http: Server | null = null;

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

  private readonly onUpgrade = (raw: IncomingMessage, socket: Duplex, head: Buffer): void => {
    socket.on('error', () => socket.destroy());
    const route = this.routes.get((raw.url ?? '').split('?', 1)[0] ?? '');
    if (!route) return refuse(socket, 404, 'Not Found', 'No WebSocket route here.');
    const req = raw as unknown as ProxyRequest;
    takeSocketKey(raw);
    clientIpMiddleware(req as Request, undefined as never, () => undefined);
    const guard = this.modules.get(AgentKeyAuthGuard, { strict: false });
    guard
      .authenticate(req as Request)
      .then(() =>
        this.server.handleUpgrade(raw, socket, head, (ws) => {
          keepAlive(ws);
          route(ws, req);
        }),
      )
      .catch((err: unknown) => {
        const status = err instanceof HttpException ? err.getStatus() : 500;
        if (status === 500) this.logger.error(`WebSocket upgrade failed: ${String(err)}`);
        refuse(
          socket,
          status,
          status === 401 ? 'Unauthorized' : 'Refused',
          err instanceof HttpException ? err.message : 'Thinker encountered an internal error.',
        );
      });
  };

  private serve(socket: WebSocket, req: ProxyRequest): void {
    const memory: ConnectionMemory = new Map();
    const controller = this.modules.get(ProxyController, { strict: false });
    const session = detectHarnessSession(req.headers);
    const affinity = {
      sessionKey: session ? (session.parentId ?? session.id) : null,
      agentKey: req.ingestionContext.agentId,
    };
    const upstream = new UpstreamSocket();
    let running: DetachedResponse | null = null;
    // Responses on one connection run one at a time, in order.
    let turn = Promise.resolve();
    const send = (event: Json) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(event));
    };

    const create = async (body: Json): Promise<void> => {
      if (socket.readyState !== WebSocket.OPEN) return;
      if (body.generate === false) return warmUp(body, memory, send);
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
      turn = turn.then(() => create(isRecord(response) ? { ...body, ...response } : body));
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

/** Proxies in front of the gateway drop idle sockets. */
function keepAlive(socket: WebSocket): void {
  const timer = setInterval(() => socket.ping(), PING_INTERVAL_MS);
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
