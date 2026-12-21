import { headerValue, parseDurationMs, parseInstantMs } from './quota-reset';

/**
 * Same-route retry of a transient upstream failure (report from NOC Norte,
 * P4; #764). The administrator picks between going straight to the fallback
 * and waiting to repeat the same route first. Env (the defaults; the
 * instance setting `upstream_retry` edited in the dashboard overrides each
 * field it sets, and a connection may override the mode):
 * - THINKER_UPSTREAM_RETRY_MODE: `off` (straight to the fallback) |
 *   `last-route` (default: only when the chain has no other route left) |
 *   `always` (repeat the same route before any fallback);
 * - THINKER_UPSTREAM_RETRIES: 0 to 5 (default 1);
 * - THINKER_UPSTREAM_RETRY_DELAY_MS: 0 to 60000 (default 1000), the base of
 *   the exponential backoff with jitter used when the provider states no wait;
 * - THINKER_UPSTREAM_RETRY_STATUSES: CSV of 4xx/5xx (default 500,502,503; a
 *   504 timeout is left out on purpose, a repeat doubles the wait; 429 is
 *   opt-in);
 * - THINKER_UPSTREAM_RETRY_MAX_WAIT_MS: 0 to 60000 (default 5000), the most a
 *   provider-stated wait (Retry-After or a known reset header) is honored;
 *   a longer one goes to the fallback instead.
 */

export const UPSTREAM_RETRY_MODES = ['off', 'last-route', 'always'] as const;
export type UpstreamRetryMode = (typeof UPSTREAM_RETRY_MODES)[number];

export interface UpstreamRetryPolicy {
  mode: UpstreamRetryMode;
  retries: number;
  delayMs: number;
  statuses: ReadonlySet<number>;
  maxWaitMs: number;
}

/** The dashboard's stored override; each absent field follows the env. */
export interface UpstreamRetrySettings {
  mode?: UpstreamRetryMode;
  retries?: number;
  delay_ms?: number;
  statuses?: number[];
  max_wait_ms?: number;
}

export const UPSTREAM_RETRY_LIMITS = {
  retries: { min: 0, max: 5 },
  delayMs: { min: 0, max: 60_000 },
  maxWaitMs: { min: 0, max: 60_000 },
} as const;

const DEFAULT_STATUSES = '500,502,503';
/** Backoff never waits longer than this, whatever the attempt number. */
const BACKOFF_CEILING_MS = 60_000;

function boundedInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  const value = (raw ?? '').trim();
  if (!/^\d+$/.test(value)) return fallback;
  const n = Number(value);
  return n >= min && n <= max ? n : fallback;
}

function isRetryMode(value: unknown): value is UpstreamRetryMode {
  return typeof value === 'string' && (UPSTREAM_RETRY_MODES as readonly string[]).includes(value);
}

function isRetryStatus(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 400 && n <= 599;
}

