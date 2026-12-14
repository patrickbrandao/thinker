/**
 * The quota picture of one connection (a `tenant_providers` row): plan
 * windows, balances and spend, normalized from whatever the provider gives
 * (response headers, a usage endpoint, an error). Units are normalized here:
 * percentages are 0-100, instants are ISO strings, money is a decimal amount
 * with its currency.
 */

export type QuotaSource = 'poll' | 'headers' | 'error' | 'local';
export type QuotaUnit = 'requests' | 'tokens' | 'credits' | 'usd' | 'unknown';
export type QuotaStatus = 'ok' | 'warning' | 'exhausted';
export type QuotaBalanceKind =
  'prepaid' | 'included' | 'purchased' | 'granted' | 'credit_line' | 'total';

export interface QuotaWindowReading {
  /** '5h' | '7d' | 'month' | 'day' | 'minute' | 'session' | a provider's limit name. */
  id: string;
  label: string;
  /** Model or family when the window is not the whole account's. */
  scope?: string;
  /** 0-100. */
  usedPercent?: number;
  used?: number;
  limit?: number;
  remaining?: number;
  unit?: QuotaUnit;
  /** ISO instant. */
  resetsAt?: string;
  status?: QuotaStatus;
}

export interface QuotaBalanceReading {
  amount: number;
  currency: string;
  kind?: QuotaBalanceKind;
  label?: string;
}

export interface QuotaSpendReading {
  amount: number;
  currency: string;
  limit?: number;
  resetsAt?: string;
  label?: string;
  /** The provider is refusing requests because the spend limit was reached. */
  enforcing?: boolean;
}

/** Tokens and requests the account used in a period (billing month by default). */
export interface QuotaUsageReading {
  /** 'month' for the calendar month in UTC. */
  period: string;
  inputTokens?: number;
  cachedInputTokens?: number;
  outputTokens?: number;
  requests?: number;
  label?: string;
}

/** What one observation (a response's headers, one poll) contributes. */
export interface QuotaReading {
  windows?: QuotaWindowReading[];
  balance?: QuotaBalanceReading[];
  spend?: QuotaSpendReading;
  usage?: QuotaUsageReading;
  plan?: string;
  /** is_available / not suspended / not blocked. */
  available?: boolean;
}

export interface QuotaWindow extends QuotaWindowReading {
  source: QuotaSource;
  observedAt: string;
}

export interface QuotaBalance extends QuotaBalanceReading {
  source: QuotaSource;
  observedAt: string;
}

export interface QuotaSpend extends QuotaSpendReading {
  source: QuotaSource;
  observedAt: string;
}

export interface QuotaUsage extends QuotaUsageReading {
  source: QuotaSource;
  observedAt: string;
}

export interface QuotaSnapshot {
  connectionId: string;
  provider: string;
  authType: string;
  /** Source and time of the latest observation of any kind. */
  source: QuotaSource;
  observedAt: string;
  windows: QuotaWindow[];
  balance?: QuotaBalance[];
  spend?: QuotaSpend;
  usage?: QuotaUsage;
  plan?: string;
  available?: boolean;
  /** Latest poll, when the provider has a usage endpoint. */
  poll?: { at: string; ok: boolean; status?: 'ok' | 'unavailable' | 'error'; message?: string };
}

/** Upper bound of windows kept per connection (rate-limit windows are per model). */
export const MAX_WINDOWS_PER_CONNECTION = 60;
/** A window nobody refreshed for this long is dropped. */
const WINDOW_MAX_AGE_MS = 35 * 24 * 60 * 60_000;

const windowKey = (w: { id: string; scope?: string }) => `${w.scope ?? ''}\u0000${w.id}`;

export function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value * 10) / 10));
}

/** Status implied by a used percentage when the provider gives none. */
export function statusFromPercent(usedPercent: number | undefined): QuotaStatus | undefined {
  if (usedPercent === undefined) return undefined;
  return usedPercent >= 100 ? 'exhausted' : usedPercent >= 80 ? 'warning' : 'ok';
}

export function emptySnapshot(
  connectionId: string,
  provider: string,
  authType: string,
  now: number,
): QuotaSnapshot {
  return {
    connectionId,
    provider,
    authType,
    source: 'local',
    observedAt: new Date(now).toISOString(),
    windows: [],
  };
}

/**
 * Fold one reading into a snapshot. Windows are replaced by id and scope and
 * the others stay; a poll is the full picture of the account, so it replaces
 * every account-level window (the per-model rate-limit ones from headers
 * stay). Returns a new snapshot.
 */
export function mergeReading(
  snapshot: QuotaSnapshot,
  reading: QuotaReading,
  source: QuotaSource,
  now: number,
): QuotaSnapshot {
  const observedAt = new Date(now).toISOString();
  const incoming = (reading.windows ?? []).map((w) => ({
    ...w,
    ...(w.usedPercent !== undefined ? { usedPercent: clampPercent(w.usedPercent) } : {}),
    status: w.status ?? statusFromPercent(w.usedPercent),
    source,
    observedAt,
  }));
  const incomingKeys = new Set(incoming.map(windowKey));
  const kept = snapshot.windows.filter((w) => {
    if (incomingKeys.has(windowKey(w))) return false;
    if (now - Date.parse(w.observedAt) > WINDOW_MAX_AGE_MS) return false;
    // A fresh poll supersedes older account-level windows it no longer lists.
    if (source === 'poll' && reading.windows && w.source === 'poll') return false;
    return true;
  });
  let windows = [...incoming, ...kept];
  if (windows.length > MAX_WINDOWS_PER_CONNECTION) {
    windows = windows
      .sort((a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt))
      .slice(0, MAX_WINDOWS_PER_CONNECTION);
  }
  return {
    ...snapshot,
    source,
    observedAt,
    windows,
    ...(reading.balance
      ? { balance: reading.balance.map((b) => ({ ...b, source, observedAt })) }
      : {}),
    ...(reading.spend ? { spend: { ...reading.spend, source, observedAt } } : {}),
    ...(reading.usage ? { usage: { ...reading.usage, source, observedAt } } : {}),
    ...(reading.plan ? { plan: reading.plan } : {}),
    ...(reading.available !== undefined ? { available: reading.available } : {}),
  };
}

export function isEmptyReading(reading: QuotaReading | null | undefined): boolean {
  return (
    !reading ||
    (!reading.windows?.length &&
      !reading.balance?.length &&
      !reading.spend &&
      !reading.usage &&
      !reading.plan &&
      reading.available === undefined)
  );
}
