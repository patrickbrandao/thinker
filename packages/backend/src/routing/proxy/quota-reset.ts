/**
 * Classifies an upstream error as "quota used up" (a plan window, a spend cap,
 * an empty balance) or as a short rate limit, per provider. Each provider says
 * it its own way, in the body, in the headers or only by status; the proxy
 * turns the signal into a cooldown that lasts until the stated reset, on the
 * right scope (one model, a family of models, or the whole connection).
 *
 * The same code can mean different things: `insufficient_quota` is an empty
 * balance at OpenAI and an exhausted Qwen Token Plan, but a ~1 min TPM limit
 * on the Qwen API. That is why the provider and auth type are inputs.
 *
 * Sources: the "Cotas, créditos e saldo" section of each dossier under
 * docs/externos/api/ and docs/externos/assinatura/.
 */

export type QuotaScope = 'model' | 'family' | 'connection';

export interface QuotaSignal {
  /** The quota or balance is used up (not a short burst limit). */
  exhausted: boolean;
  /** Milliseconds until the provider says the limit resets. */
  resetInMs?: number;
  /** What the limit covers. Absent means the single model. */
  scope?: QuotaScope;
  /** Family name when `scope` is `family` (see `quotaFamilyOf`). */
  family?: string;
  /** Short tag of the rule that matched, for logs. */
  reason?: string;
}

export interface QuotaProviderRef {
  provider: string;
  authType?: string;
}

type HeaderSource = Headers | Record<string, string | undefined> | null | undefined;
type Rec = Record<string, unknown>;

interface Ctx {
  provider: string;
  sub: boolean;
  status: number;
  headers: HeaderSource;
  text: string;
  body: Rec | null;
  /** `body.error` when it is an object; else the body itself. */
  error: Rec | null;
  /** Lowercased code, type and message of the error. */
  code: string;
  type: string;
  message: string;
  now: number;
}

const DAY_MS = 24 * 60 * 60_000;

/** Models the provider serves for free; the rest are the paid family. */
const FREE_MODEL_RE = /(?::|-)free$/i;

/**
 * The family a model belongs to, for limits shared by several models of a
 * connection: a gateway's balance covers every paid model and its free daily
 * allowance every free one.
 */
export function quotaFamilyOf(model: string): 'free' | 'paid' {
  return FREE_MODEL_RE.test(model.trim()) ? 'free' : 'paid';
}

function asRecord(value: unknown): Rec | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : null;
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
}

function positiveMs(ms: number): number | undefined {
  return Number.isFinite(ms) && ms > 0 ? ms : undefined;
}

export function headerValue(headers: HeaderSource, name: string): string | null {
  if (!headers) return null;
  if (typeof (headers as Headers).get === 'function') return (headers as Headers).get(name);
  const rec = headers as Record<string, string | undefined>;
  const direct = rec[name] ?? rec[name.toLowerCase()];
  if (direct !== undefined) return direct;
  const lower = name.toLowerCase();
  for (const key of Object.keys(rec)) {
    if (key.toLowerCase() === lower) return rec[key] ?? null;
  }
  return null;
}

/** Google `RetryInfo.retryDelay` (`"3600s"`, `"1.5s"`). */
function parseSecondsSuffix(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined;
  const match = /^(\d+(?:\.\d+)?)s$/.exec(value.trim());
  return match ? positiveMs(Number(match[1]) * 1000) : undefined;
}

/**
 * A Go-style duration (`2m59.56s`, `6m0s`, `7.66s`, `1h2m`, `120ms`) or a bare
 * number of seconds, in milliseconds.
 */
export function parseDurationMs(value: unknown): number | undefined {
  if (typeof value === 'number') return positiveMs(value * 1000);
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  if (!text) return undefined;
  if (/^\d+(?:\.\d+)?$/.test(text)) return positiveMs(Number(text) * 1000);
  const re = /(\d+(?:\.\d+)?)(ms|h|m|s|d)/g;
  let total = 0;
  let matched = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const n = Number(m[1]);
    total +=
      m[2] === 'ms'
        ? n
        : m[2] === 's'
          ? n * 1000
          : m[2] === 'm'
            ? n * 60_000
            : m[2] === 'h'
              ? n * 3_600_000
              : n * DAY_MS;
    matched += m[0].length;
  }
  return matched === text.length ? positiveMs(total) : undefined;
}

