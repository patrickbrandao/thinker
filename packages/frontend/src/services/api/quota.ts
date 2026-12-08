import { fetchJson } from './core.js';

export type QuotaSource = 'poll' | 'headers' | 'error' | 'local';
export type QuotaStatus = 'ok' | 'warning' | 'exhausted';

export interface QuotaWindow {
  id: string;
  label: string;
  scope?: string;
  usedPercent?: number;
  used?: number;
  limit?: number;
  remaining?: number;
  unit?: 'requests' | 'tokens' | 'credits' | 'usd' | 'unknown';
  resetsAt?: string;
  status?: QuotaStatus;
  source: QuotaSource;
  observedAt: string;
}

export interface QuotaBalance {
  amount: number;
  currency: string;
  kind?: string;
  label?: string;
  source: QuotaSource;
  observedAt: string;
}

export interface QuotaSpend {
  amount: number;
  currency: string;
  limit?: number;
  resetsAt?: string;
  label?: string;
  source: QuotaSource;
  observedAt: string;
}

export interface QuotaSnapshot {
  connectionId: string;
  provider: string;
  authType: string;
  source: QuotaSource;
  observedAt: string;
  windows: QuotaWindow[];
  balance?: QuotaBalance[];
  spend?: QuotaSpend;
  plan?: string;
  available?: boolean;
  poll?: { at: string; ok: boolean; status?: 'ok' | 'unavailable' | 'error'; message?: string };
}

export interface ConnectionQuotaResponse {
  quota: QuotaSnapshot | null;
  /** Whether this connection's provider has a usage endpoint Thinker can poll. */
  pollable: boolean;
  /** False when polling is switched off (THINKER_QUOTA_POLLING=false). */
  pollingEnabled: boolean;
}

/** The quota snapshot of a connection. `refresh` asks the provider again now. */
export function getConnectionQuota(connectionId: string, refresh = false) {
  return fetchJson<ConnectionQuotaResponse>(
    `/providers/connections/${encodeURIComponent(connectionId)}/quota`,
    refresh ? { refresh: 'true' } : undefined,
    { cache: false },
  );
}
