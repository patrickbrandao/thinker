import { oneHourCacheCreation } from './anthropic-adapter';
import { Response as ExpressResponse } from 'express';
import type { EventSourceMessage } from 'eventsource-parser';
import {
  createSsePayloadParser,
  DEFAULT_MAX_SSE_BUFFER_SIZE,
  formatSseComment,
} from './sse-parser';
import type { ProviderWireFormat } from './proxy-types';
import type { StreamLoopGuard } from './stream-loop-guard';
import {
  StreamFailure,
  StreamIdleTimeoutError,
  StreamProtocolObserver,
  UpstreamStreamError,
} from './stream-protocol';

export {
  StreamFailure,
  StreamIdleTimeoutError,
  UpstreamStreamError,
  STREAM_IDLE_TIMEOUT_MESSAGE,
  STREAM_INTERRUPTED_MESSAGE,
  INCOMPLETE_STREAM_MESSAGE,
} from './stream-protocol';

export interface StreamUsage {
  prompt_tokens: number;
  completion_tokens: number;
  cache_read_tokens?: number;
  cache_creation_tokens?: number;
  /** Subset of `cache_creation_tokens` cached with Anthropic's one-hour TTL. */
  cache_creation_1h_tokens?: number;
  reported_cost_usd?: number;
  /** Copilot's exact charge for the call, in nano-AIU (1e9 = one credit). */
  copilot_nano_aiu?: number;
  /**
   * The `model` the response says actually served it, when it differs from
   * the requested one (auto routers such as `kilo-auto/*`). Used only to
   * price a request whose requested model has no price.
   */
  response_model?: string;
}

const PARTIAL_USAGE = Symbol('thinker.partialUsage');

/**
 * Usage the provider had already reported when a stream broke off (client
 * disconnect, idle timeout, upstream failure). Anthropic sends input usage in
 * `message_start`, so a cancelled request still has a real cost to record.
 */
export function attachPartialUsage(error: unknown, usage: StreamUsage | null | undefined): void {
  if (!usage || error === null || typeof error !== 'object') return;
  try {
    Object.defineProperty(error, PARTIAL_USAGE, { value: usage, configurable: true });
  } catch {
    // A frozen error simply carries no usage.
  }
}

export function partialUsageOf(error: unknown): StreamUsage | undefined {
  if (error === null || typeof error !== 'object') return undefined;
  return (error as { [PARTIAL_USAGE]?: StreamUsage })[PARTIAL_USAGE];
}

export const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 180_000;

/** Bounds of a per-connection idle timeout override. */
export const MIN_STREAM_IDLE_OVERRIDE_MS = 1_000;
export const MAX_STREAM_IDLE_OVERRIDE_MS = 3_600_000;

export function validStreamIdleOverride(value: number | null | undefined): number | undefined {
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_STREAM_IDLE_OVERRIDE_MS &&
    value <= MAX_STREAM_IDLE_OVERRIDE_MS
    ? value
    : undefined;
}