/**
 * An absolute instant from an epoch (seconds or milliseconds, told apart by
 * size) or an ISO string, as epoch milliseconds.
 */
export function parseInstantMs(value: unknown): number | undefined {
  if (typeof value === 'number' || (typeof value === 'string' && /^\d+(\.\d+)?$/.test(value))) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return undefined;
    return n < 1e11 ? n * 1000 : n;
  }
  if (typeof value === 'string' && value.trim()) {
    const t = Date.parse(value.trim());
    return Number.isNaN(t) ? undefined : t;
  }
  return undefined;
}

function untilInstant(value: unknown, now: number): number | undefined {
  const at = parseInstantMs(value);
  return at === undefined ? undefined : positiveMs(at - now);
}

/** Milliseconds until 00:00 UTC on the first day of next month. */
export function untilNextMonthUtc(now: number): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) - now;
}

/** Milliseconds until the next midnight in US Pacific time (Gemini API RPD). */
export function untilPacificMidnight(now: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(now));
  const num = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const elapsed = ((num('hour') % 24) * 3600 + num('minute') * 60 + num('second')) * 1000;
  return DAY_MS - elapsed - (now % 1000);
}

/** `YYYY-MM-DD HH:MM:SS` stated in China time (UTC+8): Z.ai, BytePlus. */
const CHINA_TIME_RE = /(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/;
function untilChinaTime(text: string, now: number): number | undefined {
  const match = CHINA_TIME_RE.exec(text);
  return match ? positiveMs(Date.parse(`${match[1]}T${match[2]}+08:00`) - now) : undefined;
}

/** An ISO-8601 instant with a zone, anywhere in a message. */
const ISO_IN_TEXT_RE = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})/;
function untilIsoInText(text: string, now: number): number | undefined {
  const match = ISO_IN_TEXT_RE.exec(text);
  return match ? untilInstant(match[0], now) : undefined;
}

const out = (
  reason: string,
  scope: QuotaScope,
  resetInMs?: number,
  family?: string,
): QuotaSignal => ({
  exhausted: true,
  ...(resetInMs !== undefined ? { resetInMs } : {}),
  scope,
  ...(family ? { family } : {}),
  reason,
});

/** A short limit with a provider-stated wait: not quota, but worth honoring. */
const brief = (reason: string, resetInMs?: number): QuotaSignal => ({
  exhausted: false,
  ...(resetInMs !== undefined ? { resetInMs } : {}),
  reason,
});

/* ── Per-provider rules ── */

function anthropicRule(c: Ctx): QuotaSignal | null {
  const details = asRecord(c.error?.details);
  const errorCode = str(details?.error_code).toLowerCase();
  if (c.sub) {
    // The unified headers are the only thing that tells an exhausted window
    // from a plain rate limit. `rejected` with overage allowed means the
    // request was accepted and paid with credits, so a 429 is the real stop.
    const status = headerValue(c.headers, 'anthropic-ratelimit-unified-status');
    if (c.status === 429 && status?.toLowerCase() === 'rejected') {
      const claim = (
        headerValue(c.headers, 'anthropic-ratelimit-unified-representative-claim') ?? ''
      ).toLowerCase();
      const abbrev =
        claim === 'five_hour'
          ? '5h'
          : claim === 'seven_day'
            ? '7d'
            : claim === 'seven_day_opus'
              ? '7d_oi'
              : claim;
      const reset =
        untilInstant(headerValue(c.headers, 'anthropic-ratelimit-unified-reset'), c.now) ??
        (abbrev
          ? untilInstant(
              headerValue(c.headers, `anthropic-ratelimit-unified-${abbrev}-reset`),
              c.now,
            )
          : undefined);
      // The 5 h and weekly windows cover the account; per-model weekly
      // windows (Opus, Sonnet, Fable) stop only that model.
      const wholeAccount = !claim || claim === 'five_hour' || claim === 'seven_day';
      return out('anthropic_unified_rejected', wholeAccount ? 'connection' : 'model', reset);
    }
    if (errorCode === 'credits_required') return out('anthropic_credits_required', 'model');
    return null;
  }
  if (
    errorCode === 'enforced_spend_limit_reached' ||
    errorCode === 'contract_spend_limit_reached'
  ) {
    return out(`anthropic_${errorCode}`, 'connection', untilNextMonthUtc(c.now));
  }
  if (/you have reached your specified .{0,40}usage limits/i.test(c.message)) {
    return out('anthropic_own_usage_limit', 'connection', untilIsoInText(c.message, c.now));
  }
  if (/credit balance is too low/i.test(c.message)) {
    return out('anthropic_balance', 'connection');
  }
  return null;
}

