/**
 * Quota adapters for usage endpoints no provider documents: each one is the
 * call the provider's own client makes to draw its usage screen, sent with
 * the credential the connection already holds and the client identity Thinker
 * already sends on inference for that provider. None of them spends
 * inference (no `max_tokens: 1` probes).
 *
 * These formats were read from client source, not captured live, and can
 * change without notice: parsers are tolerant (a missing or renamed field
 * drops that number, never the poll) and an unknown 200 body is an empty
 * reading.
 *
 * Sources: the "Cotas, créditos e saldo" section of sub-anthropic, sub-openai,
 * sub-copilot, sub-gemini, sub-kiro, sub-moonshot, sub-zai, sub-minimax,
 * api-minimax, sub-commandcode, sub-xai, api-kilo and api-pioneer under
 * docs/externos/, and the client source maps in docs/externos/fontes/.
 */
import {
  CLAUDE_CODE_BETA_FLAGS,
  GROK_CLI_HEADERS,
  GROK_CLI_PROXY_BASE,
  buildClaudeCodeSubscriptionHeaders,
} from '../../common/constants/subscription-clients';
import { normalizeMinimaxSubscriptionBaseUrl } from '../../routing/provider-base-url';
import { CODE_ASSIST_BASE } from '../../routing/provider-urls/provider-url-constants';
import { KIRO_BASE_URL, buildKiroHeaders } from '../../routing/proxy/kiro-adapter';
import { PROVIDER_ENDPOINTS } from '../../routing/proxy/provider-endpoints';
import type {
  QuotaBalanceReading,
  QuotaReading,
  QuotaSpendReading,
  QuotaStatus,
  QuotaUnit,
  QuotaWindowReading,
} from '../quota-snapshot';
import {
  bearer,
  failure,
  instantOf,
  nextMonthUtcIso,
  numberOf,
  originOf,
  rec,
  stringOf,
  type QuotaPollAdapter,
  type QuotaPollResponse,
  type QuotaPollResult,
  type Rec,
} from './quota-poll.types';

const MINUTE = 60_000;

const ok = (reading: QuotaReading): QuotaPollResult => ({ status: 'ok', reading });
const unavailable = (message: string): QuotaPollResult => ({ status: 'unavailable', message });

function compact<T extends object>(value: T): T {
  for (const key of Object.keys(value) as Array<keyof T>) {
    if (value[key] === undefined) delete value[key];
  }
  return value;
}

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** The named headers of an inference header set, whatever their casing. */
function pick(headers: Record<string, string>, names: string[]): Record<string, string> {
  const wanted = new Set(names.map((name) => name.toLowerCase()));
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (wanted.has(key.toLowerCase())) out[key] = value;
  }
  return out;
}

/** The headers Thinker sends on inference to an endpoint key. */
function inferenceHeaders(
  endpointKey: string,
  secret: string,
  authType?: string,
): Record<string, string> {
  return PROVIDER_ENDPOINTS[endpointKey]?.buildHeaders(secret, authType) ?? {};
}

function percentOf(used: number | undefined, limit: number | undefined): number | undefined {
  return used !== undefined && limit !== undefined && limit > 0 ? (used / limit) * 100 : undefined;
}

/**
 * Window id of a duration, as the passive header reader names it
 * (`windowIdFromMinutes` in ../quota-header-reader.ts, not exported).
 */
function windowIdFromMinutes(minutes: number | undefined, fallback: string): string {
  if (minutes === undefined || !(minutes > 0)) return fallback;
  if (minutes === 300) return '5h';
  if (minutes === 10_080) return '7d';
  if (minutes % 1440 === 0) return `${minutes / 1440}d`;
  if (minutes % 60 === 0) return `${minutes / 60}h`;
  return `${minutes}m`;
}

/** Same labels as `windowLabel` in ../quota-header-reader.ts (not exported). */
function windowLabel(id: string): string {
  if (id === '5h') return '5-hour window';
  if (id === '7d') return 'Weekly';
  if (id === 'month') return 'Monthly';
  return id;
}

const windowKey = (w: { id: string; scope?: string }) => `${w.scope ?? ''}\u0000${w.id}`;

/** Add a window unless one with the same id and scope is already there. */
function addWindow(windows: QuotaWindowReading[], window: QuotaWindowReading): void {
  if (!windows.some((w) => windowKey(w) === windowKey(window))) windows.push(window);
}

/* ── Claude Max / Pro: GET /api/oauth/usage ── */

const CLAUDE_WINDOWS: Array<[string, string, string]> = [
  ['five_hour', '5h', '5-hour window'],
  ['seven_day', '7d', 'Weekly'],
  ['seven_day_opus', '7d_oi', 'Weekly (Opus)'],
  ['seven_day_sonnet', '7d_sonnet', 'Weekly (Sonnet)'],
  ['seven_day_oauth_apps', '7d_oauth_apps', 'Weekly (OAuth apps)'],
];

const CLAUDE_SEVERITY: Record<string, QuotaStatus> = {
  normal: 'ok',
  warning: 'warning',
};

/**
 * Claude Code's identity on the usage call: its user agent and the OAuth
 * beta flag only (the dossier lists `anthropic-beta: oauth-2025-04-20`), both
 * taken from the inference header builder. The Stainless SDK headers describe
 * a streamed `messages` call and are left out.
 */
function claudeUsageHeaders(secret: string): Record<string, string> {
  const headers = pick(buildClaudeCodeSubscriptionHeaders(secret), [
    'authorization',
    'content-type',
    'anthropic-beta',
    'user-agent',
  ]);
  const oauthBeta = CLAUDE_CODE_BETA_FLAGS.split(',')
    .filter((flag) => flag.startsWith('oauth-'))
    .join(',');
  if (oauthBeta) headers['anthropic-beta'] = oauthBeta;
  return { accept: 'application/json', ...headers };
}

