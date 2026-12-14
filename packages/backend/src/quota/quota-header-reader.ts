/**
 * Reads the quota a provider reports in the headers of an inference response
 * (success or error). Pure and synchronous: it runs on the proxy hot path
 * and does no I/O. Unknown or malformed headers are ignored.
 *
 * Sources: the "Cotas, créditos e saldo" section of sub-anthropic, sub-openai,
 * sub-copilot, sub-nous, api-anthropic, api-openai, api-groq, api-cerebras,
 * api-meta, api-mistral, api-nous and api-openrouter under docs/externos/.
 */
import { parseDurationMs, parseInstantMs } from '../routing/proxy/quota-reset';
import type {
  QuotaBalanceReading,
  QuotaReading,
  QuotaStatus,
  QuotaUnit,
  QuotaWindowReading,
} from './quota-snapshot';

export interface QuotaHeaderContext {
  provider: string;
  authType?: string;
  /** The model the request asked for: per-model limits are scoped to it. */
  model?: string;
}

type HeaderMap = Map<string, string>;

function toMap(
  headers: Headers | Record<string, string | undefined> | null | undefined,
): HeaderMap {
  const map: HeaderMap = new Map();
  if (!headers) return map;
  if (typeof (headers as Headers).forEach === 'function') {
    (headers as Headers).forEach((value, key) => map.set(key.toLowerCase(), value));
  } else {
    for (const [key, value] of Object.entries(headers as Record<string, string | undefined>)) {
      if (value !== undefined) map.set(key.toLowerCase(), value);
    }
  }
  return map;
}

