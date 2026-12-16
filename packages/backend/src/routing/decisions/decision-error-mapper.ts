import type { DecisionIngressDialect } from './decision-ir.types';

export interface PydanticValidationErrorItem {
  loc: Array<string | number>;
  msg: string;
  type: string;
  input?: unknown;
  ctx?: Record<string, unknown>;
}

export interface DecisionHttpErrorOptions {
  status: number;
  detail: string | PydanticValidationErrorItem[] | Record<string, unknown>;
  code?: string;
  param?: string | null;
  retryAfterSec?: number;
  retryAfterMs?: number;
  isCapacityError?: boolean;
  noFallback?: boolean;
  noCooldown?: boolean;
  noRetry?: boolean;
  thinkerReason?: string;
}

export class DecisionHttpError extends Error {
  readonly status: number;
  readonly detail: string | PydanticValidationErrorItem[] | Record<string, unknown>;
  readonly code?: string;
  readonly param?: string | null;
  readonly retryAfterSec?: number;
  readonly retryAfterMs?: number;
  readonly isCapacityError: boolean;
  readonly noFallback: boolean;
  readonly noCooldown: boolean;
  readonly noRetry: boolean;
  readonly thinkerReason?: string;

  constructor(options: DecisionHttpErrorOptions) {
    const message =
      typeof options.detail === 'string'
        ? options.detail
        : Array.isArray(options.detail)
          ? options.detail.map((d) => `${d.loc.join('.')}: ${d.msg}`).join('; ')
          : JSON.stringify(options.detail);
    super(message);
    this.name = 'DecisionHttpError';
    this.status = options.status;
    this.detail = options.detail;
    this.code = options.code;
    this.param = options.param;
    this.retryAfterSec = options.retryAfterSec;
    this.retryAfterMs = options.retryAfterMs;
    this.isCapacityError = options.isCapacityError ?? false;
    this.noFallback = options.noFallback ?? false;
    this.noCooldown = options.noCooldown ?? false;
    this.noRetry = options.noRetry ?? false;
    this.thinkerReason = options.thinkerReason;
  }
}

export interface ClassifiedUpstreamDecisionError {
  httpStatus: number;
  message: string;
  code?: string;
  retryable: boolean;
  triggerFallback: boolean;
  triggerCooldown: boolean;
  rotateKey: boolean;
  invalidateCatalog: boolean;
  isCapacityError: boolean;
  retryAfterMs?: number;
}

/**
 * Extract a human-readable error message from heterogeneous upstream error
 * bodies: TypeSafe `{"detail"}`, OpenAI `{"error":{...}}`, Anthropic
 * `{"type":"error","error":{...}}`, Ollama `{"error":"text"}`, Kilo
 * `{message, error_type}`, OpenCode variants, or plain text/HTML.
 */
export function extractDecisionUpstreamErrorMessage(rawBody: string): {
  message: string;
  code?: string;
} {
  const trimmed = rawBody.trim();
  if (!trimmed) return { message: 'Empty upstream error response' };
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (typeof parsed.detail === 'string') {
      return { message: parsed.detail };
    }
    if (Array.isArray(parsed.detail)) {
      const msg = parsed.detail
        .map((item) => {
          const obj = item as { loc?: unknown[]; msg?: unknown };
          const loc = Array.isArray(obj.loc) ? obj.loc.join('.') : '';
          return loc ? `${loc}: ${String(obj.msg ?? '')}` : String(obj.msg ?? '');
        })
        .filter(Boolean)
        .join('; ');
      return { message: msg || 'Validation error', code: 'validation_error' };
    }
    if (parsed.detail && typeof parsed.detail === 'object') {
      const d = parsed.detail as Record<string, unknown>;
      return {
        message: String(d.message ?? JSON.stringify(d)),
        code: typeof d.code === 'string' ? d.code : undefined,
      };
    }
    if (typeof parsed.error === 'string') {
      return { message: parsed.error };
    }
    if (parsed.error && typeof parsed.error === 'object') {
      const e = parsed.error as Record<string, unknown>;
      return {
        message: String(e.message ?? e.type ?? JSON.stringify(e)),
        code: typeof e.code === 'string' ? e.code : typeof e.type === 'string' ? e.type : undefined,
      };
    }
    if (typeof parsed.message === 'string') {
      return {
        message: parsed.message,
        code: typeof parsed.error_type === 'string' ? parsed.error_type : undefined,
      };
    }
  } catch {
    // Plain text or HTML (e.g. 404 page not found)
  }
  return { message: trimmed.slice(0, 500) };
}

/**
 * Detect AWS Bedrock Runtime returning HTTP 200 with `UnknownOperationException`
 * in its body, which is a capacity/unsupported-route error — never a success.
 */