export const claudeSubscriptionAdapter: QuotaPollAdapter = {
  id: 'anthropic:subscription',
  documented: false,
  // The client reuses an answer for 60 s; the endpoint has its own rate limit.
  minIntervalMs: 5 * MINUTE,
  authoritative: true,
  supports: (c) => c.provider === 'anthropic' && c.authType === 'subscription',
  async poll(conn, http) {
    // A pasted `setup-token` only has `user:inference`; the endpoint needs
    // `user:profile`, which only a PKCE login carries.
    if (conn.oauth === false) return unavailable('setup-token cannot read usage');
    const origin = originOf(conn.inferenceUrl) ?? 'https://api.anthropic.com';
    const response = await http({
      url: `${origin}/api/oauth/usage`,
      headers: claudeUsageHeaders(conn.secret),
    });
    if (response.status !== 200) return failure(response);
    const body = rec(response.json);
    if (!body) return ok({});
    let recognized = false;
    const windows: QuotaWindowReading[] = [];
    for (const [key, id, label] of CLAUDE_WINDOWS) {
      if (key in body) recognized = true;
      const raw = rec(body[key]);
      const utilization = numberOf(raw?.utilization);
      if (!raw || utilization === undefined) continue;
      // 0-100 here (the response headers carry a 0-1 fraction).
      windows.push(
        compact({ id, label, usedPercent: utilization, resetsAt: instantOf(raw.resets_at) }),
      );
    }
    // `limits[]` repeats the windows above and adds the per-model ones.
    for (const raw of list(body.limits)) {
      recognized = true;
      const limit = rec(raw);
      const percent = numberOf(limit?.percent);
      const kind = stringOf(limit?.kind);
      if (!limit || percent === undefined || !kind) continue;
      const scopeRec = rec(limit.scope);
      const name =
        stringOf(rec(scopeRec?.model)?.display_name) ??
        stringOf(rec(scopeRec?.surface)?.display_name) ??
        stringOf(scopeRec?.model) ??
        stringOf(limit.group);
      const base = { usedPercent: percent, resetsAt: instantOf(limit.resets_at) };
      const status = CLAUDE_SEVERITY[stringOf(limit.severity) ?? ''];
      if (kind === 'session') {
        addWindow(windows, compact({ id: '5h', label: '5-hour window', ...base, status }));
      } else if (kind === 'weekly_all') {
        addWindow(windows, compact({ id: '7d', label: 'Weekly', ...base, status }));
      } else if (kind === 'weekly_scoped' && name) {
        const known = /opus/i.test(name) ? '7d_oi' : /sonnet/i.test(name) ? '7d_sonnet' : null;
        if (known && windows.some((w) => w.id === known)) continue;
        addWindow(
          windows,
          compact({ id: '7d', label: `Weekly (${name})`, scope: name, ...base, status }),
        );
      }
    }
    let spend: QuotaSpendReading | undefined;
    if ('extra_usage' in body) recognized = true;
    const extra = rec(body.extra_usage);
    if (extra && extra.is_enabled !== false) {
      // Minor units of the currency (cents).
      const usedMinor = numberOf(extra.used_credits);
      const limitMinor = numberOf(extra.monthly_limit);
      const currency = stringOf(extra.currency)?.toUpperCase() ?? 'USD';
      const used = usedMinor !== undefined ? usedMinor / 100 : undefined;
      const limit = limitMinor !== undefined && limitMinor > 0 ? limitMinor / 100 : undefined;
      const percent = numberOf(extra.utilization) ?? percentOf(used, limit);
      if (percent !== undefined) {
        addWindow(
          windows,
          compact({
            id: 'overage',
            label: 'Extra usage',
            usedPercent: percent,
            used,
            limit,
            unit: (currency === 'USD' ? 'usd' : 'unknown') as QuotaUnit,
          }),
        );
      }
      if (used !== undefined) {
        spend = compact({ amount: used, currency, limit, label: 'Extra usage this month' });
      }
    }
    return recognized ? ok(compact({ windows, spend })) : ok({});
  },
};

/* ── ChatGPT / Codex: GET /backend-api/wham/usage ── */

function codexWindow(
  raw: unknown,
  fallbackId: string,
  now: number,
  scope?: string,
): QuotaWindowReading | null {
  const window = rec(raw);
  const used = numberOf(window?.used_percent);
  if (!window || used === undefined) return null;
  const seconds = numberOf(window.limit_window_seconds);
  const id = windowIdFromMinutes(
    seconds !== undefined ? Math.round(seconds / 60) : undefined,
    fallbackId,
  );
  const after = numberOf(window.reset_after_seconds);
  return compact({
    id,
    label: windowLabel(id),
    scope,
    usedPercent: used,
    resetsAt:
      instantOf(window.reset_at) ??
      (after !== undefined && after >= 0 ? new Date(now + after * 1000).toISOString() : undefined),
  });
}

function codexWindows(rateLimit: Rec | null, now: number, scope?: string): QuotaWindowReading[] {
  const windows: QuotaWindowReading[] = [];
  for (const [key, fallback] of [
    ['primary_window', '5h'],
    ['secondary_window', '7d'],
  ] as const) {
    const window = codexWindow(rateLimit?.[key], fallback, now, scope);
    if (window) addWindow(windows, window);
  }
  return windows;
}

export const codexSubscriptionAdapter: QuotaPollAdapter = {
  id: 'openai:subscription',
  documented: false,
  // The Codex TUI asks every 60 s.
  minIntervalMs: MINUTE,
  authoritative: true,
  supports: (c) => c.provider === 'openai' && c.authType === 'subscription',
  async poll(conn, http, now) {
    const origin = originOf(conn.inferenceUrl) ?? 'https://chatgpt.com';
    const response = await http({
      url: `${origin}/backend-api/wham/usage`,
      // Bearer, originator, user agent and `ChatGPT-Account-ID` (from the
      // token's claims), exactly as on /codex/responses. Never the
      // `x-openai-codex-luna-reserve` header.
      headers: {
        accept: 'application/json',
        ...inferenceHeaders('openai-subscription', conn.secret, conn.authType),
      },
    });
    if (response.status !== 200) return failure(response);
    const body = rec(response.json);
    if (!body) return ok({});
    const recognized = ['rate_limit', 'credits', 'plan_type', 'additional_rate_limits'].some(
      (key) => key in body,
    );
    if (!recognized) return ok({});
    const rateLimit = rec(body.rate_limit);
    const windows = codexWindows(rateLimit, now);
    for (const raw of list(body.additional_rate_limits)) {
      const extra = rec(raw);
      // The header reader scopes these by `x-<family>-limit-name`, else the family id.
      const scope = stringOf(extra?.limit_name) ?? stringOf(extra?.metered_feature);
      if (!extra || !scope) continue;
      for (const window of codexWindows(rec(extra.rate_limit), now, scope)) {
        addWindow(windows, window);
      }
    }
    const spendLimit = rec(rec(body.spend_control)?.individual_limit);
    const spendPercent =
      numberOf(spendLimit?.used_percent) ??
      percentOf(numberOf(spendLimit?.used), numberOf(spendLimit?.limit));
    if (spendLimit && spendPercent !== undefined) {
      const after = numberOf(spendLimit.reset_after_seconds);
      addWindow(
        windows,
        compact({
          id: 'spend_control',
          label: 'Spend limit',
          usedPercent: spendPercent,
          resetsAt:
            instantOf(spendLimit.reset_at) ??
            (after !== undefined && after >= 0
              ? new Date(now + after * 1000).toISOString()
              : undefined),
        }),
      );
    }
    let balance: QuotaBalanceReading[] | undefined;
    const credits = rec(body.credits);
    if (credits) {
      const amount = numberOf(credits.balance);
      // An empty list clears a stale balance without reading as "no funds".
      balance =
        credits.unlimited !== true && amount !== undefined && amount > 0
          ? [{ amount, currency: 'credits', kind: 'purchased', label: 'Credits' }]
          : [];
    }
    return ok(
      compact({
        windows,
        balance,
        plan: stringOf(body.plan_type),
        available: rateLimit?.allowed === false ? false : undefined,
      }),
    );
  },
};