function intIn(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

export function parseUpstreamRetryPolicy(
  env: NodeJS.ProcessEnv = process.env,
): UpstreamRetryPolicy {
  const rawMode = (env.THINKER_UPSTREAM_RETRY_MODE ?? '').trim().toLowerCase();
  const mode: UpstreamRetryMode = /^(0|false|off|no)$/.test(rawMode)
    ? 'off'
    : rawMode === 'always'
      ? 'always'
      : 'last-route';
  const rawStatuses = (env.THINKER_UPSTREAM_RETRY_STATUSES ?? '').trim();
  const statuses = new Set(
    (rawStatuses || DEFAULT_STATUSES)
      .split(',')
      .map((s) => Number(s.trim()))
      .filter(isRetryStatus),
  );
  const { retries, delayMs, maxWaitMs } = UPSTREAM_RETRY_LIMITS;
  return {
    mode,
    retries: boundedInt(env.THINKER_UPSTREAM_RETRIES, 1, retries.min, retries.max),
    delayMs: boundedInt(env.THINKER_UPSTREAM_RETRY_DELAY_MS, 1000, delayMs.min, delayMs.max),
    statuses,
    maxWaitMs: boundedInt(
      env.THINKER_UPSTREAM_RETRY_MAX_WAIT_MS,
      5000,
      maxWaitMs.min,
      maxWaitMs.max,
    ),
  };
}

/**
 * Validates a stored or submitted override. Returns the clean value, or a
 * message naming the first bad field. Unknown fields are refused.
 */
export function validateUpstreamRetrySettings(
  input: unknown,
): { ok: true; value: UpstreamRetrySettings } | { ok: false; error: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'upstream retry settings must be an object' };
  }
  const raw = input as Record<string, unknown>;
  const value: UpstreamRetrySettings = {};
  for (const key of Object.keys(raw)) {
    const v = raw[key];
    if (v === undefined || v === null) continue;
    switch (key) {
      case 'mode':
        if (!isRetryMode(v))
          return { ok: false, error: `mode must be one of ${UPSTREAM_RETRY_MODES.join(', ')}` };
        value.mode = v;
        break;
      case 'retries':
        if (!intIn(v, UPSTREAM_RETRY_LIMITS.retries.min, UPSTREAM_RETRY_LIMITS.retries.max)) {
          return { ok: false, error: 'retries must be an integer from 0 to 5' };
        }
        value.retries = v;
        break;
      case 'delay_ms':
        if (!intIn(v, UPSTREAM_RETRY_LIMITS.delayMs.min, UPSTREAM_RETRY_LIMITS.delayMs.max)) {
          return { ok: false, error: 'delay_ms must be an integer from 0 to 60000' };
        }
        value.delay_ms = v;
        break;
      case 'max_wait_ms':
        if (!intIn(v, UPSTREAM_RETRY_LIMITS.maxWaitMs.min, UPSTREAM_RETRY_LIMITS.maxWaitMs.max)) {
          return { ok: false, error: 'max_wait_ms must be an integer from 0 to 60000' };
        }
        value.max_wait_ms = v;
        break;
      case 'statuses':
        if (!Array.isArray(v) || !v.every(isRetryStatus)) {
          return { ok: false, error: 'statuses must be a list of HTTP statuses from 400 to 599' };
        }
        value.statuses = [...new Set(v)].sort((a, b) => a - b);
        break;
      default:
        return { ok: false, error: `unknown field ${key}` };
    }
  }
  return { ok: true, value };
}

/**
 * The policy one hop runs under: the env defaults, then the instance
 * override, then the connection's own mode.
 */
export function resolveUpstreamRetryPolicy(
  base: UpstreamRetryPolicy,
  settings?: UpstreamRetrySettings | null,
  connectionMode?: string | null,
): UpstreamRetryPolicy {
  const s = settings ?? {};
  return {
    mode: isRetryMode(connectionMode) ? connectionMode : (s.mode ?? base.mode),
    retries: s.retries ?? base.retries,
    delayMs: s.delay_ms ?? base.delayMs,
    statuses: s.statuses ? new Set(s.statuses) : base.statuses,
    maxWaitMs: s.max_wait_ms ?? base.maxWaitMs,
  };
}

/** The plain JSON view of a policy (dashboard and API). */
export function upstreamRetryPolicyView(policy: UpstreamRetryPolicy) {
  return {
    mode: policy.mode,
    retries: policy.retries,
    delay_ms: policy.delayMs,
    statuses: [...policy.statuses].sort((a, b) => a - b),
    max_wait_ms: policy.maxWaitMs,
  };
}

/**
 * Wait the provider stated, in milliseconds: `retry-after-ms`, then
 * `Retry-After` (seconds or an HTTP date), then, on a 429, the known reset
 * headers (OpenAI `x-ratelimit-reset-requests|tokens` durations, Anthropic
 * `anthropic-ratelimit-*-reset` instants, `x-ratelimit-reset` epoch or
 * seconds). A date in the past counts as no wait (0). Undefined when the
 * response states nothing.
 */
