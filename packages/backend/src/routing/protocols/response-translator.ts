import { StringDecoder } from 'node:string_decoder';
import type { Response } from 'express';
import { createSsePayloadParser, type SsePayloadParser } from '../proxy/sse-parser';
import {
  errorMessage,
  isRecord,
  type Json,
  type Out,
  type PreparedCall,
  type ProtocolCall,
  type StreamTranslator,
} from './protocol';

type Mode = 'undecided' | 'buffer' | 'stream' | 'passthrough';

/** One tool call of a provider can be a single large event. */
const MAX_EVENT_CHARS = 64 * 1024 * 1024;

/**
 * Wraps the Express response of a translated call. JSON answers are held until
 * they end and sent in the client's shape, SSE answers are translated event by
 * event, and anything else (audio) goes out untouched. Everything written by
 * the guard, the body limits and the exception filter passes here too, so a
 * client always reads errors in its own envelope.
 */
export class ResponseTranslator {
  prepared: PreparedCall | null = null;

  private mode: Mode = 'undecided';
  private readonly chunks: Buffer[] = [];
  private readonly decoder = new StringDecoder('utf8');
  private parser: SsePayloadParser | null = null;
  private translator: StreamTranslator | null = null;
  private pending: { data: string; event?: string }[] = [];
  private readonly rawWrite: Response['write'];
  private readonly rawEnd: Response['end'];
  private readonly rawFlushHeaders: Response['flushHeaders'];

  constructor(
    private readonly res: Response,
    private readonly call: ProtocolCall,
  ) {
    this.rawWrite = res.write.bind(res) as Response['write'];
    this.rawEnd = res.end.bind(res) as Response['end'];
    this.rawFlushHeaders = res.flushHeaders.bind(res);

    res.flushHeaders = () => {
      if (this.decide() !== 'buffer') this.rawFlushHeaders();
    };
    res.write = ((chunk: Out, encoding?: unknown, callback?: unknown) => {
      const done = typeof encoding === 'function' ? encoding : callback;
      const result = this.write(chunk, typeof encoding === 'string' ? encoding : undefined);
      if (typeof done === 'function') process.nextTick(done as () => void);
      return result;
    }) as Response['write'];
    res.end = ((chunk?: unknown, encoding?: unknown, callback?: unknown) => {
      const done = [chunk, encoding, callback].find((arg) => typeof arg === 'function');
      if (typeof done === 'function') res.once('finish', done as () => void);
      const data = typeof chunk === 'string' || chunk instanceof Uint8Array ? chunk : undefined;
      this.finish(data as Out | undefined, typeof encoding === 'string' ? encoding : undefined);
      return res;
    }) as Response['end'];
  }

  private decide(): Mode {
    if (this.mode !== 'undecided') return this.mode;
    const type = String(this.res.getHeader('Content-Type') ?? '').toLowerCase();
    if (this.res.statusCode >= 400) this.mode = 'buffer';
    else if (type.startsWith('text/event-stream') && this.prepared?.stream) {
      this.mode = 'stream';
      this.openStream();
    } else if (type.includes('json') && (this.prepared?.json || this.prepared?.stream)) {
      this.mode = 'buffer';
    } else this.mode = 'passthrough';
    return this.mode;
  }

  private openStream(): void {
    this.translator = this.prepared!.stream!();
    this.parser = createSsePayloadParser({
      maxBufferSize: MAX_EVENT_CHARS,
      onEvent: ({ data, event }) => this.pending.push({ data, event }),
    });
    this.res.setHeader('Content-Type', this.prepared!.streamContentType ?? 'text/event-stream');
    // `no-transform` also keeps the compression middleware from holding tokens back.
    this.res.setHeader('Cache-Control', 'no-cache, no-transform');
    this.res.removeHeader('Content-Length');
    this.res.removeHeader('ETag');
  }

  private write(chunk: Out, encoding?: string): boolean {
    const mode = this.decide();
    if (mode === 'passthrough') return this.rawWrite(chunk, encoding as BufferEncoding);
    const buffer = toBuffer(chunk, encoding);
    if (mode === 'buffer') {
      this.chunks.push(buffer);
      return true;
    }
    this.parser!.feed(this.decoder.write(buffer));
    return this.send(this.drain());
  }

  private finish(chunk?: Out, encoding?: string): void {
    const mode = this.decide();
    if (mode === 'passthrough') {
      if (chunk === undefined) this.rawEnd();
      else this.rawEnd(chunk, encoding as BufferEncoding);
      return;
    }
    if (chunk !== undefined) this.write(chunk, encoding);
    if (mode === 'stream') {
      this.parser!.feed(this.decoder.end());
      this.parser!.flush();
      this.send([...this.drain(), ...this.translator!.end()]);
      this.rawEnd();
      return;
    }
    this.finishJson(Buffer.concat(this.chunks).toString('utf8'));
  }

  private drain(): Out[] {
    const events = this.pending;
    this.pending = [];
    return events.flatMap(({ data, event }) => {
      const json = data === '[DONE]' ? null : parse(data);
      return isRecord(json) ? this.translator!.event(json, event) : [];
    });
  }

  private send(out: Out[]): boolean {
    let flowing = true;
    for (const piece of out) if (piece.length > 0) flowing = this.rawWrite(piece);
    return flowing;
  }

  private finishJson(raw: string): void {
    const { res, prepared } = this;
    const body = parse(raw);
    if (res.statusCode >= 400) {
      const message = errorMessage(body ?? raw, `Request failed with status ${res.statusCode}`);
      const error = this.call.error(res.statusCode, message, body);
      for (const [name, value] of Object.entries(error.headers ?? {})) res.setHeader(name, value);
      this.sendJson(error.body);
      return;
    }
    if (isRecord(body) && prepared?.stream) {
      // The client asked for a stream and the route answered whole.
      this.openStream();
      this.send([...this.translator!.event(body), ...this.translator!.end()]);
      this.rawEnd();
      return;
    }
    this.sendJson(isRecord(body) && prepared?.json ? prepared.json(body) : (body ?? raw));
  }

  private sendJson(body: unknown): void {
    const payload = Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8');
    this.res.removeHeader('ETag');
    this.res.setHeader('Content-Type', 'application/json; charset=utf-8');
    this.res.setHeader('Content-Length', payload.length);
    this.rawEnd(payload);
  }
}

function toBuffer(chunk: Out, encoding?: string): Buffer {
  return typeof chunk === 'string'
    ? Buffer.from(chunk, (encoding as BufferEncoding | undefined) ?? 'utf8')
    : Buffer.from(chunk);
}

function parse(raw: string): Json | unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}