/* ── GitHub Copilot: GET api.github.com/copilot_internal/user ── */

/** The API version the Copilot client sends on this route (sub-copilot). */
const COPILOT_USER_API_VERSION = '2025-04-01';

/** Same labels as `COPILOT_LABELS` in ../quota-header-reader.ts (not exported). */
const COPILOT_LABELS: Record<string, string> = {
  premium_interactions: 'Premium requests',
  premium_models: 'Premium models',
  chat: 'Chat',
  completions: 'Completions',
  session: 'Session',
  weekly: 'Weekly',
};

export const copilotAdapter: QuotaPollAdapter = {
  id: 'copilot',
  documented: false,
  minIntervalMs: 5 * MINUTE,
  // The session and weekly usage limits only come in response headers.
  authoritative: false,
  supports: (c) => c.provider === 'copilot',
  async poll(conn, http) {
    // The route takes the stored GitHub OAuth token, not the short-lived
    // Copilot API token (`tid=...`) it is exchanged for on inference.
    if (/^tid=/.test(conn.secret)) return unavailable('not a GitHub OAuth token');
    const response = await http({
      url: 'https://api.github.com/copilot_internal/user',
      headers: {
        accept: 'application/json',
        authorization: `token ${conn.secret}`,
        ...pick(inferenceHeaders('copilot', ''), [
          'editor-version',
          'editor-plugin-version',
          'copilot-integration-id',
          'user-agent',
        ]),
        'X-GitHub-Api-Version': COPILOT_USER_API_VERSION,
      },
    });
    if (response.status !== 200) return failure(response);
    const body = rec(response.json);
    if (!body) return ok({});
    const snapshots = rec(body.quota_snapshots);
    const plan = stringOf(body.copilot_plan);
    if (!snapshots) return ok(compact({ plan }));
    const reset = body.quota_reset_date_utc ?? body.quota_reset_date;
    const windows: QuotaWindowReading[] = [];
    for (const [id, raw] of Object.entries(snapshots)) {
      const snapshot = rec(raw);
      if (!snapshot) continue;
      const entitlement = numberOf(snapshot.entitlement);
      if (snapshot.unlimited === true || entitlement === -1) continue;
      const left = numberOf(snapshot.remaining) ?? numberOf(snapshot.quota_remaining);
      const percentLeft =
        numberOf(snapshot.percent_remaining) ??
        (left !== undefined && entitlement !== undefined && entitlement > 0
          ? (left / entitlement) * 100
          : undefined);
      if (percentLeft === undefined) continue;
      // Only the share: the unit of `entitlement` on credit-billed accounts is not confirmed.
      windows.push(
        compact({
          id,
          label: COPILOT_LABELS[id] ?? id,
          usedPercent: 100 - percentLeft,
          resetsAt: instantOf(snapshot.quota_reset_at) ?? instantOf(reset),
        }),
      );
    }
    return ok(compact({ windows, plan }));
  },
};

/* ── Gemini Code Assist: POST /v1internal:retrieveUserQuota ── */

export const geminiCodeAssistAdapter: QuotaPollAdapter = {
  id: 'gemini:subscription',
  documented: false,
  // gemini-cli refreshes when its data is older than 30 s; 60 s is our floor.
  minIntervalMs: MINUTE,
  authoritative: true,
  supports: (c) => c.provider === 'gemini' && c.authType === 'subscription',
  async poll(conn, http) {
    // The CodeAssist project id the login stored in its blob (`u`).
    const project = stringOf(conn.account?.resource);
    if (!project) return unavailable('No CodeAssist project');
    const origin = originOf(conn.inferenceUrl) ?? CODE_ASSIST_BASE;
    const response = await http({
      url: `${origin}/v1internal:retrieveUserQuota`,
      method: 'POST',
      headers: {
        accept: 'application/json',
        ...inferenceHeaders('gemini-subscription', conn.secret, conn.authType),
      },
      body: JSON.stringify({ project }),
    });
    if (response.status !== 200) return failure(response);
    const body = rec(response.json);
    if (!body || !Array.isArray(body.buckets)) return ok({});
    // One window per model: the tightest bucket when a model has several.
    const byModel = new Map<string, QuotaWindowReading>();
    for (const raw of body.buckets) {
      const bucket = rec(raw);
      const model = stringOf(bucket?.modelId);
      const fraction = numberOf(bucket?.remainingFraction);
      if (!bucket || !model || fraction === undefined) continue;
      const usedPercent = (1 - fraction) * 100;
      const previous = byModel.get(model);
      if (previous && (previous.usedPercent ?? 0) >= usedPercent) continue;
      // An int64 in a string; the limit is derived as the client does.
      const remaining = numberOf(bucket.remainingAmount);
      const limit =
        remaining !== undefined && fraction > 0 ? Math.round(remaining / fraction) : undefined;
      byModel.set(
        model,
        compact({
          id: 'day',
          label: 'Daily requests',
          scope: model,
          usedPercent,
          remaining,
          limit,
          used: limit !== undefined && remaining !== undefined ? limit - remaining : undefined,
          unit: (remaining !== undefined ? 'requests' : undefined) as QuotaUnit | undefined,
          resetsAt: instantOf(bucket.resetTime),
        }),
      );
    }
    return ok({ windows: [...byModel.values()] });
  },
};

