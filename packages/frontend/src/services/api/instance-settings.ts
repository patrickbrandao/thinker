import { fetchJson, fetchMutate } from './core.js';
import type { UpstreamRetryMode } from './routing.js';

/** Same-route retry policy (#764), as the API reports it. */
export interface UpstreamRetryValues {
  mode: UpstreamRetryMode;
  retries: number;
  delay_ms: number;
  statuses: number[];
  max_wait_ms: number;
}

/** Handling of requests refused with an invalid key (#769). */
export interface InvalidKeyValues {
  record: boolean;
  retention_hours: number;
  max_rows_per_hour: number;
}

interface SettingView<T> {
  /** What the gateway applies now. */
  effective: T;
  /** The environment defaults (THINKER_* variables). */
  defaults: T;
  /** The dashboard override, null when the environment applies. */
  stored: Partial<T> | null;
}

export interface InstanceSettings {
  can_edit: boolean;
  upstream_retry: SettingView<UpstreamRetryValues>;
  invalid_key: SettingView<InvalidKeyValues>;
}

export interface InvalidKeyRequestRow {
  client_ip: string;
  key_kind: 'missing' | 'thinker' | 'other' | 'overflow';
  key_fingerprint: string;
  error_code: string;
  request_count: number;
  first_seen_at: string;
  last_seen_at: string;
  method: string | null;
  path: string | null;
  user_agent: string | null;
}

const BASE = '/settings/instance';

const patch = (body: unknown): RequestInit => ({
  method: 'PATCH',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export function getInstanceSettings(): Promise<InstanceSettings> {
  return fetchJson(BASE, undefined, { cache: false });
}

/** Store the override, or clear it (null) to follow the environment again. */
export function updateUpstreamRetrySettings(
  settings: Partial<UpstreamRetryValues> | null,
): Promise<InstanceSettings> {
  return fetchMutate(`${BASE}/upstream-retry`, patch({ settings }));
}

export function updateInvalidKeySettings(
  settings: Partial<InvalidKeyValues> | null,
): Promise<InstanceSettings> {
  return fetchMutate(`${BASE}/invalid-key`, patch({ settings }));
}

export function listInvalidKeyRequests(
  limit = 100,
): Promise<{ rows: InvalidKeyRequestRow[]; total_requests: number }> {
  return fetchJson(`${BASE}/invalid-key-requests`, { limit: String(limit) }, { cache: false });
}