export function isBedrockUnknownOperationBody(rawBody: string): boolean {
  return /UnknownOperationException/i.test(rawBody);
}

/** Parse `retry-after-ms` or `retry-after` (seconds or HTTP-date), capped at 60 s. */
export function parseDecisionRetryAfterMs(
  headers: Record<string, string | string[] | undefined> | Headers,
): number | undefined {
  const get = (name: string): string | undefined => {
    if (typeof (headers as Headers).get === 'function') {
      return (headers as Headers).get(name) ?? undefined;
    }
    const rec = headers as Record<string, string | string[] | undefined>;
    const val = rec[name] ?? rec[name.toLowerCase()];
    return Array.isArray(val) ? val[0] : val;
  };

  const msRaw = get('retry-after-ms');
  if (msRaw) {
    const ms = Number(msRaw);
    if (Number.isFinite(ms) && ms > 0) return Math.min(60_000, Math.round(ms));
  }
  const secRaw = get('retry-after');
  if (secRaw) {
    const sec = Number(secRaw);
    if (Number.isFinite(sec) && sec > 0) return Math.min(60_000, Math.round(sec * 1000));
    const dateMs = Date.parse(secRaw);
    if (Number.isFinite(dateMs)) {
      const diff = dateMs - Date.now();
      if (diff > 0) return Math.min(60_000, Math.round(diff));
    }
  }
  return undefined;
}

/**
 * Classify an upstream decision HTTP failure according to Thinker's normative rules:
 * - 400 / 422 validation errors NEVER trigger fallback or cooldown.
 * - 404 of a non-existent route (including plain text / HTML) is a capacity error without retry/cooldown.
 * - 501 ("not a decision model") maps to 400 + catalog invalidation.
 * - 429 / 529 (TypeSafe), 425 / 429 / 503 (Pioneer), 504 (LM Studio 30s timeout) are retryable.
 * - Key rotation on 401 and per-key 429; keep key on 529.
 */
export function classifyUpstreamDecisionError(
  provider: string,
  status: number,
  rawBody: string,
  headers?: Record<string, string | string[] | undefined> | Headers,
): ClassifiedUpstreamDecisionError {
  const { message, code } = extractDecisionUpstreamErrorMessage(rawBody);
  const retryAfterMs = headers ? parseDecisionRetryAfterMs(headers) : undefined;
  const lowerProvider = provider.toLowerCase();
  const lowerMsg = message.toLowerCase();

  // Bedrock Runtime HTTP 200 UnknownOperationException
  if (status === 200 && isBedrockUnknownOperationBody(rawBody)) {
    return {
      httpStatus: 400,
      message: 'Upstream does not support decision operations (UnknownOperationException).',
      code: 'unsupported_operation',
      retryable: false,
      triggerFallback: false,
      triggerCooldown: false,
      rotateKey: false,
      invalidateCatalog: false,
      isCapacityError: true,
    };
  }

  // llama.cpp / LM Studio 501 ("not a decision model") or Ollama legacy 400 ("ollama pull")
  if (
    status === 501 ||
    lowerMsg.includes('not a decision model') ||
    lowerMsg.includes('ollama pull')
  ) {
    return {
      httpStatus: 400,
      message: lowerMsg.includes('ollama pull')
        ? 'Local Ollama model uses a legacy GGUF format; run `ollama pull` to update it.'
        : 'model is not a decision model',
      code: 'not_a_decision_model',
      retryable: false,
      triggerFallback: false,
      triggerCooldown: false,
      rotateKey: false,
      invalidateCatalog: true,
      isCapacityError: true,
    };
  }

  // Input too large: llama.cpp 400 "too large to process" / Ollama 413 "exceed 64 KiB"
  if (
    (status === 400 && lowerMsg.includes('too large to process')) ||
    (status === 413 && (lowerProvider === 'ollama' || lowerMsg.includes('64 kib')))
  ) {
    return {
      httpStatus: 400,
      message,
      code: 'max_tokens_exceeded',
      retryable: false,
      triggerFallback: false,
      triggerCooldown: false,
      rotateKey: false,
      invalidateCatalog: false,
      isCapacityError: false,
    };
  }

  // 400 / 422 validation errors NEVER trigger fallback or cooldown
  if (status === 400 || status === 422) {
    return {
      httpStatus: status,
      message,
      code,
      retryable: false,
      triggerFallback: false,
      triggerCooldown: false,
      rotateKey: false,
      invalidateCatalog: false,
      isCapacityError: false,
    };
  }

  // 404 route/model not found (including plain text / HTML) is a capacity error without retry/cooldown
  if (status === 404) {
    return {
      httpStatus: 404,
      message,
      code: code ?? 'not_found',
      retryable: false,
      triggerFallback: true,
      triggerCooldown: false,
      rotateKey: false,
      invalidateCatalog: false,
      isCapacityError: true,
    };
  }

  // 401 / 403 auth / permission
  if (status === 401) {
    return {
      httpStatus: 401,
      message,
      code: code ?? 'authentication_error',
      retryable: false,
      triggerFallback: true,
      triggerCooldown: true,
      rotateKey: true,
      invalidateCatalog: false,
      isCapacityError: false,
    };
  }
  if (status === 403) {
    return {
      httpStatus: 403,
      message,
      code: code ?? 'permission_denied',
      retryable: false,
      triggerFallback: true,
      triggerCooldown: false,
      rotateKey: false,
      invalidateCatalog: false,
      isCapacityError: false,
    };
  }

  // 429 rate limit
  if (status === 429) {
    return {
      httpStatus: 429,
      message,
      code: code ?? 'rate_limit_exceeded',
      retryable: true,
      triggerFallback: true,
      triggerCooldown: true,
      rotateKey: true,
      invalidateCatalog: false,
      isCapacityError: false,
      retryAfterMs,
    };
  }

  // 529 overloaded (TypeSafe) — keep key, retryable
  if (status === 529) {
    return {
      httpStatus: 529,
      message,
      code: code ?? 'overloaded',
      retryable: true,
      triggerFallback: true,
      triggerCooldown: false,
      rotateKey: false,
      invalidateCatalog: false,
      isCapacityError: false,
      retryAfterMs,
    };
  }

  // Pioneer / Fastino 425 (Too Early / cold load)
  if (status === 425 && lowerProvider === 'pioneer') {
    return {
      httpStatus: 529,
      message,
      code: code ?? 'overloaded',
      retryable: true,
      triggerFallback: true,
      triggerCooldown: false,
      rotateKey: false,
      invalidateCatalog: false,
      isCapacityError: false,
      retryAfterMs,
    };
  }

  // 503 / 504 / 5xx server or transport errors
  const isOverload = status === 503;
  return {
    httpStatus: isOverload ? 529 : status >= 500 ? status : 502,
    message,
    code: code ?? (status === 504 ? 'timeout' : 'upstream_error'),
    retryable:
      status === 408 || status === 500 || status === 502 || status === 503 || status === 504,
    triggerFallback: true,
    triggerCooldown: status >= 500 && status !== 503 && status !== 504,
    rotateKey: false,
    invalidateCatalog: false,
    isCapacityError: false,
    retryAfterMs,
  };
}