const OPENAI_MONTHLY_CODES = new Set([
  'organization_usage_limit_exceeded',
  'organization_spend_limit_exceeded',
  'project_spend_limit_exceeded',
  'api_key_spend_limit_exceeded',
]);
const CODEX_EXHAUSTED_TYPES = new Set(['usage_limit_reached', 'usage_not_included']);

function openaiRule(c: Ctx): QuotaSignal | null {
  const kind = CODEX_EXHAUSTED_TYPES.has(c.type) ? c.type : c.code;
  if (CODEX_EXHAUSTED_TYPES.has(kind)) {
    const resetInMs =
      positiveMs(Number(c.error?.resets_at) * 1000 - c.now) ??
      positiveMs(Number(c.error?.resets_in_seconds) * 1000);
    // `x-codex-active-limit` names the family that ran out. The main family
    // (`codex`) is the account's 5 h / weekly window; any other one belongs to
    // the model that was asked for.
    const active = (headerValue(c.headers, 'x-codex-active-limit') ?? '').trim().toLowerCase();
    const scope: QuotaScope = !active || active === 'codex' ? 'connection' : 'model';
    return out(`codex_${kind}`, scope, resetInMs);
  }
  if (OPENAI_MONTHLY_CODES.has(c.code) || OPENAI_MONTHLY_CODES.has(c.type)) {
    return out(`openai_${c.code || c.type}`, 'connection', untilNextMonthUtc(c.now));
  }
  if (
    c.code === 'credit_balance_exhausted' ||
    c.code === 'insufficient_quota' ||
    c.type === 'insufficient_quota'
  ) {
    return out('openai_balance', 'connection');
  }
  return null;
}

const GOOGLE_EXHAUSTED_REASONS = new Set(['QUOTA_EXHAUSTED', 'INSUFFICIENT_G1_CREDITS_BALANCE']);

function googleRule(c: Ctx): QuotaSignal | null {
  const error = c.error;
  if (!error) return null;
  const details = Array.isArray(error.details) ? error.details : [];
  let reason = '';
  let retryDelay: number | undefined;
  let resetAt: number | undefined;
  let perDay = false;
  let perMinute = false;
  for (const raw of details) {
    const detail = asRecord(raw);
    if (!detail) continue;
    const type = String(detail['@type'] ?? '');
    if (type.endsWith('google.rpc.ErrorInfo')) {
      reason = String(detail.reason ?? '');
      const metadata = asRecord(detail.metadata);
      resetAt =
        untilInstant(metadata?.quotaResetTimeStamp, c.now) ??
        parseDurationMs(metadata?.quotaResetDelay) ??
        resetAt;
    }
    if (type.endsWith('google.rpc.RetryInfo')) {
      retryDelay = parseSecondsSuffix(detail.retryDelay) ?? retryDelay;
    }
    if (type.endsWith('google.rpc.QuotaFailure') && Array.isArray(detail.violations)) {
      for (const v of detail.violations) {
        const id = str(asRecord(v)?.quotaId);
        if (/PerDay/i.test(id)) perDay = true;
        if (/PerMinute/i.test(id)) perMinute = true;
      }
    }
  }
  // Code Assist: the daily window of one model, or the Google One credits.
  // MODEL_CAPACITY_EXHAUSTED is server capacity, not quota: left to the
  // ordinary rate-limit path.
  if (GOOGLE_EXHAUSTED_REASONS.has(reason)) {
    return out(`google_${reason.toLowerCase()}`, 'model', resetAt ?? retryDelay);
  }
  if (c.sub) return null;
  if (/monthly spending cap/i.test(c.message)) {
    return out('gemini_spending_cap', 'connection', untilNextMonthUtc(c.now));
  }
  if (perDay) return out('gemini_per_day', 'model', untilPacificMidnight(c.now));
  if (c.status === 429 && (perMinute || retryDelay !== undefined)) {
    return brief('gemini_per_minute', retryDelay);
  }
  return null;
}