/* ── Kiro: awsJson GetUsageLimits ── */

const KIRO_USAGE_TARGET = 'AmazonCodeWhispererService.GetUsageLimits';
/** Copied from `KIRO_ORIGIN` in ../../routing/proxy/kiro-adapter.ts (not exported). */
const KIRO_ORIGIN = 'KIRO_CLI';
const KIRO_RESOURCE_TYPE = 'AGENTIC_REQUEST';

function kiroUsage(raw: Rec): { used?: number; limit?: number } {
  return {
    used: numberOf(raw.currentUsageWithPrecision) ?? numberOf(raw.currentUsage),
    limit: numberOf(raw.usageLimitWithPrecision) ?? numberOf(raw.usageLimit),
  };
}

function kiroWindow(
  base: { id: string; label: string; scope?: string },
  usage: { used?: number; limit?: number },
  resetsAt: string | undefined,
): QuotaWindowReading | null {
  const { used, limit } = usage;
  const usedPercent = percentOf(used, limit);
  if (used === undefined || limit === undefined || usedPercent === undefined) return null;
  return compact({
    ...base,
    used,
    limit,
    remaining: Math.max(0, limit - used),
    unit: 'credits' as const,
    usedPercent,
    resetsAt,
  });
}

export const kiroAdapter: QuotaPollAdapter = {
  id: 'kiro',
  documented: false,
  minIntervalMs: 5 * MINUTE,
  authoritative: true,
  supports: (c) => c.provider === 'kiro',
  async poll(conn, http, now) {
    const origin = originOf(conn.inferenceUrl) ?? KIRO_BASE_URL;
    // The Smithy client writes the input both to the query and to the body.
    // No `profileArn`: the login does not store one (Identity Center accounts
    // may need it and then answer 400/403, read as unavailable).
    const input: Record<string, string> = { origin: KIRO_ORIGIN, resourceType: KIRO_RESOURCE_TYPE };
    const response = await http({
      url: `${origin}/?${new URLSearchParams(input).toString()}`,
      method: 'POST',
      headers: buildKiroHeaders(conn.secret, KIRO_USAGE_TARGET),
      body: JSON.stringify(input),
    });
    const body = rec(response.json);
    if (response.status !== 200) {
      // awsJson errors come as 400 with `__type`; these two mean the account
      // or request cannot read usage, not that the service is failing.
      const type = stringOf(body?.__type) ?? '';
      if (response.status === 400 && /AccessDenied|Validation|FEATURE_NOT_SUPPORTED/i.test(type)) {
        return unavailable(`HTTP 400 ${type.split('#').pop() ?? ''}`.trim());
      }
      return failure(response);
    }
    if (!body) return ok({});
    const breakdowns = list(body.usageBreakdownList);
    const legacy = list(body.limits);
    if (!breakdowns.length && !legacy.length && !('nextDateReset' in body)) return ok({});
    // Credits turn over on the 1st, 00:00 UTC, when the answer gives no date.
    const reset = instantOf(body.nextDateReset) ?? nextMonthUtcIso(now);
    const windows: QuotaWindowReading[] = [];
    let spend: QuotaSpendReading | undefined;
    for (const raw of breakdowns) {
      const item = rec(raw);
      if (!item) continue;
      const scope = breakdowns.length > 1 ? stringOf(item.resourceType) : undefined;
      const itemReset = instantOf(item.nextDateReset) ?? reset;
      const window = kiroWindow(
        compact({ id: 'month', label: stringOf(item.displayName) ?? 'Monthly credits', scope }),
        kiroUsage(item),
        itemReset,
      );
      if (window) addWindow(windows, window);
      const trial = rec(item.freeTrialInfo);
      if (trial && trial.freeTrialStatus === 'ACTIVE') {
        const trialWindow = kiroWindow(
          compact({ id: 'trial', label: 'Free trial', scope }),
          kiroUsage(trial),
          instantOf(trial.freeTrialExpiry),
        );
        if (trialWindow) addWindow(windows, trialWindow);
      }
      for (const rawBonus of list(item.bonuses)) {
        const bonus = rec(rawBonus);
        const status = stringOf(bonus?.status);
        if (!bonus || (status !== undefined && status !== 'ACTIVE')) continue;
        const name = stringOf(bonus.displayName) ?? stringOf(bonus.bonusType) ?? 'Bonus';
        const bonusWindow = kiroWindow(
          { id: 'bonus', label: name, scope: stringOf(bonus.bonusType) ?? name },
          kiroUsage(bonus),
          instantOf(bonus.expiresAt),
        );
        if (bonusWindow) addWindow(windows, bonusWindow);
      }
      const charges = numberOf(item.overageCharges);
      if (charges !== undefined && charges > 0 && !spend) {
        // `overageCap` is in credits, not money: no spend limit is derived from it.
        spend = {
          amount: charges,
          currency: stringOf(item.currency)?.toUpperCase() ?? 'USD',
          resetsAt: itemReset,
          label: 'Overage this month',
        };
      }
    }
    if (!windows.length) {
      for (const raw of legacy) {
        const item = rec(raw);
        if (!item) continue;
        const used = numberOf(item.currentUsage);
        const limit = numberOf(item.totalUsageLimit);
        const usedPercent = numberOf(item.percentUsed) ?? percentOf(used, limit);
        if (usedPercent === undefined) continue;
        addWindow(
          windows,
          compact({
            id: 'month',
            label: 'Monthly usage',
            scope: legacy.length > 1 ? stringOf(item.type) : undefined,
            used,
            limit,
            usedPercent,
            resetsAt: reset,
          }),
        );
      }
    }
    const subscription = rec(body.subscriptionInfo);
    return ok(
      compact({
        windows,
        spend,
        plan: stringOf(subscription?.subscriptionTitle) ?? stringOf(subscription?.type),
      }),
    );
  },
};

/* ── Kimi Coding Plan: GET /coding/v1/usages ── */

const KIMI_WINDOWS: Array<[string, string, string]> = [
  ['limit_5h', '5h', '5-hour window'],
  ['limit_7d', '7d', 'Weekly'],
  ['limit_month_total', 'month', 'Monthly'],
  ['limit_month_code', 'month_code', 'Monthly (coding)'],
];

const KIMI_UNIT_MINUTES: Record<string, number> = {
  TIME_UNIT_MINUTE: 1,
  TIME_UNIT_HOUR: 60,
  TIME_UNIT_DAY: 1440,
};