/**
 * Format an error payload and HTTP status according to the ingress dialect.
 * On `/v1/systemone`, HTTP 503 is ALWAYS mapped to 529 (never 503).
 */
export function formatDecisionErrorResponse(
  dialect: DecisionIngressDialect,
  err: DecisionHttpError,
): { status: number; body: Record<string, unknown>; headers: Record<string, string> } {
  let status = err.status;
  if (dialect === 'systemone' && status === 503) {
    status = 529;
  }

  const headers: Record<string, string> = {};
  if (status === 429 || status === 529) {
    const ms =
      err.retryAfterMs !== undefined
        ? Math.min(60_000, Math.max(100, Math.round(err.retryAfterMs)))
        : err.retryAfterSec !== undefined
          ? Math.min(60_000, Math.max(100, Math.round(err.retryAfterSec * 1000)))
          : undefined;
    if (ms !== undefined) {
      headers['retry-after-ms'] = String(ms);
      headers['retry-after'] = String(Math.min(60, Math.max(1, Math.ceil(ms / 1000))));
    }
  }

  if (dialect === 'systemone') {
    const detail =
      typeof err.detail === 'string' &&
      (err.code === 'max_tokens_exceeded' || err.code === 'provider_proxy_failed')
        ? { code: err.code, message: err.detail }
        : err.detail;
    return { status, body: { detail }, headers };
  }

  // OpenAI Decisions / Vercel Evaluate error envelope
  const message =
    typeof err.detail === 'string'
      ? err.detail
      : Array.isArray(err.detail)
        ? err.detail.map((d) => `${d.loc.join('.')}: ${d.msg}`).join('; ')
        : JSON.stringify(err.detail);
  const errorType =
    err.code === 'provider_proxy_failed'
      ? 'provider_proxy_failed'
      : status === 401
        ? 'authentication_error'
        : status === 403
          ? 'permission_error'
          : status === 404
            ? 'not_found_error'
            : status === 429
              ? 'rate_limit_error'
              : status >= 500
                ? 'server_error'
                : 'invalid_request_error';

  return {
    status: status === 529 ? 503 : status,
    body: {
      error: {
        message,
        type: errorType,
        param: err.param ?? null,
        code: err.code ?? null,
      },
    },
    headers,
  };
}
