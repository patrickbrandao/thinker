/**
 * Handling of proxy requests refused before the key resolved to a harness
 * (#769: M001 no key, M002 empty, M003 bad format, M005 unknown key, M006
 * conflicting headers). Env (the defaults; the instance setting
 * `invalid_key` edited in the dashboard overrides each field it sets):
 * - THINKER_INVALID_KEY_RECORD: `true` (default) | `false`, whether they are
 *   written to `invalid_key_requests` at all;
 * - THINKER_INVALID_KEY_RETENTION_HOURS: 1 to 720 (default 24), how long
 *   those rows are kept, apart from the retention of valid requests;
 * - THINKER_INVALID_KEY_MAX_ROWS_PER_HOUR: 1 to 1000 (default 20), distinct
 *   rows (key fingerprint and error code) one origin IP may add per hour;
 *   past it, its repeats fold into one overflow row. Repeats of the same row
 *   only raise its counter.
 */

export interface InvalidKeyPolicy {
  record: boolean;
  retentionHours: number;
  maxRowsPerHour: number;
}

export interface InvalidKeySettings {
  record?: boolean;
  retention_hours?: number;
  max_rows_per_hour?: number;
}

export const INVALID_KEY_LIMITS = {
  retentionHours: { min: 1, max: 720 },
  maxRowsPerHour: { min: 1, max: 1000 },
} as const;

const DEFAULTS: InvalidKeyPolicy = { record: true, retentionHours: 24, maxRowsPerHour: 20 };

function boundedInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  const value = (raw ?? '').trim();
  if (!/^\d+$/.test(value)) return fallback;
  const n = Number(value);
  return n >= min && n <= max ? n : fallback;
}

function intIn(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

export function parseInvalidKeyPolicy(env: NodeJS.ProcessEnv = process.env): InvalidKeyPolicy {
  const rawRecord = (env.THINKER_INVALID_KEY_RECORD ?? '').trim().toLowerCase();
  const { retentionHours, maxRowsPerHour } = INVALID_KEY_LIMITS;
  return {
    record: /^(0|false|off|no)$/.test(rawRecord) ? false : DEFAULTS.record,
    retentionHours: boundedInt(
      env.THINKER_INVALID_KEY_RETENTION_HOURS,
      DEFAULTS.retentionHours,
      retentionHours.min,
      retentionHours.max,
    ),
    maxRowsPerHour: boundedInt(
      env.THINKER_INVALID_KEY_MAX_ROWS_PER_HOUR,
      DEFAULTS.maxRowsPerHour,
      maxRowsPerHour.min,
      maxRowsPerHour.max,
    ),
  };
}

export function validateInvalidKeySettings(
  input: unknown,
): { ok: true; value: InvalidKeySettings } | { ok: false; error: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'invalid-key settings must be an object' };
  }
  const raw = input as Record<string, unknown>;
  const value: InvalidKeySettings = {};
  const { retentionHours, maxRowsPerHour } = INVALID_KEY_LIMITS;
  for (const key of Object.keys(raw)) {
    const v = raw[key];
    if (v === undefined || v === null) continue;
    switch (key) {
      case 'record':
        if (typeof v !== 'boolean') return { ok: false, error: 'record must be a boolean' };
        value.record = v;
        break;
      case 'retention_hours':
        if (!intIn(v, retentionHours.min, retentionHours.max)) {
          return { ok: false, error: 'retention_hours must be an integer from 1 to 720' };
        }
        value.retention_hours = v;
        break;
      case 'max_rows_per_hour':
        if (!intIn(v, maxRowsPerHour.min, maxRowsPerHour.max)) {
          return { ok: false, error: 'max_rows_per_hour must be an integer from 1 to 1000' };
        }
        value.max_rows_per_hour = v;
        break;
      default:
        return { ok: false, error: `unknown field ${key}` };
    }
  }
  return { ok: true, value };
}

export function resolveInvalidKeyPolicy(
  base: InvalidKeyPolicy,
  settings?: InvalidKeySettings | null,
): InvalidKeyPolicy {
  const s = settings ?? {};
  return {
    record: s.record ?? base.record,
    retentionHours: s.retention_hours ?? base.retentionHours,
    maxRowsPerHour: s.max_rows_per_hour ?? base.maxRowsPerHour,
  };
}

export function invalidKeyPolicyView(policy: InvalidKeyPolicy) {
  return {
    record: policy.record,
    retention_hours: policy.retentionHours,
    max_rows_per_hour: policy.maxRowsPerHour,
  };
}