const COPILOT_WINDOW_CODES = new Set(['user_weekly_rate_limited', 'user_global_rate_limited']);
const COPILOT_BILLING_CODES = new Set([
  'quota_exceeded',
  'overage_limit_reached',
  'additional_spend_limit_reached',
  'billing_not_configured',
  'free_quota_exceeded',
]);

function copilotRule(c: Ctx): QuotaSignal | null {
  const code = [c.code, c.type].find((v) => COPILOT_WINDOW_CODES.has(v));
  // The reset is the Retry-After header, read by the caller with no 5 min cap.
  if (code) return out(`copilot_${code}`, 'connection');
  const billing = [c.code, c.type].find((v) => COPILOT_BILLING_CODES.has(v));
  if (billing) return out(`copilot_${billing}`, 'connection');
  return null;
}

function kiroRule(c: Ctx): QuotaSignal | null {
  const match = /MONTHLY_REQUEST_COUNT|OVERAGE_REQUEST_LIMIT_EXCEEDED/.exec(c.text);
  // Monthly credits come back at 00:00 UTC on day 1.
  return match
    ? out(`kiro_${match[0].toLowerCase()}`, 'connection', untilNextMonthUtc(c.now))
    : null;
}

function moonshotRule(c: Ctx): QuotaSignal | null {
  if (c.type === 'exceeded_current_quota_error' || c.code === 'exceeded_current_quota_error') {
    return out('moonshot_exceeded_current_quota', 'connection');
  }
  return null;
}

/** MiniMax: window used up (2056), quota and credits out (2067), empty balance (1008, 2053). */
const MINIMAX_EXHAUSTED_CODES = new Set([1008, 2053, 2056, 2067]);
const MINIMAX_SUFFIX_RE = /\((\d{4})\)\s*$/;

function minimaxRule(c: Ctx): QuotaSignal | null {
  const baseResp = asRecord(c.body?.base_resp);
  let code = Number(baseResp?.status_code);
  const message = c.message || str(baseResp?.status_msg);
  if (!MINIMAX_EXHAUSTED_CODES.has(code)) {
    // The Anthropic route carries the code as a "(NNNN)" suffix of the message.
    const suffix = MINIMAX_SUFFIX_RE.exec(message.trim());
    code = suffix ? Number(suffix[1]) : Number(c.error?.code ?? NaN);
  }
  if (!MINIMAX_EXHAUSTED_CODES.has(code)) {
    return c.type === 'insufficient_balance_error' ? out('minimax_balance', 'connection') : null;
  }
  // The 5 h window is per model (M4 only spends the weekly one); a balance
  // or credit stop covers the key.
  if (code === 2056) return out('minimax_2056', 'model', untilIsoInText(message, c.now));
  return out(`minimax_${code}`, 'connection');
}

function xiaomiRule(c: Ctx): QuotaSignal | null {
  // Same 429 as a rate limit; only the body tells the spent plan apart.
  if (/quota exhausted/i.test(c.message) || (c.sub && c.type === 'limitation')) {
    return out('mimo_quota_exhausted', 'connection');
  }
  return null;
}

function clinePassRule(c: Ctx): QuotaSignal | null {
  if (/clinepass limit/i.test(c.text)) return out('clinepass_limit', 'connection');
  if (/SPEND_LIMIT_EXCEEDED/.test(c.text)) {
    const resetsAt =
      c.error?.resets_at ?? asRecord(c.error?.details)?.resets_at ?? c.body?.resets_at;
    return out('cline_spend_limit', 'connection', untilInstant(resetsAt, c.now));
  }
  if (/insufficient_credits/i.test(c.text)) return out('cline_insufficient_credits', 'connection');
  return null;
}

function commandCodeRule(c: Ctx): QuotaSignal | null {
  const rateLimit = asRecord(c.error?.rateLimit);
  if (c.code === 'rate_limited' && rateLimit) {
    const reset = untilInstant(rateLimit.reset, c.now) ?? untilIsoInText(c.message, c.now);
    return out(
      `commandcode_${str(rateLimit.window) || 'window'}`,
      str(rateLimit.model) ? 'model' : 'connection',
      reset,
    );
  }
  if (
    /insufficient credits|PREMIUM_CREDITS_EXHAUSTED|USAGE_EXCEEDED/i.test(c.text) ||
    c.code === 'upgrade_required'
  ) {
    return out('commandcode_credits', 'family', undefined, 'paid');
  }
  return null;
}