/** The older format's `{limit, used | remaining, resetTime}`. */
function kimiLegacyWindow(id: string, raw: unknown): QuotaWindowReading | null {
  const detail = rec(raw);
  const limit = numberOf(detail?.limit);
  if (!detail || limit === undefined || limit <= 0) return null;
  const remaining = numberOf(detail.remaining);
  const used =
    numberOf(detail.used) ?? (remaining !== undefined ? Math.max(0, limit - remaining) : undefined);
  if (used === undefined) return null;
  return compact({
    id,
    label: windowLabel(id),
    used,
    limit,
    remaining: remaining ?? Math.max(0, limit - used),
    usedPercent: (used / limit) * 100,
    resetsAt: instantOf(detail.resetTime ?? detail.reset_time),
  });
}

export const kimiCodingAdapter: QuotaPollAdapter = {
  id: 'moonshot:subscription',
  documented: false,
  // The CLI only asks on `/usage`.
  minIntervalMs: 5 * MINUTE,
  authoritative: true,
  supports: (c) => c.provider === 'moonshot' && c.authType === 'subscription',
  async poll(conn, http) {
    const origin = originOf(conn.inferenceUrl) ?? 'https://api.kimi.com';
    const response = await http({
      url: `${origin}/coding/v1/usages`,
      // Thinker sends no client identity on Kimi inference, so none here.
      headers: bearer(conn.secret),
    });
    if (response.status !== 200) return failure(response);
    const body = rec(response.json);
    if (!body) return ok({});
    const windows: QuotaWindowReading[] = [];
    const reading: QuotaReading = {};
    let recognized = false;

    // Current format: a used ratio per pool.
    const usages = rec(body.usages);
    if (usages) {
      recognized = true;
      for (const [key, id, label] of KIMI_WINDOWS) {
        const raw = rec(usages[key]);
        // 0..1, sometimes as a string.
        const ratio = numberOf(raw?.used_ratio);
        if (!raw || ratio === undefined) continue;
        windows.push(
          compact({ id, label, usedPercent: ratio * 100, resetsAt: instantOf(raw.reset_time) }),
        );
      }
    }

    // Older format (kimi-cli <= 1.52): a weekly summary and windowed limits.
    const legacyLimits = list(body.limits);
    if (rec(body.usage) || legacyLimits.length) {
      recognized = true;
      for (const raw of legacyLimits) {
        const item = rec(raw);
        const span = rec(item?.window);
        const duration = numberOf(span?.duration);
        const perUnit = KIMI_UNIT_MINUTES[stringOf(span?.timeUnit) ?? ''];
        if (!item || duration === undefined || perUnit === undefined) continue;
        const window = kimiLegacyWindow(
          windowIdFromMinutes(duration * perUnit, 'window'),
          item.detail,
        );
        if (window) addWindow(windows, window);
      }
      const weekly = kimiLegacyWindow('7d', body.usage);
      if (weekly) addWindow(windows, weekly);
      const level = stringOf(rec(rec(body.user)?.membership)?.level);
      if (level) reading.plan = level.replace(/^LEVEL_/, '').toLowerCase();
    }

    // Extra Usage wallet: amounts in cents x 1,000,000.
    const wallet = rec(body.boosterWallet);
    if (wallet) {
      recognized = true;
      const walletBalance = rec(wallet.balance);
      const monthlyLimit = rec(wallet.monthlyChargeLimit);
      const monthlyUsed = rec(wallet.monthlyUsed);
      const currency = (
        stringOf(monthlyLimit?.currency) ??
        stringOf(monthlyUsed?.currency) ??
        'USD'
      ).toUpperCase();
      const left = numberOf(walletBalance?.amountLeft);
      const total = numberOf(walletBalance?.amount);
      if (walletBalance && total !== undefined && total > 0 && left !== undefined) {
        reading.balance = [{ amount: left / 1e8, currency, kind: 'prepaid', label: 'Extra Usage' }];
      }
      const usedCents = numberOf(monthlyUsed?.priceInCents);
      const limitCents = numberOf(monthlyLimit?.priceInCents);
      if (usedCents !== undefined) {
        reading.spend = compact({
          amount: usedCents / 100,
          currency,
          limit:
            wallet.monthlyChargeLimitEnabled === true && limitCents !== undefined && limitCents > 0
              ? limitCents / 100
              : undefined,
          label: 'Extra Usage this month',
        });
      }
    }
    if (!recognized) return ok({});
    reading.windows = windows;
    return ok(reading);
  },
};

/* ── Z.ai GLM Coding Plan: GET /api/monitor/usage/quota/limit ── */

/** `unit` of a limit: 3 = hours, 5 = months, 6 = weeks. */
const ZAI_UNIT_MINUTES: Record<number, number> = { 3: 60, 6: 10_080 };

function zaiWindowId(limit: Rec): { id: string; label: string; scope?: string } {
  const unit = numberOf(limit.unit);
  const count = numberOf(limit.number);
  const type = stringOf(limit.type) ?? '';
  if (unit === 5 && count !== undefined) {
    // The monthly one is the legacy MCP allowance, not the model quota.
    return {
      id: count === 1 ? 'month' : `${count}mo`,
      label: type === 'TIME_LIMIT' ? 'MCP monthly' : 'Monthly',
      ...(type === 'TIME_LIMIT' ? { scope: 'mcp' } : {}),
    };
  }
  const perUnit = unit !== undefined ? ZAI_UNIT_MINUTES[unit] : undefined;
  if (perUnit !== undefined && count !== undefined && count > 0) {
    const id = windowIdFromMinutes(count * perUnit, type || 'window');
    return { id, label: windowLabel(id) };
  }
  // No unit/number: the plugin's own (pre-credit) mapping by type.
  if (type === 'TOKENS_LIMIT') return { id: '5h', label: '5-hour window' };
  if (type === 'TIME_LIMIT') return { id: 'month', label: 'MCP monthly', scope: 'mcp' };
  const id = type ? type.toLowerCase() : 'limit';
  return { id, label: id };
}

const ZAI_UNITS: Record<string, QuotaUnit> = { CREDIT_LIMIT: 'credits', TOKENS_LIMIT: 'tokens' };
/** Authentication failures, answered as HTTP 200 with `success: false`. */
const ZAI_AUTH_CODES = new Set([401, 1000, 1001, 1002, 1003, 1004]);

