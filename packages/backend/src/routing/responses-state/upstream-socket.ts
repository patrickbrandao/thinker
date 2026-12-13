import { AsyncLocalStorage } from 'node:async_hooks';
import type { IncomingMessage } from 'node:http';
import { WebSocket } from 'ws';
import { currentOutboundScope, getGlobalProxyConfig } from '../../common/outbound/outbound-proxy';
import { isRecord, type Json, replayItems, sseEvent, TERMINAL_EVENTS } from './responses-items';

/** The only native Responses API known to take WebSocket connections. */
const SOCKET_URL = 'https://api.openai.com/v1/responses';
const CONNECT_TIMEOUT_MS = 5_000;
/** The provider closes a socket after an hour; a new one is opened before that. */
const MAX_AGE_MS = 55 * 60_000;

const scope = new AsyncLocalStorage<UpstreamSocket>();

interface Last {
  id: string;
  /** JSON of each item the provider already has: what was sent plus its answer. */
  items: string[];
}

/** What a turn ended with before any answer: the caller retries or reports it. */
class SocketRefusal extends Error {
  constructor(
    readonly status: number,
    readonly error: Json,
  ) {
    super(String(error.message ?? 'refused'));
  }
}

const jsonItems = (items: unknown): string[] | null =>
  Array.isArray(items) ? items.map((item) => JSON.stringify(item)) : null;

/**
 * The provider side of one client WebSocket: turns served natively by OpenAI
 * reuse a socket to it and send only the items the provider does not have yet.
 * It answers like `fetch`, so the proxy pipeline sees an ordinary SSE response,
 * and returns null whenever plain HTTP has to serve the turn.
 */
export class UpstreamSocket {
  private socket: WebSocket | null = null;
  private openedAt = 0;
  private identity = '';
  private last: Last | null = null;
  private busy = false;

  constructor(private readonly address = SOCKET_URL.replace('https:', 'wss:')) {}

  run<T>(fn: () => T): T {
    return scope.run(this, fn);
  }

  close(): void {
    this.socket?.close();
    this.socket = null;
    this.last = null;
  }

  async request(init: RequestInit, body: Json): Promise<Response | null> {
    if (this.busy || init.signal?.aborted) return null;
    this.busy = true;
    try {
      const socket = await this.connect(new Headers(init.headers));
      if (!socket) return this.release();
      const { stream: _stream, ...request } = body;
      const sent = jsonItems(body.input);
      const known = this.last;
      const continues =
        known && sent && sent.length > known.items.length
          ? known.items.every((item, index) => item === sent[index])
          : false;
      if (known && continues) {
        try {
          return await this.turn(socket, init.signal ?? null, sent, {
            ...request,
            previous_response_id: known.id,
            input: (body.input as unknown[]).slice(known.items.length),
          });
        } catch (err) {
          // The provider forgot the answer (or the socket died): send it all.
          if (!(err instanceof SocketRefusal)) throw err;
          if (err.error.code !== 'previous_response_not_found') return this.refused(err);
        }
      }
      return await this.turn(socket, init.signal ?? null, sent, request);
    } catch (err) {
      const expired =
        err instanceof SocketRefusal && err.error.code === 'websocket_connection_limit_reached';
      if (err instanceof SocketRefusal && !expired) return this.refused(err);
      this.close();
      if (init.signal?.aborted) {
        this.busy = false;
        throw init.signal.reason;
      }
      return this.release();
    }
  }

  private release(): null {
    this.busy = false;
    return null;
  }

  private refused(refusal: SocketRefusal): Response {
    this.busy = false;
    this.last = null;
    return Response.json({ error: refusal.error }, { status: refusal.status });
  }

