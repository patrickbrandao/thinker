import type { ProviderAttemptRef, ProviderAttemptStart } from './proxy-types';

/**
 * Wall-clock story of one Request, stored on `requests.timeline`: when the
 * caller's HTTP request arrived, when each provider call was sent, when its
 * response headers, first and last body chunk arrived, and when the response
 * to the caller started and finished. Every `at` is epoch milliseconds.
 */
export type RequestTimelineEventType =
  | 'received'
  | 'provider_request'
  | 'provider_skipped'
  | 'limit_restricted'
  | 'provider_response'
  | 'provider_error'
  | 'first_chunk'
  | 'last_chunk'
  | 'loop_cut'
  | 'response_started'
  | 'response_completed';

export interface RequestTimelineEvent {
  type: RequestTimelineEventType;
  at: number;
  attempt?: number;
  provider?: string;
  model?: string;
  status?: number;
  chunks?: number;
  bytes?: number;
  /** `limit_restricted`: models a cost limit dropped from the chain (#761). */
  models?: string[];
  /** `loop_cut`: length of the repeated passage and how many times it repeated (#766). */
  period?: number;
  repeats?: number;
}

export interface RequestTimeline {
  version: 1;
  events: RequestTimelineEvent[];
}

/** Provider-side timing of one attempt, filled by the provider client. */
export interface AttemptTiming {
  sentAtMs?: number;
  responseAtMs?: number;
  status?: number;
  firstChunkAtMs?: number;
  /**
   * First SSE data event of a streamed answer (#756): keep-alive comments
   * (`: OPENROUTER PROCESSING`) do not count. Unset for a JSON answer.
   */
  firstContentAtMs?: number;
  lastChunkAtMs?: number;
  chunks: number;
  bytes: number;
  /** The loop guard ended the stream here (#766). */
  loopCut?: { atMs: number; period: number; repeats: number };
}

/** A line that opens an SSE event with data (`data:` or `event:`). */
const SSE_EVENT_LINE = /(?:^|[\r\n])(?:data|event):/;
/** Past this many bytes without an SSE event line the body is not a stream. */
const FIRST_CONTENT_SCAN_BYTES = 65_536;

/**
 * Time to first token of one attempt (#756): from the provider request
 * leaving Thinker to its first SSE data event. Null for a JSON answer.
 */
export function attemptTtftMs(attempt: ProviderAttemptRef): number | null {
  const timing = attempt.timing;
  if (timing?.firstContentAtMs == null) return null;
  return Math.max(0, timing.firstContentAtMs - (timing.sentAtMs ?? attempt.startedAtMs));
}

/**
 * Wall-clock duration of one attempt: until its body ended when it was read
 * (a stream lasts until its last chunk), else until the attempt completed.
 */
export function attemptDurationMs(attempt: ProviderAttemptRef): number {
  const end = Math.max(attempt.completedAtMs ?? 0, attempt.timing?.lastChunkAtMs ?? 0);
  return Math.max(0, (end || Date.now()) - attempt.startedAtMs);
}

/** Marks the moment the provider request leaves (right before fetch). */
export function markProviderSent(attempt: ProviderAttemptRef | undefined): void {
  if (!attempt) return;
  attempt.timing = { sentAtMs: Date.now(), chunks: 0, bytes: 0 };
}

/**
 * Stamps the response-header time and wraps the body so its first and last
 * chunk times are recorded as whoever reads it (warmup, qualifiers, the
 * stream handler) pulls the bytes. Without an attempt it returns the response
 * untouched.
 */
export function timeProviderResponse(
  response: Response,
  attempt: ProviderAttemptRef | undefined,
): Response {
  if (!attempt) return response;
  const timing = (attempt.timing ??= { chunks: 0, bytes: 0 });
  timing.responseAtMs = Date.now();
  timing.status = response.status;
  if (!response.body) return response;
  // Only the head of the body is decoded, until its first SSE event line.
  let scanned = 0;
  let scanning = true;
  const decoder = new TextDecoder();
  const body = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        const now = Date.now();
        timing.firstChunkAtMs ??= now;
        if (scanning) {
          scanned += chunk.byteLength;
          if (SSE_EVENT_LINE.test(decoder.decode(chunk, { stream: true }))) {
            timing.firstContentAtMs = now;
            scanning = false;
          } else if (scanned >= FIRST_CONTENT_SCAN_BYTES) {
            scanning = false;
          }
        }
        timing.lastChunkAtMs = now;
        timing.chunks += 1;
        timing.bytes += chunk.byteLength;
        controller.enqueue(chunk);
      },
    }),
  );
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

export interface TimelineAttempt {
  ref: ProviderAttemptRef;
  start: ProviderAttemptStart;
}

export interface TimelineInput {
  receivedAtMs: number;
  attempts: TimelineAttempt[];
  responseStartedAtMs?: number;
  responseCompletedAtMs?: number;
  /**
   * Models a cost limit dropped before any attempt, leaving only zero-cost
   * routes (#761). Stamped at `receivedAtMs`: it is decided while routing.
   */
  limitSkippedModels?: string[];
}

/** Flattens the collected marks into time-ordered events. */
export function buildRequestTimeline(input: TimelineInput): RequestTimeline {
  const events: RequestTimelineEvent[] = [{ type: 'received', at: input.receivedAtMs }];
  if (input.limitSkippedModels?.length) {
    events.push({
      type: 'limit_restricted',
      at: input.receivedAtMs,
      models: input.limitSkippedModels,
    });
  }
  for (const { ref, start } of input.attempts) {
    const who = { attempt: ref.attemptNumber, provider: start.provider, model: start.model };
    if (start.providerCallStarted === false) {
      events.push({ type: 'provider_skipped', at: ref.startedAtMs, ...who });
      continue;
    }
    const timing = ref.timing;
    events.push({ type: 'provider_request', at: timing?.sentAtMs ?? ref.startedAtMs, ...who });
    if (timing?.responseAtMs != null) {
      events.push({
        type: 'provider_response',
        at: timing.responseAtMs,
        ...who,
        status: timing.status,
      });
    } else if (ref.completedAtMs != null) {
      // The fetch itself failed (network, timeout): no response ever arrived.
      events.push({ type: 'provider_error', at: ref.completedAtMs, ...who });
    }
    if (timing?.firstChunkAtMs != null) {
      events.push({ type: 'first_chunk', at: timing.firstChunkAtMs, ...who });
    }
    if (timing?.loopCut) {
      events.push({
        type: 'loop_cut',
        at: timing.loopCut.atMs,
        ...who,
        period: timing.loopCut.period,
        repeats: timing.loopCut.repeats,
      });
    }
    if (timing?.lastChunkAtMs != null) {
      events.push({
        type: 'last_chunk',
        at: timing.lastChunkAtMs,
        ...who,
        chunks: timing.chunks,
        bytes: timing.bytes,
      });
    }
  }
  if (input.responseStartedAtMs != null) {
    events.push({ type: 'response_started', at: input.responseStartedAtMs });
  }
  if (input.responseCompletedAtMs != null) {
    events.push({ type: 'response_completed', at: input.responseCompletedAtMs });
  }
  // Stable sort keeps the logical order of marks taken in the same millisecond.
  events.sort((a, b) => a.at - b.at);
  return { version: 1, events };
}