/** The failure a Z.ai monitor answer carries, HTTP status and envelope alike. */
function zaiFailure(response: QuotaPollResponse): QuotaPollResult | null {
  if (response.status !== 200) return failure(response);
  const body = rec(response.json);
  if (!body) return null;
  const code = numberOf(body.code);
  if (body.success !== false && (code === undefined || code === 200 || code === 0)) return null;
  // The message is never kept: only the code.
  const message = `code ${code ?? 'unknown'}`;
  return code !== undefined && ZAI_AUTH_CODES.has(code)
    ? unavailable(message)
    : { status: 'error', message };
}

export const zaiCodingPlanAdapter: QuotaPollAdapter = {
  id: 'zai:subscription',
  documented: false,
  minIntervalMs: 5 * MINUTE,
  authoritative: true,
  supports: (c) => c.provider === 'zai' && c.authType === 'subscription',
  async poll(conn, http) {
    // api.z.ai, or open.bigmodel.cn for the China plan.
    const origin = originOf(conn.inferenceUrl) ?? 'https://api.z.ai';
    const url = `${origin}/api/monitor/usage/quota/limit`;
    const headersFor = (authorization: string) => ({
      accept: 'application/json',
      'content-type': 'application/json',
      authorization,
    });
    // The official plugin sends the bare key; third parties report Bearer
    // works too, so that is tried once when the bare key is not accepted.
    let response = await http({ url, headers: headersFor(conn.secret) });
    let failed = zaiFailure(response);
    if (failed?.status === 'unavailable') {
      response = await http({ url, headers: headersFor(`Bearer ${conn.secret}`) });
      failed = zaiFailure(response);
    }
    if (failed) return failed;
    const body = rec(response.json);
    const data = rec(body?.data) ?? body;
    if (!data || !Array.isArray(data.limits)) return ok({});
    const windows: QuotaWindowReading[] = [];
    for (const raw of data.limits) {
      const limit = rec(raw);
      if (!limit) continue;
      // `usage` is the cap, `currentValue` the consumption, `percentage` the share used.
      const cap = numberOf(limit.usage);
      const used = numberOf(limit.currentValue);
      const usedPercent = numberOf(limit.percentage) ?? percentOf(used, cap);
      if (usedPercent === undefined) continue;
      addWindow(
        windows,
        compact({
          ...zaiWindowId(limit),
          usedPercent,
          used,
          limit: cap,
          remaining: numberOf(limit.remaining),
          unit: ZAI_UNITS[stringOf(limit.type) ?? ''],
          // Epoch ms; absent while the window is idle.
          resetsAt: instantOf(limit.nextResetTime),
        }),
      );
    }
    return ok(compact({ windows, plan: stringOf(data.level) }));
  },
};

/* ── MiniMax: GET /v1/token_plan/remains (plan) and /account/query_balance (API) ── */

/** `base_resp` codes that mean "this credential cannot read it". */
const MINIMAX_UNAVAILABLE_CODES = new Set([1004, 2057, 2062]);

/** MiniMax reports errors in `base_resp`, often with HTTP 200. */
function minimaxFailure(response: QuotaPollResponse): QuotaPollResult | null {
  const code = numberOf(rec(rec(response.json)?.base_resp)?.status_code);
  if (code !== undefined && code !== 0) {
    const message = `base_resp ${code}`;
    return MINIMAX_UNAVAILABLE_CODES.has(code)
      ? unavailable(message)
      : { status: 'error', message };
  }
  return response.status === 200 ? null : failure(response);
}

function minimaxWindow(
  model: string | undefined,
  id: string,
  fields: { percentLeft: unknown; total: unknown; count: unknown; status: unknown; end: unknown },
): QuotaWindowReading | null {
  const state = numberOf(fields.status);
  // 3 = unlimited (or, with zero totals, a model outside the plan).
  if (state === 3) return null;
  const total = numberOf(fields.total);
  const count = numberOf(fields.count);
  // `*_usage_count` is ambiguous across versions; like the CLI, without a
  // percentage it is read as what is left.
  const percentLeft =
    numberOf(fields.percentLeft) ??
    (total !== undefined && total > 0 && count !== undefined ? (count / total) * 100 : undefined);
  if (percentLeft === undefined) return null;
  return compact({
    id,
    label: windowLabel(id),
    scope: model,
    usedPercent: 100 - percentLeft,
    resetsAt: instantOf(fields.end),
    status: (state === 2 ? 'exhausted' : undefined) as QuotaStatus | undefined,
  });
}

export const minimaxPlanAdapter: QuotaPollAdapter = {
  id: 'minimax:subscription',
  documented: false,
  minIntervalMs: 5 * MINUTE,
  authoritative: true,
  supports: (c) => c.provider === 'minimax' && c.authType === 'subscription',
  async poll(conn, http) {
    // An OAuth login names its regional host in the blob (`resource_url`);
    // it goes through the same allowlist as on inference.
    const resource = conn.oauth !== false ? stringOf(conn.account?.resource) : undefined;
    const origin =
      originOf(resource ? normalizeMinimaxSubscriptionBaseUrl(resource) : null) ??
      originOf(conn.inferenceUrl) ??
      'https://api.minimax.io';
    const response = await http({
      url: `${origin}/v1/token_plan/remains`,
      headers: bearer(conn.secret),
    });
    const failed = minimaxFailure(response);
    if (failed) return failed;
    const body = rec(response.json);
    if (!body || !Array.isArray(body.model_remains)) return ok({});
    const windows: QuotaWindowReading[] = [];
    for (const raw of body.model_remains) {
      const item = rec(raw);
      if (!item) continue;
      const model = stringOf(item.model_name);
      const start = numberOf(item.start_time);
      const end = numberOf(item.end_time);
      // 5 hours, or a week on the plans without the short window.
      const intervalId =
        start !== undefined && end !== undefined && end > start
          ? windowIdFromMinutes(Math.round((end - start) / MINUTE), '5h')
          : '5h';
      const interval = minimaxWindow(model, intervalId, {
        percentLeft: item.current_interval_remaining_percent,
        total: item.current_interval_total_count,
        count: item.current_interval_usage_count,
        status: item.current_interval_status,
        end: item.end_time,
      });
      if (interval) addWindow(windows, interval);
      const weekly = minimaxWindow(model, '7d', {
        percentLeft: item.current_weekly_remaining_percent,
        total: item.current_weekly_total_count,
        count: item.current_weekly_usage_count,
        status: item.current_weekly_status,
        end: item.weekly_end_time,
      });
      if (weekly) addWindow(windows, weekly);
    }
    return ok({ windows });
  },
};