  private async connect(headers: Headers): Promise<WebSocket | null> {
    const identity = `${headers.get('authorization')}|${headers.get('openai-organization')}|${headers.get('openai-project')}`;
    const fresh = this.identity === identity && Date.now() - this.openedAt < MAX_AGE_MS;
    if (this.socket?.readyState === WebSocket.OPEN && fresh) return this.socket;
    this.close();
    for (const name of ['content-type', 'accept', 'content-length']) headers.delete(name);
    const socket = new WebSocket(this.address, {
      headers: Object.fromEntries(headers),
      handshakeTimeout: CONNECT_TIMEOUT_MS,
      followRedirects: false,
    });
    const opened = await new Promise<boolean>((resolve) => {
      socket.once('open', () => resolve(true));
      socket.on('error', () => resolve(false));
      socket.once('unexpected-response', (_req: unknown, res: IncomingMessage) => {
        res.resume();
        resolve(false);
      });
    });
    if (!opened) {
      socket.terminate();
      return null;
    }
    this.socket = socket;
    this.identity = identity;
    this.openedAt = Date.now();
    return socket;
  }

  /** Sends one `response.create`; resolves at its first event. */
  private turn(
    socket: WebSocket,
    signal: AbortSignal | null,
    sent: string[] | null,
    request: Json,
  ): Promise<Response> {
    return new Promise((resolve, reject) => {
      const encoder = new TextEncoder();
      let controller!: ReadableStreamDefaultController<Uint8Array>;
      let answered = false;
      const stop = () => {
        socket.off('message', onMessage);
        socket.off('close', onClose);
        signal?.removeEventListener('abort', onAbort);
      };
      const onMessage = (data: unknown) => {
        let event: unknown;
        try {
          event = JSON.parse(String(data));
        } catch {
          return;
        }
        if (!isRecord(event)) return;
        const type = String(event.type);
        if (type === 'error' && !answered) {
          stop();
          const error = isRecord(event.error) ? event.error : event;
          reject(new SocketRefusal(Number(event.status) || 400, error));
          return;
        }
        if (!answered) {
          answered = true;
          resolve(
            new Response(
              new ReadableStream<Uint8Array>({
                start: (value) => {
                  controller = value;
                },
                cancel: () => {
                  stop();
                  this.abandon();
                },
              }),
              { headers: { 'content-type': 'text/event-stream; charset=utf-8' } },
            ),
          );
        }
        controller.enqueue(encoder.encode(sseEvent(event)));
        if (!TERMINAL_EVENTS.has(type) && type !== 'error') return;
        stop();
        this.remember(type, event.response, sent);
        this.busy = false;
        controller.close();
      };
      const fail = (reason: unknown) => {
        stop();
        this.abandon();
        if (answered) controller.error(reason);
        else reject(reason);
      };
      const onClose = () => fail(new Error('The provider closed the WebSocket.'));
      const onAbort = () => fail(signal!.reason);
      socket.on('message', onMessage);
      socket.once('close', onClose);
      signal?.addEventListener('abort', onAbort, { once: true });
      socket.send(JSON.stringify({ type: 'response.create', ...request }));
    });
  }

  private remember(type: string, response: unknown, sent: string[] | null): void {
    const output = isRecord(response) && Array.isArray(response.output) ? response.output : null;
    this.last =
      type === 'response.completed' && output && sent
        ? {
            id: String((response as Json).id),
            items: [...sent, ...jsonItems(replayItems(output.filter(isRecord)))!],
          }
        : null;
  }

  /** A turn nobody waits for still runs on this socket: drop the socket. */
  private abandon(): void {
    const socket = this.socket;
    this.socket = null;
    this.last = null;
    this.busy = false;
    socket?.terminate();
  }
}

/**
 * The provider's answer over the client connection's upstream socket, or null
 * when the request is not one of a WebSocket client, is not for OpenAI's
 * Responses API, or has to leave through an outbound proxy.
 */
export async function fetchOverSocket(
  url: string,
  init: RequestInit,
  body: Json,
): Promise<Response | null> {
  const upstream = scope.getStore();
  if (!upstream || url !== SOCKET_URL || body.stream !== true) return null;
  if (currentOutboundScope()?.chain?.length || getGlobalProxyConfig()) return null;
  return upstream.request(init, body);
}
