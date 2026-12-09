import type { QuotaReading } from '../quota-snapshot';

/** What an adapter knows about the connection it polls. */
export interface QuotaPollConnection {
  provider: string;
  authType: string;
  region?: string | null;
  /** The secret the connection sends on inference (API key or OAuth access token). */
  secret: string;
  /** The provider's default inference URL for this connection (never an override). */
  inferenceUrl?: string | null;
  /** True when the stored credential is an OAuth login (`secret` is its access token). */
  oauth?: boolean;
  /**
   * What an OAuth login carries besides the token: `resource` is the blob's
   * `u` field (project id, resource URL or organization id, per provider);
   * `orgId` is the same value for logins where it names an organization.
   */
  account?: { resource?: string; orgId?: string };
  /**
   * The connection's optional admin key (OpenAI Admin API), decrypted. Only
   * adapters with `usesAdminKey` read it.
   */
  adminKey?: string;
  /** Headers the inference client of this provider sends (client identity). */
  identityHeaders?: Record<string, string>;
}

export interface QuotaPollRequest {
  url: string;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
}

export interface QuotaPollResponse {
  status: number;
  /** Parsed JSON body, or null when it is not JSON. */
  json: unknown;
  text: string;
  headers: Headers;
}

export type QuotaPollHttp = (request: QuotaPollRequest) => Promise<QuotaPollResponse>;

export interface QuotaPollResult {
  /** `unavailable`: the credential cannot read it (no permission, wrong plan). */
  status: 'ok' | 'unavailable' | 'error';
  reading?: QuotaReading;
  message?: string;
  /** A 429 from the usage endpoint: wait at least this long. */
  retryAfterMs?: number;
}

export interface QuotaPollAdapter {
  /** Stable id, `<provider>` or `<provider>:<authType>`. */
  id: string;
  /** Documented by the provider (phase 2) or read from its official client (phase 3). */
  documented: boolean;
  /** Shortest gap between two polls of one connection. */
  minIntervalMs: number;
  /**
   * The reading is the whole picture of the account: when it shows quota
   * available, connection-wide cooldowns can be released early.
   */
  authoritative?: boolean;
  /**
   * Reads with the connection's admin key: it goes only to the provider's
   * built-in host, never to an overridden inference URL.
   */
  usesAdminKey?: boolean;
  supports(
    conn: Pick<QuotaPollConnection, 'provider' | 'authType' | 'secret' | 'adminKey'>,
  ): boolean;
  poll(conn: QuotaPollConnection, http: QuotaPollHttp, now: number): Promise<QuotaPollResult>;
}

/* ── Tolerant readers shared by the adapters ── */

export type Rec = Record<string, unknown>;

export function rec(value: unknown): Rec | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : null;
}

/** A finite number from a number or a decimal string. */
export function numberOf(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

export function stringOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

/** An ISO instant from an epoch (s or ms), an ISO string, or `YYYY-MM-DD HH:mm:ss` in `zone`. */
export function instantOf(value: unknown, zone = 'Z'): string | undefined {
  if (typeof value === 'number' || (typeof value === 'string' && /^\d+(\.\d+)?$/.test(value))) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return undefined;
    return new Date(n < 1e11 ? n * 1000 : n).toISOString();
  }
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const text = value.trim();
  const plain = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/.exec(text);
  const t = Date.parse(plain ? `${plain[1]}T${plain[2]}${zone}` : text);
  return Number.isNaN(t) ? undefined : new Date(t).toISOString();
}

export function originOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/** The outcome for a usage endpoint that did not answer 200. */
export function failure(response: QuotaPollResponse): QuotaPollResult {
  if ([401, 403, 404, 405].includes(response.status)) {
    return { status: 'unavailable', message: `HTTP ${response.status}` };
  }
  if (response.status === 429) {
    const retryAfter = Number(response.headers.get('retry-after'));
    return {
      status: 'error',
      message: 'HTTP 429',
      retryAfterMs: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : undefined,
    };
  }
  return { status: 'error', message: `HTTP ${response.status}` };
}

export function bearer(secret: string, extra: Record<string, string> = {}): Record<string, string> {
  return { accept: 'application/json', authorization: `Bearer ${secret}`, ...extra };
}

/** First day of next month, 00:00 UTC. */
export function nextMonthUtcIso(now: number): string {
  const d = new Date(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString();
}