export const minimaxBalanceAdapter: QuotaPollAdapter = {
  id: 'minimax:api_key',
  documented: false,
  minIntervalMs: 5 * MINUTE,
  authoritative: true,
  // Only pay-as-you-go keys (`sk-api-`) read the balance; plan keys do not.
  supports: (c) =>
    c.provider === 'minimax' &&
    c.authType === 'api_key' &&
    (!c.secret || c.secret.startsWith('sk-api-')),
  async poll(conn, http) {
    const origin = originOf(conn.inferenceUrl) ?? 'https://api.minimax.io';
    const response = await http({
      url: `${origin}/account/query_balance`,
      headers: bearer(conn.secret),
    });
    const failed = minimaxFailure(response);
    if (failed) return failed;
    const body = rec(response.json);
    const available = numberOf(body?.available_amount);
    if (!body || available === undefined) return ok({});
    // No currency field: USD on the global host, CNY on the China one.
    const currency = /minimaxi\.com$|\.cn$/i.test(new URL(origin).hostname) ? 'CNY' : 'USD';
    const balance: QuotaBalanceReading[] = [{ amount: available, currency, kind: 'total' }];
    for (const [field, kind] of [
      ['cash_balance', 'prepaid'],
      ['voucher_balance', 'granted'],
      ['credit_balance', 'credit_line'],
    ] as const) {
      const amount = numberOf(body[field]);
      if (amount !== undefined && amount !== 0) balance.push({ amount, currency, kind });
    }
    return ok({ balance, available: available > 0 });
  },
};

/* ── Command Code: GET /v1/whoami, /v1/billing/credits, /v1/billing/subscriptions ── */

function commandCodeWindow(id: string, raw: unknown): QuotaWindowReading | null {
  const window = rec(raw);
  const used = numberOf(window?.used);
  const cap = numberOf(window?.cap);
  const usedPercent = percentOf(used, cap);
  if (!window || used === undefined || cap === undefined || usedPercent === undefined) return null;
  return compact({
    id,
    label: windowLabel(id),
    used,
    limit: cap,
    remaining: Math.max(0, cap - used),
    unit: 'usd' as const,
    usedPercent,
    // Epoch ms (the CLI compares it with Date.now()).
    resetsAt: instantOf(window.resetAt),
  });
}

export const commandCodeAdapter: QuotaPollAdapter = {
  id: 'commandcode',
  documented: false,
  // The CLI reads these when `/usage` opens, never on a timer.
  minIntervalMs: 5 * MINUTE,
  authoritative: true,
  supports: (c) => c.provider === 'commandcode',
  async poll(conn, http) {
    const origin = originOf(conn.inferenceUrl) ?? 'https://api.commandcode.ai';
    // Thinker sends no client identity on the Provider API, so none here.
    const headers = bearer(conn.secret);
    // As the CLI does: who the key is first, since an organization's key
    // reads the organization's credits.
    const whoami = await http({ url: `${origin}/v1/whoami?limits=1`, headers });
    if (whoami.status !== 200) return failure(whoami);
    const who = rec(rec(whoami.json)?.data) ?? rec(whoami.json);
    const orgId = stringOf(rec(who?.org)?.id);
    const query = orgId ? `?orgId=${encodeURIComponent(orgId)}` : '';
    const response = await http({ url: `${origin}/v1/billing/credits${query}`, headers });
    if (response.status !== 200) return failure(response);
    const body = rec(response.json);
    const credits = rec(body?.credits) ?? rec(rec(body?.data)?.credits);
    if (!credits) return ok({});
    const windows: QuotaWindowReading[] = [];
    const limits = rec(credits.windowLimits);
    for (const [key, id] of [
      ['fiveHour', '5h'],
      ['weekly', '7d'],
    ] as const) {
      const window = commandCodeWindow(id, limits?.[key]);
      if (window) addWindow(windows, window);
    }
    // Spend limits an organization sets, org-wide or per model.
    for (const raw of list(who?.orgLimits)) {
      const item = rec(raw);
      const spent = numberOf(item?.spent);
      const cap = numberOf(item?.limit);
      const usedPercent = percentOf(spent, cap);
      if (!item || usedPercent === undefined) continue;
      const model = stringOf(item.modelLabel) ?? stringOf(item.model);
      addWindow(
        windows,
        compact({
          id: 'org-limit',
          label: model ? `Organization limit (${model})` : 'Organization limit',
          scope: stringOf(item.model),
          used: spent,
          limit: cap,
          unit: 'usd' as const,
          usedPercent,
          resetsAt: instantOf(item.resetAt),
          status: (item.exceeded === true ? 'exhausted' : undefined) as QuotaStatus | undefined,
        }),
      );
    }
    const balance: QuotaBalanceReading[] = [];
    let total: number | undefined;
    for (const [field, kind, label] of [
      ['monthlyCredits', 'included', 'Monthly credits'],
      ['purchasedCredits', 'purchased', 'Extra credits'],
      ['freeCredits', 'granted', 'Free credits'],
    ] as const) {
      const amount = numberOf(credits[field]);
      if (amount === undefined) continue;
      total = (total ?? 0) + amount;
      if (amount !== 0) balance.push({ amount, currency: 'USD', kind, label });
    }
    if (total !== undefined) balance.unshift({ amount: total, currency: 'USD', kind: 'total' });
    let plan = stringOf(credits.planId);
    try {
      const subscription = await http({
        url: `${origin}/v1/billing/subscriptions${query}`,
        headers,
      });
      const data = rec(rec(subscription.json)?.data);
      if (subscription.status === 200 && data) {
        const status = stringOf(data.status);
        plan = stringOf(data.planId) ?? plan;
        if (plan && status && status !== 'active') plan = `${plan} (${status})`;
      }
    } catch {
      // The plan name is a nicety.
    }
    return ok(compact({ windows, balance, plan }));
  },
};

/* ── Grok subscription: GET cli-chat-proxy.grok.com/v1/billing?format=credits ── */

/** A proto3 `Cent`: `{ val }` in US cents, `{}` when zero. */
function cents(value: unknown): number | undefined {
  const cent = rec(value);
  return cent ? (numberOf(cent.val) ?? 0) / 100 : undefined;
}