function xaiRule(c: Ctx): QuotaSignal | null {
  if (/run out of credits|used all available credits|free-usage-exhausted/i.test(c.text)) {
    return out('xai_credits', 'connection');
  }
  return null;
}

function nousRule(c: Ctx): QuotaSignal | null {
  if (/usage_window_and_credits_exhausted/.test(c.text)) {
    return out('nous_window_and_credits', 'family', nousGaugeReset(c), 'paid');
  }
  if (/insufficient_credits_for_paid_model/.test(c.text)) {
    return out('nous_insufficient_credits', 'family', undefined, 'paid');
  }
  if (c.status === 401 && /out of funds/i.test(c.text))
    return out('nous_out_of_funds', 'family', undefined, 'paid');
  return null;
}

/** The reset of the fullest Nous window gauge (`x-nous-credits-window-gauges`). */
function nousGaugeReset(c: Ctx): number | undefined {
  const raw = headerValue(c.headers, 'x-nous-credits-window-gauges');
  if (!raw) return undefined;
  try {
    const gauges: unknown = JSON.parse(raw);
    if (!Array.isArray(gauges)) return undefined;
    let best: { used: number; reset?: number } | null = null;
    for (const g of gauges) {
      const gauge = asRecord(g);
      if (!gauge) continue;
      const used = Number(gauge.used_bp);
      if (!Number.isFinite(used) || used < 10_000) continue;
      const reset = untilInstant(gauge.resets_at_ms, c.now);
      // Several full gauges: the one that frees last decides.
      if (!best || (reset ?? 0) > (best.reset ?? 0)) best = { used, reset };
    }
    return best?.reset;
  } catch {
    return undefined;
  }
}

function byteplusRule(c: Ctx): QuotaSignal | null {
  if (/AccountOverdueError|OperationDenied\.ServiceOverdue/.test(c.text)) {
    return out('byteplus_overdue', 'connection');
  }
  if (/SetLimitExceeded/.test(c.text)) return out('byteplus_set_limit', 'model');
  if (/QuotaExceeded/.test(c.text)) {
    // "The request has exceeded the quota." is a full queue, not the plan.
    if (/request has exceeded the quota/i.test(c.message)) return null;
    return out('byteplus_quota_exceeded', 'connection', untilChinaTime(c.message, c.now));
  }
  return null;
}

function groqRule(c: Ctx): QuotaSignal | null {
  if (c.code === 'blocked_api_access' || /blocked_api_access/.test(c.text)) {
    return out('groq_spend_limit', 'connection', untilNextMonthUtc(c.now));
  }
  if (c.status !== 429) return null;
  const daily = /per day|\((?:RPD|TPD)\)/i.exec(c.message);
  if (!daily) return null;
  const tryAgain = /try again in ([0-9hms.]+)/i.exec(c.message);
  // x-ratelimit-reset-requests is always the daily request bucket.
  const reset =
    (tryAgain ? parseDurationMs(tryAgain[1].replace(/\.$/, '')) : undefined) ??
    (/RPD|requests per day/i.test(c.message)
      ? parseDurationMs(headerValue(c.headers, 'x-ratelimit-reset-requests'))
      : undefined);
  return out('groq_daily', 'model', reset);
}

function cerebrasRule(c: Ctx): QuotaSignal | null {
  if (c.status !== 429) return null;
  const remainingReq = headerValue(c.headers, 'x-ratelimit-remaining-requests-day');
  const remainingTok = headerValue(c.headers, 'x-ratelimit-remaining-tokens-day');
  const dayOut =
    (remainingReq !== null && Number(remainingReq) <= 0) ||
    (remainingTok !== null && Number(remainingTok) <= 0);
  if (!dayOut && !/per day|daily|_day\b|\((?:RPD|TPD)\)/i.test(c.text)) return null;
  const reset =
    parseDurationMs(headerValue(c.headers, 'x-ratelimit-reset-requests-day')) ??
    parseDurationMs(headerValue(c.headers, 'x-ratelimit-reset-tokens-day'));
  return out('cerebras_daily', 'model', reset);
}

