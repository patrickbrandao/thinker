import { ServerResponse, type IncomingMessage } from 'node:http';
import { StringDecoder } from 'node:string_decoder';
import type { Response as ExpressResponse } from 'express';

export interface DetachedSink {
  /** Called once, when the handler commits its status and headers. */
  onHead?(status: number, headers: Record<string, string>): void;
  /** Body text in order. Binary bodies use `onBytes` instead. */
  onChunk?(text: string): void;
  onBytes?(bytes: Buffer): void;
  onEnd?(): void;
}

/**
 * A response with no socket behind it, for proxy requests that outlive or never
 * had an HTTP exchange of their own: background responses, async jobs and the
 * WebSocket transport. It implements what the proxy handlers use of an Express
 * response; `cancel()` is the caller going away.
 */
export class DetachedResponse extends ServerResponse {
  private sent = false;
  private over = false;
  private readonly decoder = new StringDecoder('utf8');

  constructor(
    req: IncomingMessage,
    private readonly sink: DetachedSink,
  ) {
    super(req);
    // Accessors on the instance: Node types these as plain properties.
    const over = { configurable: true, get: () => this.over, set: () => undefined };
    Object.defineProperties(this, {
      headersSent: { configurable: true, get: () => this.sent },
      writableEnded: over,
      writableFinished: over,
      destroyed: over,
    });
  }

  asExpress(): ExpressResponse {
    return this as unknown as ExpressResponse;
  }

  override writeHead(status: number, ...args: unknown[]): this {
    const headers = args.find((a) => a && typeof a === 'object' && !Array.isArray(a)) as
      Record<string, string> | undefined;
    for (const [name, value] of Object.entries(headers ?? {})) this.setHeader(name, value);
    this.statusCode = status;
    this.commit();
    return this;
  }

  override flushHeaders(): void {
    this.commit();
  }

  status(code: number): this {
    this.statusCode = code;
    return this;
  }

  set(name: string, value: string): this {
    this.setHeader(name, value);
    return this;
  }

  header(name: string, value: string): this {
    return this.set(name, value);
  }

  type(value: string): this {
    return this.set('Content-Type', value);
  }

  json(body: unknown): this {
    if (!this.hasHeader('Content-Type')) this.setHeader('Content-Type', 'application/json');
    return this.send(JSON.stringify(body));
  }

  send(body?: unknown): this {
    if (body !== undefined && typeof body !== 'string' && !Buffer.isBuffer(body)) {
      return this.json(body);
    }
    this.end(body);
    return this;
  }

  override write(chunk: unknown): boolean {
    if (this.over) return false;
    this.commit();
    this.push(chunk);
    return true;
  }

  override end(chunk?: unknown): this {
    if (this.over) return this;
    this.commit();
    if (typeof chunk !== 'function' && chunk !== undefined && chunk !== null) this.push(chunk);
    this.over = true;
    this.sink.onEnd?.();
    this.emit('finish');
    this.emit('close');
    return this;
  }

  /** The caller gave up: what the proxy sees when a client disconnects. */
  cancel(): void {
    if (this.over) return;
    this.over = true;
    this.emit('close');
  }

  private commit(): void {
    if (this.sent) return;
    this.sent = true;
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(this.getHeaders())) {
      if (value !== undefined) headers[name] = String(value);
    }
    this.sink.onHead?.(this.statusCode, headers);
  }

  private push(chunk: unknown): void {
    const bytes = Buffer.isBuffer(chunk)
      ? chunk
      : chunk instanceof Uint8Array
        ? Buffer.from(chunk)
        : Buffer.from(String(chunk));
    this.sink.onBytes?.(bytes);
    if (this.sink.onChunk) {
      const text = this.decoder.write(bytes);
      if (text) this.sink.onChunk(text);
    }
  }
}

/** Set on requests the gateway answers through something other than HTTP. */
export const GATEWAY_TRANSPORT = Symbol('thinker.gatewayTransport');

/**
 * A view of `req` with another body that stays valid after its own response
 * ended: the peer address is read now, while the socket still has one.
 */
export function detachedRequest<T extends IncomingMessage>(
  req: T,
  body: Record<string, unknown>,
): T {
  const ip = (req as { ip?: string }).ip;
  const socket = {
    remoteAddress: req.socket?.remoteAddress,
    remotePort: req.socket?.remotePort,
  };
  return Object.create(req, {
    body: { value: body, writable: true },
    [GATEWAY_TRANSPORT]: { value: true },
    ip: { value: ip },
    socket: { value: socket },
    connection: { value: socket },
  }) as T;
}