export function statedRetryWaitMs(
  status: number,
  headers: Headers | Record<string, string | undefined> | null | undefined,
  now = Date.now(),
): number | undefined {
  const ms = headerValue(headers, 'retry-after-ms');
  if (ms !== null && /^\d+(?:\.\d+)?$/.test(ms.trim())) return Math.ceil(Number(ms.trim()));
  const retryAfter = headerValue(headers, 'retry-after')?.trim();
  if (retryAfter) {
    if (/^\d+(?:\.\d+)?$/.test(retryAfter)) return Math.ceil(Number(retryAfter) * 1000);
    const at = Date.parse(retryAfter);
    if (!Number.isNaN(at)) return Math.max(0, at - now);
  }
  if (status !== 429) return undefined;
  const waits: number[] = [];
  for (const name of ['x-ratelimit-reset-requests', 'x-ratelimit-reset-tokens']) {
    const d = parseDurationMs(headerValue(headers, name));
    if (d !== undefined) waits.push(d);
  }
  for (const name of [
    'anthropic-ratelimit-requests-reset',
    'anthropic-ratelimit-tokens-reset',
    'anthropic-ratelimit-input-tokens-reset',
    'anthropic-ratelimit-output-tokens-reset',
  ]) {
    const raw = headerValue(headers, name);
    const at = raw && !/^\d+(?:\.\d+)?$/.test(raw.trim()) ? parseInstantMs(raw) : undefined;
    if (at !== undefined) waits.push(Math.max(0, at - now));
  }
  const reset = headerValue(headers, 'x-ratelimit-reset')?.trim();
  if (reset && /^\d+(?:\.\d+)?$/.test(reset)) {
    const n = Number(reset);
    // An epoch (seconds or ms) is far larger than any sensible delta.
    waits.push(n > 1e9 ? Math.max(0, (parseInstantMs(reset) ?? now) - now) : Math.ceil(n * 1000));
  }
  // Only the limit that ran out matters, but the headers do not say which:
  // the longest one is the safe reading.
  return waits.length > 0 ? Math.max(...waits) : undefined;
}

/**
 * Exponential backoff with jitter for retry number `attempt` (1-based):
 * half of `base * 2^(attempt-1)` fixed plus up to the other half at random.
 */
export function backoffWithJitterMs(
  delayMs: number,
  attempt: number,
  random: () => number = Math.random,
): number {
  if (delayMs <= 0) return 0;
  const exp = Math.min(delayMs * 2 ** Math.max(0, attempt - 1), BACKOFF_CEILING_MS);
  const half = exp / 2;
  return Math.round(half + random() * half);
}

export interface RetryWaitInput {
  status: number;
  headers: Headers | Record<string, string | undefined> | null | undefined;
  /** The response is an exhausted quota or balance (parseQuotaSignal). */
  quotaExhausted?: boolean;
  /** The reset that quota signal stated, when any. */
  quotaResetMs?: number;
}

export type RetryWait =
  | { retry: true; waitMs: number; source: 'stated' | 'backoff' }
  | { retry: false; reason: 'wait-too-long' | 'quota-exhausted' };

/**
 * How long to wait before repeating the same route, or why not to. A stated
 * wait within `maxWaitMs` is honored as is; a longer one sends the request
 * to the fallback. An exhausted quota repeats only when it resets in time.
 * Without a stated wait, exponential backoff with jitter.
 */
export function planRetryWait(
  input: RetryWaitInput,
  attempt: number,
  policy: Pick<UpstreamRetryPolicy, 'delayMs' | 'maxWaitMs'>,
  now = Date.now(),
  random: () => number = Math.random,
): RetryWait {
  const stated = statedRetryWaitMs(input.status, input.headers, now) ?? input.quotaResetMs;
  if (input.quotaExhausted && stated === undefined) {
    return { retry: false, reason: 'quota-exhausted' };
  }
  if (stated !== undefined) {
    return stated <= policy.maxWaitMs
      ? { retry: true, waitMs: stated, source: 'stated' }
      : { retry: false, reason: 'wait-too-long' };
  }
  return {
    retry: true,
    waitMs: backoffWithJitterMs(policy.delayMs, attempt, random),
    source: 'backoff',
  };
}

/** Wait `ms`, or less if the client hangs up. False when aborted. */
export function waitUnlessAborted(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  if (ms <= 0) return Promise.resolve(true);
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
