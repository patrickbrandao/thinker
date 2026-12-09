/**
 * "Reconnect required": a subscription whose refresh credential the provider
 * refused for good (revoked, expired, signed out). Only a new login recovers
 * it, so the connection leaves rotation until then (#757).
 *
 * Provider refresh functions throw `OAuthReconnectRequiredError` when
 * `classifyRefreshFailure` says the refusal is definitive. The subscription
 * row lock (`ProviderService.withSubscriptionCredentialLock`) persists the
 * state on `tenant_providers.reconnect_required_at`; a new login clears it.
 * Network errors, 5xx and 429 are never definitive.
 */

/** Refresh-error codes that mean the refresh credential is dead. */
const DEFINITIVE_CODES = new Set([
  'invalid_grant',
  'invalid_token',
  'expired_token',
  // OpenAI (Codex) refresh errors (sub-openai, "Erros de refresh").
  'refresh_token_expired',
  'refresh_token_reused',
  'refresh_token_invalidated',
]);

/** AWS SSO-OIDC exception names (`__type`) mapped to their OAuth codes. */
const AWS_EXCEPTION_CODES: Record<string, string> = {
  InvalidGrantException: 'invalid_grant',
  ExpiredTokenException: 'expired_token',
  InvalidClientException: 'invalid_client',
  UnauthorizedClientException: 'unauthorized_client',
};

/** Longest reason code persisted on the row. */
const MAX_REASON_LENGTH = 64;

export class OAuthReconnectRequiredError extends Error {
  constructor(
    /** Short machine code: the provider's error code, or `http_<status>`. */
    readonly reason: string,
    message = `Subscription login ended (${reason}); reconnect it`,
  ) {
    super(message);
    this.name = 'OAuthReconnectRequiredError';
  }
}

export function isReconnectRequiredError(err: unknown): err is OAuthReconnectRequiredError {
  return err instanceof OAuthReconnectRequiredError;
}

export interface RefreshFailureOptions {
  /**
   * Extra codes that are definitive for this provider. Kiro's refresh carries
   * its own client registration, so `invalid_client` there means a new login.
   */
  extraCodes?: readonly string[];
  /** Any 4xx but 429 is definitive (MiniMax: "4xx = sessão perdida"). */
  anyClientError?: boolean;
}

/**
 * The OAuth error code of a token-endpoint error body: `error` (RFC 6749),
 * `error.code` (OpenAI), `code`, or an AWS `__type` exception name.
 */
export function refreshErrorCode(body: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as Record<string, unknown>;
  if (typeof obj.error === 'string') return obj.error;
  if (obj.error && typeof obj.error === 'object') {
    const code = (obj.error as Record<string, unknown>).code;
    if (typeof code === 'string') return code;
  }
  if (typeof obj.code === 'string') return obj.code;
  if (typeof obj.__type === 'string') {
    const name = obj.__type.split('#').pop() ?? '';
    return AWS_EXCEPTION_CODES[name] ?? name;
  }
  return null;
}

/**
 * Classify a failed refresh response. Returns the reason when the refresh
 * credential is dead for good, null when the failure may pass (5xx, 429,
 * other 4xx without a definitive code).
 */
export function classifyRefreshFailure(
  status: number,
  body: string,
  options: RefreshFailureOptions = {},
): string | null {
  if (status < 400 || status === 429 || status >= 500) return null;
  const code = refreshErrorCode(body)?.trim().toLowerCase() || null;
  if (code && (DEFINITIVE_CODES.has(code) || options.extraCodes?.includes(code))) {
    return code.slice(0, MAX_REASON_LENGTH);
  }
  // `invalid_client` is our client registration, not this login.
  if (status === 401 && code !== 'invalid_client')
    return code?.slice(0, MAX_REASON_LENGTH) ?? 'http_401';
  if (options.anyClientError) return (code ?? `http_${status}`).slice(0, MAX_REASON_LENGTH);
  return null;
}

/** Throw `OAuthReconnectRequiredError` when the refresh failure is definitive. */
export function throwIfReconnectRequired(
  provider: string,
  status: number,
  body: string,
  options?: RefreshFailureOptions,
): void {
  const reason = classifyRefreshFailure(status, body, options);
  if (reason) {
    throw new OAuthReconnectRequiredError(
      reason,
      `${provider} refused the refresh token (${reason}); reconnect the subscription`,
    );
  }
}