const OPENROUTER_BUDGET_SOURCES = new Set([
  'openrouter_key_limit',
  'openrouter_guardrail_budget',
  'openrouter_workspace_budget',
]);

function openrouterRule(c: Ctx): QuotaSignal | null {
  const metadata = asRecord(c.error?.metadata);
  const source = str(metadata?.limit_source);
  if (OPENROUTER_BUDGET_SOURCES.has(source)) {
    return out(source, 'connection', untilInstant(metadata?.resets_at, c.now));
  }
  if (c.status === 402) {
    // A single request larger than the budget, or a full in-flight budget:
    // nothing is exhausted, the next request may pass.
    if (str(metadata?.reason) === 'weight_exceeds_budget') return brief('openrouter_weight');
    if (source === 'openrouter_in_flight_budget') return brief('openrouter_in_flight');
    // A negative balance takes the free models down too.
    return out('openrouter_credits', 'connection');
  }
  if (c.status === 429) {
    // Only OpenRouter's own limits (the free models) carry these headers.
    const reset = headerValue(c.headers, 'x-ratelimit-reset');
    const remaining = headerValue(c.headers, 'x-ratelimit-remaining');
    const resetInMs = untilInstant(reset, c.now);
    if (resetInMs !== undefined && (remaining === null || Number(remaining) <= 0)) {
      // The per-minute bucket resets in under a minute: a plain rate limit.
      return resetInMs > 2 * 60_000 || /free-models-per-day/i.test(c.text)
        ? out('openrouter_free_daily', 'family', resetInMs, 'free')
        : brief('openrouter_free_minute', resetInMs);
    }
    if (/free-models-per-day/i.test(c.text)) {
      return out('openrouter_free_daily', 'family', DAY_MS - (c.now % DAY_MS), 'free');
    }
  }
  return null;
}

function requestyRule(c: Ctx): QuotaSignal | null {
  if (c.status === 412 || /monthly spend limit/i.test(c.text)) {
    return out('requesty_monthly_limit', 'connection', untilNextMonthUtc(c.now));
  }
  return null;
}

function fireworksRule(c: Ctx): QuotaSignal | null {
  // 412 = suspended account (credits depleted or monthly spend limit).
  return c.status === 412 ? out('fireworks_suspended', 'connection') : null;
}

const FASTINO_CODES = new Set([
  'credit_ceiling_reached',
  'card_required',
  'out_of_credits',
  'funding_required',
  'spend_limit_reached',
  'billing_required',
]);

function pioneerRule(c: Ctx): QuotaSignal | null {
  const code = str(c.body?.code).toLowerCase() || c.code;
  return FASTINO_CODES.has(code) ? out(`fastino_${code}`, 'connection') : null;
}

function bedrockRule(c: Ctx): QuotaSignal | null {
  if (/too many tokens per day/i.test(c.text)) return out('bedrock_tokens_per_day', 'connection');
  if (/ServiceQuotaExceededException/.test(c.text)) return out('bedrock_service_quota', 'model');
  return null;
}

function mistralRule(c: Ctx): QuotaSignal | null {
  const code = Number(c.body?.code ?? c.error?.code ?? NaN);
  if (code >= 2300 && code <= 2399) return out(`mistral_${code}`, 'connection');
  if (code === 1300 && c.status === 429) {
    // The same code is the per-second limit and the monthly one; only a
    // spent monthly bucket in the headers tells the monthly one apart.
    const monthSpent = monthlyBucketSpent(c.headers);
    return monthSpent ? out('mistral_1300_monthly', 'connection', untilNextMonthUtc(c.now)) : null;
  }
  return null;
}

function monthlyBucketSpent(headers: HeaderSource): boolean {
  if (!headers) return false;
  const entries: Array<[string, string]> =
    typeof (headers as Headers).forEach === 'function'
      ? (() => {
          const list: Array<[string, string]> = [];
          (headers as Headers).forEach((value, key) => list.push([key, value]));
          return list;
        })()
      : Object.entries(headers as Record<string, string | undefined>).map(([k, v]) => [k, v ?? '']);
  return entries.some(
    ([key, value]) =>
      /^x-ratelimit-remaining-.*month/i.test(key) && value.trim() !== '' && Number(value) <= 0,
  );
}