export function parseStreamIdleTimeoutMs(rawValue = process.env.STREAM_IDLE_TIMEOUT_MS): number {
  if (!rawValue) return DEFAULT_STREAM_IDLE_TIMEOUT_MS;
  const parsed = Number.parseInt(rawValue, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_STREAM_IDLE_TIMEOUT_MS;
}

async function readUpstreamChunk(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  idleTimeoutMs: number,
): Promise<ReadableStreamReadResult<Uint8Array>> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      reader.read(),
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(() => reject(new StreamIdleTimeoutError()), idleTimeoutMs);
      }),
    ]);
  } catch (cause) {
    if (cause instanceof StreamFailure) throw cause;
    throw new UpstreamStreamError(cause);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

export interface StreamRelayOptions {
  idleTimeoutMs?: number;
  /** Bound of one upstream SSE event; 1 MB when absent. */
  maxEventSize?: number;
  protocol?: ProviderWireFormat;
  /** Exact decoded bytes received from the provider, before any API adaptation. */
  onUpstreamChunk?: (text: string) => void;
  /**
   * Usage the provider reported before a usage chunk reached the relay, for a
   * stream that breaks off: Anthropic bills input in `message_start`, Gemini
   * repeats cumulative usage on every event.
   */
  partialUsage?: () => StreamUsage | null;
  /**
   * Degenerate stream guard (#766). A passthrough relay feeds it the caller's
   * own events and writes only whole events; a translating relay feeds it from
   * its transform. Once it trips, the relay writes `termination()` (a clean
   * length stop in the caller's protocol), cancels the provider stream and
   * returns.
   */
  loopGuard?: { guard: StreamLoopGuard; termination: () => string };
}

/** End of the last complete SSE event in `text` (0 when none is complete). */
export function lastSseEventBoundary(text: string): number {
  const lf = text.lastIndexOf('\n\n');
  const crlf = text.lastIndexOf('\r\n\r\n');
  const cr = text.lastIndexOf('\r\r');
  return Math.max(lf === -1 ? 0 : lf + 2, crlf === -1 ? 0 : crlf + 4, cr === -1 ? 0 : cr + 2);
}

/**
 * Writes a chunk to `dest` and honors Node stream backpressure: if `write()`
 * explicitly returns `false` (buffer full), waits until `drain`, `close`, or
 * `error` before returning so a slow client cannot grow process memory
 * unboundedly while the upstream keeps producing chunks.
 */
async function writeWithBackpressure(dest: ExpressResponse, chunk: string | Buffer): Promise<void> {
  if (dest.destroyed) return;
  const ok = dest.write(chunk);
  if (ok !== false || dest.writableEnded || dest.destroyed) return;
  if (typeof dest.once !== 'function') return;
  await new Promise<void>((resolve) => {
    const done = () => {
      dest.off?.('drain', done);
      dest.off?.('close', done);
      dest.off?.('error', done);
      resolve();
    };
    dest.once('drain', done);
    dest.once('close', done);
    dest.once('error', done);
  });
}

/**
 * Holds back a partial trailing event so a loop-guarded relay can stop
 * between two events. Cost per chunk: the chunk plus one partial event.
 */
class EventAlignedOutput {
  private pending = '';
  constructor(private readonly write: (text: string) => Promise<void>) {}

  async push(text: string): Promise<void> {
    this.pending += text;
    const end = lastSseEventBoundary(this.pending);
    if (end === 0) return;
    const ready = this.pending.slice(0, end);
    this.pending = this.pending.slice(end);
    await this.write(ready);
  }

  /** Writes what is left once the provider stream ended normally. */
  async flush(): Promise<void> {
    const rest = this.pending;
    this.pending = '';
    if (rest) await this.write(rest);
  }
}

/** Usage of a stream the loop guard cut: what the provider sent, plus the generated text. */
function usageAtLoopCut(
  captured: StreamUsage | null,
  options: StreamRelayOptions,
): StreamUsage | null {
  const cut = options.loopGuard?.guard.tripped;
  if (!cut) return captured;
  const base = usageSoFar(captured, options) ?? { prompt_tokens: 0, completion_tokens: 0 };
  return {
    ...base,
    completion_tokens: Math.max(base.completion_tokens, cut.estimatedOutputTokens),
  };
}

async function endAtLoopCut(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  dest: ExpressResponse,
  write: (text: string) => Promise<void>,
  options: StreamRelayOptions,
): Promise<void> {
  if (!dest.writableEnded) await write(options.loopGuard!.termination());
  await reader.cancel().catch(() => undefined);
}

/** What a broken-off stream had already used: the last usage chunk, else the probe. */
function usageSoFar(captured: StreamUsage | null, options: StreamRelayOptions) {
  if (captured) return captured;
  try {
    return options.partialUsage?.() ?? null;
  } catch {
    return null;
  }
}

function createProtocolParser(options: StreamRelayOptions): {
  observer: StreamProtocolObserver | null;
  parserOptions: object;
} {
  const observer = options.protocol ? new StreamProtocolObserver(options.protocol) : null;
  return {
    observer,
    parserOptions: observer
      ? { onEvent: (event: EventSourceMessage) => observer.observe(event) }
      : {},
  };
}

function isAbortAfterProviderOutcome(
  error: unknown,
  observer: StreamProtocolObserver | null,
): boolean {
  return error instanceof UpstreamStreamError && observer?.isComplete() === true;
}

/**
 * Read a usage block in either OpenAI-compat (`prompt_tokens`/`completion_tokens`)
 * or Anthropic-native (`input_tokens`/`output_tokens`) shape and normalise it
 * to a `StreamUsage`. Returns null when neither shape is present.
 *
 * OpenAI-compatible providers expose cached prompt tokens under provider-specific
 * usage fields, not always the top-level `cache_read_tokens` key. Falling back
 * to those keys keeps the cache column populated for providers such as DeepSeek,
 * Z.AI, MiniMax, and Mistral.
 */
export function parseUsageObject(usage: unknown): StreamUsage | null {
  if (!usage || typeof usage !== 'object') return null;
  const u = usage as Record<string, unknown>;
  const reportedCostUsd = readReportedCostUsd(u);
  const parsed = parseUsageTokens(u, reportedCostUsd);
  if (!parsed) return null;
  const nanoAiu = readCopilotNanoAiu(u.copilot_usage);
  return nanoAiu !== undefined ? { ...parsed, copilot_nano_aiu: nanoAiu } : parsed;
}

function parseUsageTokens(
  u: Record<string, unknown>,
  reportedCostUsd: number | undefined,
): StreamUsage | null {
  if (typeof u.prompt_tokens === 'number') {
    const promptDetails =
      typeof u.prompt_tokens_details === 'object' && u.prompt_tokens_details !== null
        ? (u.prompt_tokens_details as Record<string, unknown>)
        : undefined;
    const cacheRead =
      typeof u.cache_read_tokens === 'number'
        ? u.cache_read_tokens
        : typeof u.prompt_cache_hit_tokens === 'number'
          ? u.prompt_cache_hit_tokens
          : typeof u.cached_tokens === 'number'
            ? u.cached_tokens
            : typeof promptDetails?.cached_tokens === 'number'
              ? promptDetails.cached_tokens
              : undefined;
    const cacheCreation =
      typeof u.cache_creation_tokens === 'number'
        ? u.cache_creation_tokens
        : typeof u.cache_creation_input_tokens === 'number'
          ? u.cache_creation_input_tokens
          : typeof promptDetails?.cache_write_tokens === 'number'
            ? promptDetails.cache_write_tokens
            : typeof promptDetails?.cache_creation_input_tokens === 'number'
              ? promptDetails.cache_creation_input_tokens
              : // Requesty names cache writes `caching_tokens` (api-requesty).
                typeof promptDetails?.caching_tokens === 'number'
                ? promptDetails.caching_tokens
                : undefined;
    return {
      prompt_tokens: u.prompt_tokens,
      completion_tokens: typeof u.completion_tokens === 'number' ? u.completion_tokens : 0,
      cache_read_tokens: cacheRead,
      cache_creation_tokens: cacheCreation,
      ...(typeof u.cache_creation_1h_tokens === 'number' && u.cache_creation_1h_tokens > 0
        ? { cache_creation_1h_tokens: u.cache_creation_1h_tokens }
        : {}),
      ...(reportedCostUsd !== undefined ? { reported_cost_usd: reportedCostUsd } : {}),
    };
  }

  if (typeof u.input_tokens === 'number') {
    // Two shapes share this branch:
    //   - Anthropic native (`POST /v1/messages` passthrough): cache reads
    //     and creations live at the top of the usage object as
    //     `cache_read_input_tokens` / `cache_creation_input_tokens`, and
    //     `input_tokens` is the non-cached portion. Total prompt tokens =
    //     input + cache_read + cache_creation, matching what the converted
    //     `fromAnthropicResponse` path used to record.
    //   - OpenAI Responses API: cached count nests under
    //     `input_tokens_details.cached_tokens`, and `input_tokens` is
    //     already the total. No summing here or we'd double-count cache.
    const inputDetails =
      typeof u.input_tokens_details === 'object' && u.input_tokens_details !== null
        ? (u.input_tokens_details as Record<string, unknown>)
        : undefined;
    const nativeCacheRead =
      typeof u.cache_read_input_tokens === 'number' ? u.cache_read_input_tokens : 0;
    const nativeCacheCreation =
      typeof u.cache_creation_input_tokens === 'number' ? u.cache_creation_input_tokens : 0;
    const isAnthropicNative = nativeCacheRead > 0 || nativeCacheCreation > 0;
    const nestedCacheRead =
      typeof inputDetails?.cached_tokens === 'number' ? inputDetails.cached_tokens : 0;
    const nestedCacheCreation =
      typeof inputDetails?.cache_write_tokens === 'number'
        ? inputDetails.cache_write_tokens
        : typeof inputDetails?.cache_creation_input_tokens === 'number'
          ? inputDetails.cache_creation_input_tokens
          : 0;
    const promptTokens = isAnthropicNative
      ? u.input_tokens + nativeCacheRead + nativeCacheCreation
      : u.input_tokens;
    const cacheRead = nativeCacheRead || nestedCacheRead;
    return {
      prompt_tokens: promptTokens,
      completion_tokens: typeof u.output_tokens === 'number' ? u.output_tokens : 0,
      cache_read_tokens: isAnthropicNative ? nativeCacheRead : cacheRead || undefined,
      cache_creation_tokens: isAnthropicNative ? nativeCacheCreation : nestedCacheCreation,
      ...(isAnthropicNative && oneHourCacheCreation(u) > 0
        ? { cache_creation_1h_tokens: oneHourCacheCreation(u) }
        : {}),
      ...(reportedCostUsd !== undefined ? { reported_cost_usd: reportedCostUsd } : {}),
    };
  }

  return null;
}

function readReportedCostUsd(usage: Record<string, unknown>): number | undefined {
  const direct = readNonNegativeFiniteNumber(usage.cost);
  const details =
    typeof usage.cost_details === 'object' && usage.cost_details !== null
      ? (usage.cost_details as Record<string, unknown>)
      : undefined;
  const upstreamCost = readNonNegativeFiniteNumber(details?.upstream_inference_cost);

  // OpenRouter / Kilo BYOK: usage.cost is only the gateway fee (0 or 5%),
  // while the provider inference cost lives in cost_details.upstream_inference_cost.
  if (usage.is_byok === true && upstreamCost !== undefined) {
    return (direct ?? 0) + upstreamCost;
  }

  if (direct !== undefined) return direct;

  // xAI: integer ticks, 1e10 per USD (api-xai, cost tracking).
  const ticks = readNonNegativeFiniteNumber(usage.cost_in_usd_ticks);
  if (ticks !== undefined) return ticks / XAI_TICKS_PER_USD;

  return upstreamCost;
}

const XAI_TICKS_PER_USD = 1e10;

function readCopilotNanoAiu(copilotUsage: unknown): number | undefined {
  if (!copilotUsage || typeof copilotUsage !== 'object') return undefined;
  return readNonNegativeFiniteNumber((copilotUsage as Record<string, unknown>).total_nano_aiu);
}

/**
 * Usage of a response object, plus the exact cost some providers put next to
 * `usage` instead of inside it: Eden AI's top-level `cost` (USD) and Copilot's
 * top-level `copilot_usage.total_nano_aiu`.
 */
export function parseUsageWithEnvelope(obj: unknown): StreamUsage | null {
  if (!obj || typeof obj !== 'object') return null;
  const record = obj as Record<string, unknown>;
  const usage = parseUsageObject(record.usage);
  if (!usage) return null;
  const out = { ...usage };
  if (out.reported_cost_usd === undefined) {
    const cost = readNonNegativeFiniteNumber(record.cost);
    if (cost !== undefined) out.reported_cost_usd = cost;
  }
  if (out.copilot_nano_aiu === undefined) {
    const nanoAiu = readCopilotNanoAiu(record.copilot_usage);
    if (nanoAiu !== undefined) out.copilot_nano_aiu = nanoAiu;
  }
  return out;
}

function readNonNegativeFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function extractUsageFromObject(obj: unknown): StreamUsage | null {
  if (!obj || typeof obj !== 'object') return null;
  const record = obj as Record<string, unknown>;
  const fromUsage = parseUsageWithEnvelope(record);
  if (fromUsage) {
    return typeof record.model === 'string' && record.model
      ? { ...fromUsage, response_model: record.model }
      : fromUsage;
  }
  const response = record.response;
  if (response && typeof response === 'object') {
    return parseUsageObject((response as Record<string, unknown>).usage);
  }
  return null;
}

function extractUsageFromJsonPayload(payload: string): StreamUsage | null {
  const trimmed = payload.trim();
  if (!trimmed || trimmed === '[DONE]') return null;
  try {
    return extractUsageFromObject(JSON.parse(trimmed));
  } catch {
    return null;
  }
}

function extractJsonPayloadFromParsedEvent(eventText: string): string {
  return eventText
    .split('\n')
    .map((line) => line.trim())
    .filter(
      (line) =>
        line &&
        !line.startsWith('event:') &&
        !line.startsWith('id:') &&
        !line.startsWith('retry:') &&
        !line.startsWith(':'),
    )
    .map((line) => (line.startsWith('data:') ? line.slice(5).trim() : line))
    .join('\n')
    .trim();
}

/** Extract usage data from SSE text, parsed SSE event text, or raw JSON. */
export function extractUsageFromSse(sseText: string): StreamUsage | null {
  for (const line of sseText.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) continue;
    const json = trimmed.slice(5).trim();
    const usage = extractUsageFromJsonPayload(json);
    if (usage) return usage;
  }

  const usage = extractUsageFromJsonPayload(sseText);
  if (usage) return usage;

  const payload = extractJsonPayloadFromParsedEvent(sseText);
  if (!payload || payload === sseText.trim()) return null;
  return extractUsageFromJsonPayload(payload);
}