function num(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function iso(ms: number | undefined): string | undefined {
  return ms !== undefined && Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
}

function compact<T extends object>(value: T): T {
  for (const key of Object.keys(value) as Array<keyof T>) {
    if (value[key] === undefined) delete value[key];
  }
  return value;
}

/* ── Claude subscription: anthropic-ratelimit-unified-* ── */

const UNIFIED_PREFIX = 'anthropic-ratelimit-unified-';
const UNIFIED_LABELS: Record<string, string> = {
  '5h': '5-hour window',
  '7d': 'Weekly',
  '7d_oi': 'Weekly (Opus)',
  '7d_sonnet': 'Weekly (Sonnet)',
  overage: 'Extra usage',
};
const UNIFIED_STATUS: Record<string, QuotaStatus> = {
  allowed: 'ok',
  allowed_warning: 'warning',
  rejected: 'exhausted',
};

function readAnthropicUnified(h: HeaderMap): QuotaReading | null {
  const windows: QuotaWindowReading[] = [];
  for (const [key, value] of h) {
    if (!key.startsWith(UNIFIED_PREFIX) || !key.endsWith('-utilization')) continue;
    const id = key.slice(UNIFIED_PREFIX.length, -'-utilization'.length);
    const utilization = num(value);
    if (!id || utilization === undefined) continue;
    const status = h.get(`${UNIFIED_PREFIX}${id}-status`)?.toLowerCase();
    windows.push(
      compact({
        id,
        label: UNIFIED_LABELS[id] ?? id,
        // A fraction 0-1.
        usedPercent: utilization * 100,
        resetsAt: iso(parseInstantMs(h.get(`${UNIFIED_PREFIX}${id}-reset`))),
        status: status ? UNIFIED_STATUS[status] : undefined,
      }),
    );
  }
  return windows.length ? { windows } : null;
}

/* ── ChatGPT / Codex: x-codex-* ── */

function windowIdFromMinutes(minutes: number | undefined, fallback: string): string {
  if (minutes === undefined) return fallback;
  if (minutes === 300) return '5h';
  if (minutes === 10_080) return '7d';
  if (minutes % 1440 === 0) return `${minutes / 1440}d`;
  if (minutes % 60 === 0) return `${minutes / 60}h`;
  return `${minutes}m`;
}

function windowLabel(id: string): string {
  if (id === '5h') return '5-hour window';
  if (id === '7d') return 'Weekly';
  if (id === 'month') return 'Monthly';
  return id;
}

function readCodex(h: HeaderMap): QuotaReading | null {
  const windows: QuotaWindowReading[] = [];
  // Families: `x-codex-primary-*` is the main one; `x-<family>-primary-*`
  // (e.g. x-codex-bengalfox-, x-codex-secondary-primary-) are extra limits.
  const families = new Set<string>();
  for (const key of h.keys()) {
    const match = /^x-(.+)-(primary|secondary)-used-percent$/.exec(key);
    if (match) families.add(match[1]);
  }
  for (const family of families) {
    const limitName = h.get(`x-${family}-limit-name`);
    for (const slot of ['primary', 'secondary'] as const) {
      const used = num(h.get(`x-${family}-${slot}-used-percent`));
      if (used === undefined) continue;
      const minutes = num(h.get(`x-${family}-${slot}-window-minutes`));
      const id = windowIdFromMinutes(minutes, slot === 'primary' ? '5h' : '7d');
      const scope = family === 'codex' ? undefined : (limitName ?? family.replace(/-/g, '_'));
      windows.push(
        compact({
          id,
          label: windowLabel(id),
          scope,
          usedPercent: used,
          resetsAt: iso(parseInstantMs(h.get(`x-${family}-${slot}-reset-at`))),
        }),
      );
    }
  }
  const balance: QuotaBalanceReading[] = [];
  const credits = num(h.get('x-codex-credits-balance'));
  const unlimited = h.get('x-codex-credits-unlimited')?.toLowerCase() === 'true';
  if (credits !== undefined && !unlimited) {
    balance.push({ amount: credits, currency: 'credits', kind: 'purchased', label: 'Credits' });
  }
  if (!windows.length && !balance.length) return null;
  return { ...(windows.length ? { windows } : {}), ...(balance.length ? { balance } : {}) };
}

/* ── GitHub Copilot: x-quota-snapshot-*, x-usage-ratelimit-* ── */

const COPILOT_LABELS: Record<string, string> = {
  premium_interactions: 'Premium requests',
  premium_models: 'Premium models',
  chat: 'Chat',
  completions: 'Completions',
  session: 'Session',
  weekly: 'Weekly',
};

function readCopilot(h: HeaderMap): QuotaReading | null {
  const windows: QuotaWindowReading[] = [];
  for (const [key, value] of h) {
    const match = /^x-(?:quota-snapshot|usage-ratelimit)-(.+)$/.exec(key);
    if (!match) continue;
    let params: URLSearchParams;
    try {
      params = new URLSearchParams(value);
    } catch {
      continue;
    }
    // `rem` is the percentage left; `ent` -1 marks an unlimited quota.
    const remaining = num(params.get('rem') ?? undefined);
    const entitlement = num(params.get('ent') ?? undefined);
    if (remaining === undefined || entitlement === -1) continue;
    const id = match[1];
    windows.push(
      compact({
        id,
        label: COPILOT_LABELS[id] ?? id,
        usedPercent: 100 - remaining,
        resetsAt: iso(parseInstantMs(params.get('rst') ?? undefined)),
      }),
    );
  }
  return windows.length ? { windows } : null;
}

/* ── Nous: x-nous-credits-* (version 1) ── */

function readNousCredits(h: HeaderMap): QuotaReading | null {
  const version = h.get('x-nous-credits-version');
  if (version !== undefined && version.trim() !== '1') return null;
  const windows: QuotaWindowReading[] = [];
  const gauges = h.get('x-nous-credits-window-gauges');
  if (gauges) {
    try {
      const parsed: unknown = JSON.parse(gauges);
      if (Array.isArray(parsed)) {
        for (const raw of parsed) {
          if (!raw || typeof raw !== 'object') continue;
          const g = raw as Record<string, unknown>;
          const usedBp = Number(g.used_bp);
          if (typeof g.id !== 'string' || !Number.isFinite(usedBp)) continue;
          const scope = typeof g.scope === 'string' && g.scope !== 'all' ? g.scope : undefined;
          windows.push(
            compact({
              id: g.id,
              label: typeof g.label === 'string' && g.label ? g.label : g.id,
              scope,
              // Basis points 0-10000.
              usedPercent: usedBp / 100,
              resetsAt: iso(parseInstantMs(g.resets_at_ms as number | string | undefined)),
            }),
          );
        }
      }
    } catch {
      // Malformed gauges: keep the balances.
    }
  }
  const balance: QuotaBalanceReading[] = [];
  for (const [key, value] of h) {
    const match = /^x-nous-credits-(.+)-usd$/.exec(key);
    const amount = num(value);
    if (!match || amount === undefined) continue;
    balance.push({
      amount,
      currency: 'USD',
      kind: match[1].includes('purchased') ? 'purchased' : 'total',
      label: match[1].replace(/-/g, ' '),
    });
  }
  if (!windows.length && !balance.length) return null;
  return { ...(windows.length ? { windows } : {}), ...(balance.length ? { balance } : {}) };
}

/* ── x-ratelimit-* and anthropic-ratelimit-* buckets ── */

/**
 * What the unsuffixed `requests`/`tokens` buckets measure, per provider: at
 * Groq the request bucket is the daily one (RPD) and tokens are per minute.
 */
const BUCKET_PERIOD: Record<string, Record<string, string>> = {
  groq: { requests: 'day', tokens: 'minute' },
};

function bucketUnit(name: string): QuotaUnit {
  if (/token/.test(name)) return 'tokens';
  if (/req/.test(name)) return 'requests';
  return 'unknown';
}

function bucketLabel(provider: string, name: string): string {
  const unit = bucketUnit(name);
  const period =
    BUCKET_PERIOD[provider]?.[name] ??
    (/(?:^|-)(minute|hour|day|month|1h)$/.exec(name)?.[1] ?? 'minute').replace('1h', 'hour');
  const kind = unit === 'tokens' ? 'Tokens' : unit === 'requests' ? 'Requests' : name;
  const qualifier = name
    .replace(/-(minute|hour|day|month|1h)$/, '')
    .replace(/^(requests|tokens|req)$/, '')
    .replace(/-?(requests|tokens)$/, '')
    .replace(/-/g, ' ')
    .trim();
  return `${kind} per ${period}${qualifier && qualifier !== 'req' ? ` (${qualifier})` : ''}`;
}

/** A reset header: RFC 3339, a Go duration, bare seconds, or an epoch. */
function resetInstant(value: string | undefined, now: number): string | undefined {
  if (!value) return undefined;
  const text = value.trim();
  if (/^\d{4}-\d{2}-\d{2}T/.test(text)) return iso(Date.parse(text));
  const asNumber = Number(text);
  // Epoch seconds or milliseconds (OpenRouter), told from a duration by size.
  if (Number.isFinite(asNumber) && asNumber > 1e9) return iso(parseInstantMs(asNumber));
  const duration = parseDurationMs(text);
  return duration !== undefined ? iso(now + duration) : undefined;
}

function readRateLimitBuckets(
  h: HeaderMap,
  prefix: string,
  ctx: QuotaHeaderContext,
  now: number,
): QuotaWindowReading[] {
  const buckets = new Map<string, { limit?: number; remaining?: number; reset?: string }>();
  for (const [key, value] of h) {
    if (!key.startsWith(prefix)) continue;
    const rest = key.slice(prefix.length);
    // Both orders exist: `<field>-<bucket>` (OpenAI) and `<bucket>-<field>` (Anthropic).
    const match =
      /^(limit|remaining|reset)(?:-(.+))?$/.exec(rest) ??
      /^(.+)-(limit|remaining|reset)$/.exec(rest);
    if (!match) continue;
    const fieldFirst = ['limit', 'remaining', 'reset'].includes(match[1]);
    const field = (fieldFirst ? match[1] : match[2]) as 'limit' | 'remaining' | 'reset';
    const name = (fieldFirst ? match[2] : match[1]) ?? 'requests';
    const bucket = buckets.get(name) ?? {};
    if (field === 'reset') bucket.reset = value;
    else bucket[field] = num(value);
    buckets.set(name, bucket);
  }
  const windows: QuotaWindowReading[] = [];
  for (const [name, bucket] of buckets) {
    if (bucket.limit === undefined && bucket.remaining === undefined) continue;
    const used =
      bucket.limit !== undefined && bucket.remaining !== undefined
        ? Math.max(0, bucket.limit - bucket.remaining)
        : undefined;
    windows.push(
      compact({
        id: name,
        label: bucketLabel(ctx.provider, name),
        scope: ctx.model,
        used,
        limit: bucket.limit,
        remaining: bucket.remaining,
        unit: bucketUnit(name),
        usedPercent: used !== undefined && bucket.limit ? (used / bucket.limit) * 100 : undefined,
        resetsAt: resetInstant(bucket.reset, now),
      }),
    );
  }
  return windows;
}

function mergeReadings(...readings: Array<QuotaReading | null>): QuotaReading | null {
  const windows = readings.flatMap((r) => r?.windows ?? []);
  const balance = readings.flatMap((r) => r?.balance ?? []);
  if (!windows.length && !balance.length) return null;
  return { ...(windows.length ? { windows } : {}), ...(balance.length ? { balance } : {}) };
}

/**
 * The quota reading in a response's headers, or null when they carry none.
 */
export function readQuotaHeaders(
  ctx: QuotaHeaderContext,
  headers: Headers | Record<string, string | undefined> | null | undefined,
  now = Date.now(),
): QuotaReading | null {
  const h = toMap(headers);
  if (h.size === 0) return null;
  const provider = ctx.provider.toLowerCase();
  const sub = ctx.authType === 'subscription';
  const generic = (): QuotaReading | null => {
    const windows = readRateLimitBuckets(h, 'x-ratelimit-', { ...ctx, provider }, now);
    return windows.length ? { windows } : null;
  };
  switch (provider) {
    case 'anthropic': {
      if (sub) return readAnthropicUnified(h);
      // `anthropic-ratelimit-unified-*` never comes with an API key.
      const windows = readRateLimitBuckets(h, 'anthropic-ratelimit-', { ...ctx, provider }, now);
      return windows.length ? { windows } : null;
    }
    case 'openai':
      return sub ? readCodex(h) : generic();
    case 'copilot':
      return readCopilot(h);
    case 'nous':
      return mergeReadings(readNousCredits(h), generic());
    default:
      return generic();
  }
}