const QWEN_BILLING_RE =
  /Arrearage|isv\.OUT_OF_SERVICE|PrepaidBillOverdue|PostpaidBillOverdue|CommodityNotPurchased/;

function qwenRule(c: Ctx): QuotaSignal | null {
  if (c.sub) {
    // Token Plan: the cycle's Credits are gone; back at the next cycle.
    if (c.code === 'insufficient_quota' || /token-plan quota has been exhausted/i.test(c.message)) {
      return out('qwen_token_plan_exhausted', 'connection');
    }
    return null;
  }
  if (QWEN_BILLING_RE.test(c.text)) return out('qwen_billing', 'connection');
  if (/FreeTierOnly|Free allocated quota exceeded/i.test(c.text)) {
    return out('qwen_free_tier', 'model');
  }
  // On the API these are per-minute limits that clear in about a minute.
  if (c.code === 'insufficient_quota' || /^throttling(\.|$)/.test(c.code)) {
    return c.status === 429 ? brief('qwen_tpm', 60_000) : null;
  }
  return null;
}

function opencodeRule(c: Ctx): QuotaSignal | null {
  const metadata = asRecord(c.error?.metadata) ?? asRecord(c.body?.metadata);
  const resetsAt = metadata?.resetsAt ?? c.error?.resetsAt ?? c.body?.resetsAt;
  const kind = `${c.type} ${c.code} ${str(c.error?.name)}`.toLowerCase();
  if (kind.includes('gousagelimiterror') || /GoUsageLimitError/.test(c.text)) {
    // One allowance for every paid model of the plan.
    return out('opencode_go_usage_limit', 'connection', untilInstant(resetsAt, c.now));
  }
  if (kind.includes('budgetlimiterror') || /BudgetLimitError/.test(c.text)) {
    const all = str(metadata?.coverage).toLowerCase() === 'all';
    return out(
      'opencode_budget_limit',
      all ? 'family' : 'model',
      untilInstant(resetsAt, c.now),
      all ? 'paid' : undefined,
    );
  }
  if (/FreeUsageLimitError/i.test(c.text)) return out('opencode_free_limit', 'model');
  if (
    c.status === 402 ||
    /CreditLimitExceeded|balance is empty|insufficient account funds/i.test(c.text)
  ) {
    return out('opencode_balance', 'family', undefined, 'paid');
  }
  return null;
}

/** GLM Coding Plan: no balance, 5 h / weekly / monthly windows used up, plan expired, fair-use block. */
const ZAI_EXHAUSTED_CODES = new Set([
  '1113',
  '1308',
  '1309',
  '1310',
  '1313',
  '1316',
  '1317',
  '1318',
  '1319',
  '1320',
  '1321',
]);

function zaiRule(c: Ctx): QuotaSignal | null {
  const code = c.error?.code === undefined ? '' : String(c.error.code);
  if (!ZAI_EXHAUSTED_CODES.has(code)) return null;
  return out(`zai_${code}`, 'connection', untilChinaTime(c.message, c.now));
}

function ollamaCloudRule(c: Ctx): QuotaSignal | null {
  if (
    /reached your (?:monthly|weekly|session) usage limit|usage credit balance is empty|auto reload payment failed/i.test(
      c.text,
    )
  ) {
    return out('ollama_cloud_limit', 'connection');
  }
  if (/not included in your free usage/i.test(c.text))
    return out('ollama_cloud_not_included', 'model');
  return null;
}

const RULES: Record<string, (c: Ctx) => QuotaSignal | null> = {
  anthropic: anthropicRule,
  openai: openaiRule,
  gemini: googleRule,
  vertex: googleRule,
  copilot: copilotRule,
  kiro: kiroRule,
  moonshot: moonshotRule,
  minimax: minimaxRule,
  xiaomi: xiaomiRule,
  'cline-pass': clinePassRule,
  commandcode: commandCodeRule,
  xai: xaiRule,
  nous: nousRule,
  byteplus: byteplusRule,
  groq: groqRule,
  cerebras: cerebrasRule,
  openrouter: openrouterRule,
  requesty: requestyRule,
  fireworks: fireworksRule,
  pioneer: pioneerRule,
  bedrock: bedrockRule,
  mistral: mistralRule,
  qwen: qwenRule,
  opencode: opencodeRule,
  'opencode-go': opencodeRule,
  zai: zaiRule,
  'ollama-cloud': ollamaCloudRule,
};

