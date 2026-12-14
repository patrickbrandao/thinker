/**
 * Model retirement dates (issue #771). Providers that publish a date in their
 * own `/models` listing (Anthropic `retires_at`, Mistral `deprecation`,
 * OpenRouter/Kilo `expiration_date`, Requesty `retires`) carry it on the
 * discovered model; the table below holds announced retirements no listing
 * reports, each with its source. After the date the id answers an error, so
 * discovery stops offering it and the dashboard flags routes that still use it.
 */
import type { AuthType } from './auth-types';

/** Routes whose model retires within this many days get a warning. */
export const RETIREMENT_WARNING_DAYS = 30;

interface RetirementRule {
  provider: string;
  /** Absent: any auth type of the provider. */
  authType?: AuthType;
  /** Exact model ids; dated snapshots (`<id>-YYYY-MM-DD`) of each id match too. */
  models: readonly string[];
  /** ISO 8601 instant (a bare date means 00:00 UTC). */
  retiresAt: string;
}

export const KNOWN_MODEL_RETIREMENTS: readonly RetirementRule[] = [
  // OpenAI deprecations page, read 2026-12-09 (docs/externos/api/api-openai.md G13, #702).
  {
    provider: 'openai',
    authType: 'api_key',
    models: ['gpt-5', 'gpt-5-mini', 'gpt-5-nano', 'gpt-5-pro', 'o3', 'o3-pro'],
    retiresAt: '2026-12-11',
  },
  {
    provider: 'openai',
    authType: 'api_key',
    models: [
      'gpt-4o-2024-08-06',
      'gpt-4o-2024-11-20',
      'gpt-4o-mini-2024-07-18',
      'gpt-4.1-2025-04-14',
      'gpt-4.1-mini-2025-04-14',
    ],
    retiresAt: '2027-01-14',
  },
  {
    provider: 'openai',
    authType: 'api_key',
    models: ['gpt-5.1', 'gpt-5.3-codex', 'gpt-5.4-nano'],
    retiresAt: '2027-04-01',
  },
  // Anthropic model deprecations (docs/externos/api/api-anthropic.md); the
  // subscription list is curated, so no `retires_at` reaches it.
  { provider: 'anthropic', models: ['claude-opus-4-5-20251101'], retiresAt: '2027-01-22' },
  // GitHub changelog 2026-11-13 (docs/externos/assinatura/sub-copilot.md G9, #664).
  {
    provider: 'copilot',
    models: [
      'claude-fable-5',
      'claude-haiku-4.5',
      'gemini-3.8-flash',
      'gemini-4-argon',
      'grok-4.6',
      'kimi-k3',
    ],
    retiresAt: '2026-12-14',
  },
  // Kimi Code models doc, read 2026-12-09: 2026-12-18 20:00 UTC+8
  // (docs/externos/assinatura/sub-moonshot.md G7, #715).
  {
    provider: 'moonshot',
    authType: 'subscription',
    models: ['k3', 'k3-256k'],
    retiresAt: '2026-12-18T12:00:00Z',
  },
  // Vertex AI model versions (docs/externos/api/api-vertex.md G2).
  {
    provider: 'vertex',
    models: ['gemini-2.0-flash', 'gemini-2.0-flash-lite'],
    retiresAt: '2026-06-01',
  },
  {
    provider: 'vertex',
    models: ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'],
    retiresAt: '2026-10-20',
  },
  { provider: 'vertex', models: ['gemini-3.6-flash'], retiresAt: '2026-11-19' },
  { provider: 'vertex', models: ['gemini-3.7-flash'], retiresAt: '2027-01-28' },
  { provider: 'vertex', models: ['gemini-2.5-flash-image'], retiresAt: '2027-03-15' },
];

const DATED_SNAPSHOT = /-\d{4}-\d{2}-\d{2}$/;

/** The id without the provider's own prefix (`copilot/x`, Vertex's `google/x`). */
function bareModelId(provider: string, modelId: string): string {
  const slash = modelId.indexOf('/');
  if (slash < 0) return modelId;
  const prefix = modelId.slice(0, slash).toLowerCase();
  return prefix === provider || prefix === 'google' ? modelId.slice(slash + 1) : modelId;
}

/** Normalizes a date-ish value to an ISO instant, or null. */
export function normalizeRetiresAt(value: unknown): string | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return null;
    // Unix seconds (Requesty) or milliseconds.
    const ms = value < 1e12 ? value * 1000 : value;
    return new Date(ms).toISOString();
  }
  if (typeof value !== 'string' || value.trim() === '') return null;
  const raw = /^\d{4}-\d{2}-\d{2}$/.test(value.trim()) ? `${value.trim()}T00:00:00Z` : value;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/** Announced retirement of a model on a provider (table above), as an ISO instant. */
export function knownModelRetirement(
  provider: string,
  authType: AuthType | string | null | undefined,
  modelId: string,
): string | null {
  const p = provider.toLowerCase();
  const id = bareModelId(p, modelId);
  const undated = id.replace(DATED_SNAPSHOT, '');
  for (const rule of KNOWN_MODEL_RETIREMENTS) {
    if (rule.provider !== p) continue;
    if (rule.authType && authType && rule.authType !== authType) continue;
    if (rule.models.includes(id) || (undated !== id && rule.models.includes(undated))) {
      return normalizeRetiresAt(rule.retiresAt);
    }
  }
  return null;
}

export type RetirementState = 'retiring' | 'retired';

export interface RetirementStatus {
  state: RetirementState;
  retiresAt: string;
  /** Whole days until the date (0 on the last day, negative once retired). */
  daysLeft: number;
}

/**
 * `retired` once the date passed, `retiring` within RETIREMENT_WARNING_DAYS,
 * null otherwise (no date, or further away).
 */
export function retirementStatus(
  retiresAt: string | null | undefined,
  now: number = Date.now(),
  warningDays: number = RETIREMENT_WARNING_DAYS,
): RetirementStatus | null {
  const iso = normalizeRetiresAt(retiresAt);
  if (!iso) return null;
  const at = Date.parse(iso);
  const daysLeft = Math.floor((at - now) / 86_400_000);
  if (at <= now) return { state: 'retired', retiresAt: iso, daysLeft };
  if (at - now <= warningDays * 86_400_000) return { state: 'retiring', retiresAt: iso, daysLeft };
  return null;
}