export function initSseHeaders(
  res: ExpressResponse,
  extraHeaders: Record<string, string> = {},
  statusCode?: number,
): void {
  if (statusCode !== undefined) {
    res.statusCode = statusCode;
  }
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  for (const [key, value] of Object.entries(extraHeaders)) {
    res.setHeader(key, value);
  }
  res.flushHeaders();
}

const MAX_SSE_BUFFER_SIZE = DEFAULT_MAX_SSE_BUFFER_SIZE;

/**
 * Forward an SSE stream byte-for-byte from `source` to `dest` while running a
 * `tap` parser over the parsed events for telemetry side effects. The wire
 * bytes are written unchanged, so SSE framing (`event:` headers, multi-line
 * `data:` payloads, blank-line separators) is preserved end-to-end. Used by
 * the `/v1/messages` → Anthropic passthrough path where translation must
 * NOT touch the wire format but Thinker still needs to extract usage and
 * cache thinking blocks.
 *
 * The tap receives the same parsed-event shape `pipeStream` would have
 * passed to its `transform`. Its return value (an OpenAI-shape chunk in
 * practice) is parsed for usage; nothing it returns is written to `dest`.
 */
export async function pipePassthrough(
  source: ReadableStream<Uint8Array>,
  dest: ExpressResponse,
  tap: (parsedEvent: string) => string | null,
  onClientChunk?: (text: string) => void,
  options: StreamRelayOptions = {},
): Promise<StreamUsage | null> {
  const reader = source.getReader();
  const decoder = new TextDecoder();
  let capturedUsage: StreamUsage | null = null;
  let streamFailed = false;
  const protocol = createProtocolParser(options);
  const parser = createSsePayloadParser({
    maxBufferSize: options.maxEventSize ?? MAX_SSE_BUFFER_SIZE,
    ...protocol.parserOptions,
  });
  const idleTimeoutMs = options.idleTimeoutMs ?? parseStreamIdleTimeoutMs();
  const guard = options.loopGuard?.guard;
  const writeText = async (text: string): Promise<void> => {
    await writeWithBackpressure(dest, text);
    if (onClientChunk) onClientChunk(text);
  };
  const aligned = guard ? new EventAlignedOutput(writeText) : null;

  try {
    let done = false;
    while (!done) {
      if (dest.writableEnded || dest.destroyed) break;
      const result = await readUpstreamChunk(reader, idleTimeoutMs);
      done = result.done;
      if (result.value) {
        const text = decoder.decode(result.value, { stream: !done });
        options.onUpstreamChunk?.(text);
        const events = parser.feed(text);
        // Observe provider errors before forwarding their bytes. The controller
        // then emits one normalized error event in the caller's API format.
        if (aligned && guard) {
          for (const event of events) guard.observeClientEvent(event);
          await aligned.push(text);
        } else {
          await writeWithBackpressure(dest, Buffer.from(result.value));
          if (onClientChunk) onClientChunk(text);
        }
        for (const event of events) {
          const tapped = tap(event);
          if (tapped) {
            const usage = extractUsageFromSse(tapped);
            if (usage) capturedUsage = usage;
          }
        }
        if (guard?.tripped) {
          await endAtLoopCut(reader, dest, writeText, options);
          return usageAtLoopCut(capturedUsage, options);
        }
      }
    }
    await aligned?.flush();
    const finalText = decoder.decode();
    if (finalText) {
      options.onUpstreamChunk?.(finalText);
      for (const event of parser.feed(finalText)) {
        const tapped = tap(event);
        if (tapped) {
          const usage = extractUsageFromSse(tapped);
          if (usage) capturedUsage = usage;
        }
      }
    }
    for (const event of parser.flush()) {
      const tapped = tap(event);
      if (tapped) {
        const usage = extractUsageFromSse(tapped);
        if (usage) capturedUsage = usage;
      }
    }
    protocol.observer?.assertComplete();
  } catch (error) {
    if (isAbortAfterProviderOutcome(error, protocol.observer)) return capturedUsage;
    attachPartialUsage(error, usageSoFar(capturedUsage, options));
    streamFailed = error instanceof StreamFailure;
    if (error instanceof StreamIdleTimeoutError) await reader.cancel(error).catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
    if (!streamFailed && !dest.writableEnded) dest.end();
  }

  return capturedUsage;
}