/** A 402 is a billing stop of the account, so it covers the connection. */
const BALANCE_ACCOUNT_SCOPE = new Set([
  'deepseek',
  'moonshot',
  'xiaomi',
  'atlascloud',
  'mistral',
  'huggingface',
  'edenai',
  'cerebras',
  'meta',
  'fireworks',
  'ollama-cloud',
  'copilot',
  'xai',
  'minimax',
  'pioneer',
  'requesty',
]);

/**
 * Errors that name an exhausted quota in words, whichever provider (custom
 * endpoints and gateways relaying another provider's error).
 */
const GENERIC_EXHAUSTED_RE =
  /freeusagelimiterror|gousagelimiterror|budgetlimiterror|creditlimitexceeded|insufficient_quota|credit_balance_exhausted|reached your (?:monthly|weekly|session) usage limit|balance is empty/i;

function buildContext(
  ref: QuotaProviderRef,
  status: number,
  headers: HeaderSource,
  bodyText: string,
  now: number,
): Ctx {
  let parsed: unknown = null;
  if (bodyText) {
    try {
      parsed = JSON.parse(bodyText);
    } catch {
      // Not JSON: only text patterns can match.
    }
  }
  const body = asRecord(Array.isArray(parsed) ? parsed[0] : parsed);
  const error = asRecord(body?.error) ?? body;
  const message =
    str(error?.message) ||
    (typeof body?.error === 'string' ? body.error : '') ||
    str(body?.message) ||
    str(body?.msg);
  return {
    provider: ref.provider.toLowerCase(),
    sub: ref.authType === 'subscription',
    status,
    headers,
    text: bodyText,
    body,
    error,
    code: str(error?.code).toLowerCase(),
    type: str(error?.type).toLowerCase(),
    message,
    now,
  };
}

/**
 * The quota signal of an upstream error response, or null when it reports
 * nothing more than an ordinary failure. `exhausted: false` with a
 * `resetInMs` is a short limit whose wait the provider stated.
 */
export function parseQuotaSignal(
  ref: QuotaProviderRef,
  status: number,
  headers: HeaderSource,
  bodyText: string,
  now = Date.now(),
): QuotaSignal | null {
  if (status < 400) return null;
  const ctx = buildContext(ref, status, headers, bodyText, now);
  const rule = RULES[ctx.provider];
  const own = rule ? rule(ctx) : null;
  if (own) return own;
  // The Qwen API reuses `insufficient_quota` for a per-minute limit, handled
  // by its rule above; the generic wording must not turn it into quota.
  if (ctx.provider === 'qwen' && !ctx.sub) {
    return status === 402 ? out('payment_required', 'connection') : null;
  }
  // Shapes other providers relay: Codex, Google, Z.ai, MiniMax.
  const relayed =
    (ctx.provider !== 'openai' ? openaiRelayed(ctx) : null) ??
    (ctx.provider !== 'gemini' && ctx.provider !== 'vertex' ? googleRelayed(ctx) : null) ??
    (ctx.provider !== 'zai' ? zaiRule(ctx) : null) ??
    (ctx.provider !== 'minimax' ? minimaxRelayed(ctx) : null);
  if (relayed) return { ...relayed, scope: 'model' };
  if (bodyText && GENERIC_EXHAUSTED_RE.test(bodyText)) {
    return out('generic_quota_wording', 'model');
  }
  if (status === 402) {
    return out(
      'payment_required',
      BALANCE_ACCOUNT_SCOPE.has(ctx.provider) ? 'connection' : 'model',
    );
  }
  return null;
}

function openaiRelayed(c: Ctx): QuotaSignal | null {
  const kind = CODEX_EXHAUSTED_TYPES.has(c.type) ? c.type : c.code;
  return CODEX_EXHAUSTED_TYPES.has(kind) ? openaiRule(c) : null;
}

function googleRelayed(c: Ctx): QuotaSignal | null {
  return googleRule({ ...c, sub: true });
}

function minimaxRelayed(c: Ctx): QuotaSignal | null {
  const code = Number(asRecord(c.body?.base_resp)?.status_code);
  return MINIMAX_EXHAUSTED_CODES.has(code) ? minimaxRule(c) : null;
}