export const grokSubscriptionAdapter: QuotaPollAdapter = {
  id: 'xai:subscription',
  documented: false,
  // The CLI asks on every prompt; a gateway has no reason to.
  minIntervalMs: 5 * MINUTE,
  authoritative: true,
  supports: (c) => c.provider === 'xai' && c.authType === 'subscription',
  async poll(conn, http) {
    const origin = originOf(conn.inferenceUrl) ?? GROK_CLI_PROXY_BASE;
    const response = await http({
      url: `${origin}/v1/billing?format=credits`,
      // The Grok CLI headers of inference. The CLI also sends `x-userid`,
      // which the login does not store.
      headers: { ...bearer(conn.secret), ...GROK_CLI_HEADERS },
    });
    if (response.status !== 200) return failure(response);
    const config = rec(rec(response.json)?.config);
    if (!config) return ok({});
    const period = rec(config.currentPeriod);
    const resetsAt = instantOf(period?.end) ?? instantOf(config.billingPeriodEnd);
    const monthly = /MONTHLY/i.test(stringOf(period?.type) ?? '') || !period;
    const included = cents(config.monthlyLimit);
    const usedIncluded = cents(config.used);
    // proto3 leaves a zero percentage out: with a period and nothing else, it is 0.
    const usedPercent =
      numberOf(config.creditUsagePercent) ??
      percentOf(usedIncluded, included) ??
      (period ? 0 : undefined);
    const windows: QuotaWindowReading[] = [];
    if (usedPercent !== undefined) {
      windows.push(
        compact({
          id: monthly ? 'month' : '7d',
          label: monthly ? 'Monthly limit' : 'Weekly limit',
          usedPercent,
          resetsAt,
        }),
      );
    }
    const prepaid = cents(config.prepaidBalance);
    // An empty list clears a stale balance without reading as "no funds".
    const balance: QuotaBalanceReading[] =
      prepaid !== undefined && prepaid > 0
        ? [{ amount: prepaid, currency: 'USD', kind: 'prepaid', label: 'Extra usage credits' }]
        : [];
    const onDemandUsed = cents(config.onDemandUsed);
    const onDemandCap = cents(config.onDemandCap);
    const spend: QuotaSpendReading | undefined =
      onDemandUsed !== undefined && (onDemandUsed > 0 || (onDemandCap ?? 0) > 0)
        ? compact({
            amount: onDemandUsed,
            currency: 'USD',
            limit: onDemandCap !== undefined && onDemandCap > 0 ? onDemandCap : undefined,
            resetsAt,
            label: 'On-demand usage',
          })
        : undefined;
    return ok(compact({ windows, balance, spend }));
  },
};

/* ── Kilo: GET api.kilo.ai/api/profile/balance ── */

export const kiloAdapter: QuotaPollAdapter = {
  id: 'kilo',
  documented: false,
  // The extension only reads it when the profile opens.
  minIntervalMs: 5 * MINUTE,
  authoritative: true,
  supports: (c) => c.provider === 'kilo' && c.authType === 'api_key',
  async poll(conn, http) {
    const origin = originOf(conn.inferenceUrl) ?? 'https://api.kilo.ai';
    const response = await http({
      url: `${origin}/api/profile/balance`,
      headers: bearer(conn.secret),
    });
    if (response.status !== 200) return failure(response);
    const body = rec(response.json);
    const amount = numberOf(body?.balance) ?? numberOf(rec(body?.data)?.balance);
    if (amount === undefined) return ok({});
    return ok({
      balance: [{ amount, currency: 'USD', kind: 'total' }],
      available: amount > 0,
    });
  },
};

/* ── Fastino / Pioneer: GET /v1/billing/ledger/balance (+ team usage) ── */

export const pioneerAdapter: QuotaPollAdapter = {
  id: 'pioneer',
  documented: false,
  // The CLI reads it on demand (`fastino billing status`).
  minIntervalMs: 5 * MINUTE,
  authoritative: true,
  supports: (c) => c.provider === 'pioneer' && c.authType === 'api_key',
  async poll(conn, http, now) {
    const origin = originOf(conn.inferenceUrl) ?? 'https://api.fastino.ai';
    // `X-API-Key`, as on inference. Never the CLI's `X-Fastino-Client*`
    // headers: Thinker is not the CLI, and the server can switch CLIs off.
    const headers = {
      accept: 'application/json',
      ...pick(inferenceHeaders('pioneer', conn.secret, conn.authType), ['x-api-key']),
    };
    const response = await http({ url: `${origin}/v1/billing/ledger/balance`, headers });
    if (response.status !== 200) return failure(response);
    const body = rec(response.json);
    const total = numberOf(body?.total) ?? numberOf(rec(body?.data)?.total);
    if (total === undefined) return ok({});
    const reading: QuotaReading = {
      balance: [{ amount: total, currency: 'USD', kind: 'total' }],
      available: total > 0,
    };
    try {
      // Spend of the current month (UTC), in cents; a viewer key may get 403.
      const teams = await http({ url: `${origin}/v1/teams`, headers });
      const team = teams.status === 200 ? rec(list(rec(teams.json)?.teams)[0]) : null;
      const teamId =
        stringOf(team?.id) ?? (numberOf(team?.id) !== undefined ? String(team?.id) : undefined);
      if (teamId) {
        const usage = await http({
          url: `${origin}/v1/billing/team/${encodeURIComponent(teamId)}/usage`,
          headers,
        });
        const usedCents = usage.status === 200 ? numberOf(rec(usage.json)?.total_usage) : undefined;
        if (usedCents !== undefined) {
          reading.spend = {
            amount: usedCents / 100,
            currency: 'USD',
            resetsAt: nextMonthUtcIso(now),
            label: 'Team usage this month',
          };
        }
      }
    } catch {
      // The month's spend is a nicety.
    }
    return ok(reading);
  },
};

export const CLIENT_ADAPTERS: QuotaPollAdapter[] = [
  claudeSubscriptionAdapter,
  codexSubscriptionAdapter,
  copilotAdapter,
  geminiCodeAssistAdapter,
  kiroAdapter,
  kimiCodingAdapter,
  zaiCodingPlanAdapter,
  minimaxPlanAdapter,
  minimaxBalanceAdapter,
  commandCodeAdapter,
  grokSubscriptionAdapter,
  kiloAdapter,
  pioneerAdapter,
];