export async function pipeStream(
  source: ReadableStream<Uint8Array>,
  dest: ExpressResponse,
  transform?: (chunk: string) => string | null,
  finalize?: () => string | null,
  onClientChunk?: (text: string) => void,
  options: StreamRelayOptions = {},
): Promise<StreamUsage | null> {
  const reader = source.getReader();
  const decoder = new TextDecoder();
  let capturedUsage: StreamUsage | null = null;
  let streamFailed = false;
  const protocol = createProtocolParser(options);
  const idleTimeoutMs = options.idleTimeoutMs ?? parseStreamIdleTimeoutMs();

  const writeOut = async (s: string): Promise<void> => {
    await writeWithBackpressure(dest, s);
    if (onClientChunk) onClientChunk(s);
  };
  const pendingComments: string[] = [];
  const flushComments = async (): Promise<void> => {
    if (pendingComments.length === 0) return;
    const batch = pendingComments.splice(0, pendingComments.length);
    for (const comment of batch) {
      if (!dest.writableEnded && !dest.destroyed) await writeOut(comment);
    }
  };
  const transformParser = transform
    ? createSsePayloadParser({
        maxBufferSize: options.maxEventSize ?? MAX_SSE_BUFFER_SIZE,
        ...protocol.parserOptions,
        onComment: (comment) => {
          if (!dest.writableEnded) pendingComments.push(formatSseComment(comment));
        },
      })
    : null;
  const passthroughParser = transform
    ? null
    : createSsePayloadParser({
        maxBufferSize: options.maxEventSize ?? MAX_SSE_BUFFER_SIZE,
        ...protocol.parserOptions,
      });

  const guard = options.loopGuard?.guard;
  const aligned = guard && !transform ? new EventAlignedOutput(writeOut) : null;

  const applyTransformedEvents = async (events: string[]): Promise<void> => {
    await flushComments();
    if (!transform) return;
    for (const event of events) {
      const transformed = transform(event);
      if (transformed) {
        await writeOut(transformed);
        const usage = extractUsageFromSse(transformed);
        if (usage) capturedUsage = usage;
      }
      // The transform fed the guard; stop between two events.
      if (guard?.tripped) return;
    }
  };

  const capturePassthroughUsage = (events: string[]): void => {
    for (const ev of events) {
      guard?.observeClientEvent(ev);
      const usage = extractUsageFromSse(ev);
      if (usage) capturedUsage = usage;
    }
  };

  const consumeText = async (text: string): Promise<void> => {
    if (!text) return;
    if (transform && transformParser) {
      await applyTransformedEvents(transformParser.feed(text));
      return;
    }
    if (passthroughParser) capturePassthroughUsage(passthroughParser.feed(text));
    if (aligned) await aligned.push(text);
    else await writeOut(text);
  };

  try {
    let done = false;
    while (!done) {
      if (dest.writableEnded || dest.destroyed) break;

      const result = await readUpstreamChunk(reader, idleTimeoutMs);
      done = result.done;

      if (result.value) {
        const text = decoder.decode(result.value, { stream: !done });
        options.onUpstreamChunk?.(text);
        await consumeText(text);
        if (guard?.tripped) {
          await endAtLoopCut(reader, dest, writeOut, options);
          return usageAtLoopCut(capturedUsage, options);
        }
      }
    }

    const finalText = decoder.decode();
    if (finalText) options.onUpstreamChunk?.(finalText);
    await consumeText(finalText);
    await aligned?.flush();
    if (transform && transformParser) {
      await applyTransformedEvents(transformParser.flush());
    } else if (passthroughParser) {
      capturePassthroughUsage(passthroughParser.flush());
    }
    protocol.observer?.assertComplete();

    if (transform && !dest.writableEnded) {
      if (finalize) {
        const trailing = finalize();
        if (trailing && !dest.writableEnded) {
          await writeOut(trailing);
          const usage = extractUsageFromSse(trailing);
          if (usage) capturedUsage = usage;
        }
      } else if (!dest.writableEnded) {
        await writeOut('data: [DONE]\n\n');
      }
    }
  } catch (error) {
    if (isAbortAfterProviderOutcome(error, protocol.observer)) return capturedUsage;
    attachPartialUsage(error, usageSoFar(capturedUsage, options));
    streamFailed = error instanceof StreamFailure;
    if (error instanceof StreamIdleTimeoutError) await reader.cancel(error).catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
    if (!streamFailed && !dest.writableEnded) dest.end();
  }

  return capturedUsage;
}
