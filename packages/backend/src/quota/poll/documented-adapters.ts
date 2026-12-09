/**
 * Quota adapters for usage endpoints the provider documents and that answer
 * to the credential the connection already holds. Each one sends a GET to the
 * provider's own host and turns the answer into a QuotaReading. Parsers are
 * tolerant: a missing or renamed field drops that number, never the poll.
 *
 * Sources: the "Cotas, créditos e saldo" section of each dossier under
 * docs/externos/ (sub-opencode-go, sub-ollama-cloud, api-mistral, sub-mistral,
 * sub-xiaomi, api-xiaomi, api-deepseek, api-moonshot, api-atlascloud,
 * api-openrouter, api-requesty, api-fireworks, api-huggingface).
 */
import type {
  QuotaBalanceReading,
  QuotaReading,
  QuotaStatus,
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
  type QuotaPollResult,
  type Rec,
} from './quota-poll.types';
import { openaiAdminAdapter } from './openai-admin-adapter';

const MINUTE = 60_000;

const ok = (reading: QuotaReading): QuotaPollResult => ({ status: 'ok', reading });

function compact<T extends object>(value: T): T {
  for (const key of Object.keys(value) as Array<keyof T>) {
    if (value[key] === undefined) delete value[key];
  }
  return value;
}

/* ── OpenCode Go: GET /inference/go/v1/usage ── */

const GO_WINDOWS: Array<[string, string, string]> = [
  ['rolling', '5h', '5-hour window'],
  ['weekly', '7d', 'Weekly'],
  ['monthly', 'month', 'Monthly'],
];

export const opencodeGoAdapter: QuotaPollAdapter = {
  id: 'opencode-go',
  documented: true,
  minIntervalMs: MINUTE,
  authoritative: true,
  // A Console login or a pasted API key: the route takes either.
  supports: (c) => c.provider === 'opencode-go',
  async poll(conn, http) {
    const origin = originOf(conn.inferenceUrl) ?? 'https://opencode.ai';
    const response = await http({
      url: `${origin}/inference/go/v1/usage`,
      headers: bearer(conn.secret, {
        ...(conn.identityHeaders ?? {}),
        // A Console login names its workspace; a pasted API key needs nothing.
        ...(conn.oauth && conn.account?.orgId ? { 'x-opencode-org-id': conn.account.orgId } : {}),
      }),
    });
    if (response.status !== 200) return failure(response);
    const usage = rec(rec(response.json)?.usage);
    const windows: QuotaWindowReading[] = [];
    for (const [key, id, label] of GO_WINDOWS) {
      const raw = rec(usage?.[key]);
      const percent = numberOf(raw?.percent);
      if (!raw || percent === undefined) continue;
      windows.push(
        compact({
          id,
          label,
          usedPercent: percent,
          resetsAt: instantOf(raw.resetsAt),
          status: (raw.status === 'rate-limited' ? 'exhausted' : undefined) as
            QuotaStatus | undefined,
        }),
      );
    }
    return ok({ windows });
  },
};

/* ── Ollama Cloud: GET /api/balance ── */

export const ollamaCloudAdapter: QuotaPollAdapter = {
  id: 'ollama-cloud',
  documented: true,
  // 10 requests a minute per user across all keys.
  minIntervalMs: MINUTE,
  authoritative: true,
  supports: (c) => c.provider === 'ollama-cloud',
  async poll(conn, http) {
    const response = await http({
      url: 'https://ollama.com/api/balance',
      headers: bearer(conn.secret),
    });
    if (response.status !== 200) return failure(response);
    const body = rec(response.json);
    const included = rec(body?.included);
    const windows: QuotaWindowReading[] = [];
    const balance: QuotaBalanceReading[] = [];
    const includedBalance = numberOf(included?.balance_usd);
    const allowance = numberOf(included?.allowance_usd);
    if (includedBalance !== undefined) {
      balance.push({ amount: includedBalance, currency: 'USD', kind: 'included' });
      if (allowance !== undefined && allowance > 0) {
        const used = Math.max(0, allowance - includedBalance);
        windows.push(
          compact({
            id: 'month',
            label: 'Included credits',
            used,
            limit: allowance,
            remaining: includedBalance,
            unit: 'usd' as const,
            usedPercent: (used / allowance) * 100,
            resetsAt: instantOf(rec(included?.period)?.until),
          }),
        );
      }
    }
    // Older Pro/Max plans: session and weekly windows as a percentage left.
    for (const [key, id, label] of [
      ['session', 'session', 'Session'],
      ['weekly', '7d', 'Weekly'],
    ] as const) {
      const raw = rec(included?.[key]);
      const remaining = numberOf(raw?.remaining_percent);
      if (remaining === undefined) continue;
      windows.push(
        compact({ id, label, usedPercent: 100 - remaining, resetsAt: instantOf(raw?.resets_at) }),
      );
    }
    const purchased = numberOf(rec(body?.purchased)?.balance_usd);
    if (purchased !== undefined) {
      balance.push({ amount: purchased, currency: 'USD', kind: 'purchased' });
    }
    return ok({ windows, balance });
  },
};

/* ── Mistral (API and Vibe): GET /v1/billing/budget (beta) ── */

export const mistralAdapter: QuotaPollAdapter = {
  id: 'mistral',
  documented: true,
  minIntervalMs: MINUTE,
  supports: (c) => c.provider === 'mistral',
  async poll(conn, http) {
    const headers = bearer(conn.secret, conn.identityHeaders ?? {});
    const response = await http({ url: 'https://api.mistral.ai/v1/billing/budget', headers });
    // 403: the key's owner lacks `see_org_inference_usage`.
    if (response.status !== 200) return failure(response);
    const body = rec(response.json);
    const windows: QuotaWindowReading[] = [];
    for (const [key, id, label] of [
      ['api_budget', 'api', 'API budget'],
      ['vibe_budget', 'vibe', 'Vibe budget'],
    ] as const) {
      const raw = rec(body?.[key]);
      const percent = numberOf(raw?.usage_percentage);
      if (!raw || percent === undefined) continue;
      const limit = numberOf(raw.initial_budget);
      const currency = stringOf(raw.currency)?.toUpperCase();
      windows.push(
        compact({
          id,
          label: currency && limit !== undefined ? `${label} (${limit} ${currency})` : label,
          usedPercent: percent,
          resetsAt: instantOf(raw.reset_at),
        }),
      );
    }
    let plan: string | undefined;
    try {
      const subscription = await http({
        url: 'https://api.mistral.ai/v1/billing/subscription',
        headers,
      });
      if (subscription.status === 200) plan = stringOf(rec(subscription.json)?.plan_name);
    } catch {
      // The plan name is a nicety.
    }
    return ok(compact({ windows, plan }));
  },
};

/* ── Xiaomi MiMo Token Plan: GET /v1/platform/token_plan (inference host) ── */

export const mimoTokenPlanAdapter: QuotaPollAdapter = {
  id: 'xiaomi:subscription',
  documented: true,
  minIntervalMs: MINUTE,
  authoritative: true,
  supports: (c) => c.provider === 'xiaomi' && c.authType === 'subscription',
  async poll(conn, http) {
    // The plan lives on the regional host the key was issued for.
    const origin = originOf(conn.inferenceUrl);
    if (!origin) return { status: 'unavailable', message: 'No inference host' };
    const response = await http({
      url: `${origin}/v1/platform/token_plan`,
      headers: bearer(conn.secret),
    });
    if (response.status !== 200) return failure(response);
    const body = rec(response.json);
    const quota = rec(body?.quota);
    const total = numberOf(quota?.total_credits);
    const used = numberOf(quota?.used_credits);
    const remaining = numberOf(quota?.remaining_credits);
    const windows: QuotaWindowReading[] = [];
    if (total !== undefined && (used !== undefined || remaining !== undefined)) {
      const spent = used ?? Math.max(0, total - (remaining ?? 0));
      windows.push(
        compact({
          id: 'period',
          label: 'Plan credits',
          used: spent,
          limit: total,
          remaining: remaining ?? Math.max(0, total - spent),
          unit: 'credits' as const,
          usedPercent: total > 0 ? (spent / total) * 100 : undefined,
          resetsAt: instantOf(rec(body?.period)?.end_at),
        }),
      );
    }
    return ok(compact({ windows, plan: stringOf(body?.plan_code) }));
  },
};

/* ── Balance endpoints of prepaid APIs ── */

function balanceInfos(
  body: Rec | null,
  totalField: string,
  parts: Array<[string, QuotaBalanceReading['kind']]>,
): QuotaBalanceReading[] {
  const infos = Array.isArray(body?.balance_infos) ? body.balance_infos : [];
  const balance: QuotaBalanceReading[] = [];
  for (const raw of infos) {
    const info = rec(raw);
    const currency = stringOf(info?.currency)?.toUpperCase() ?? 'USD';
    const total = numberOf(info?.[totalField]);
    if (!info || total === undefined) continue;
    balance.push({ amount: total, currency, kind: 'total' });
    for (const [field, kind] of parts) {
      const amount = numberOf(info[field]);
      if (amount !== undefined && amount !== 0) balance.push({ amount, currency, kind });
    }
  }
  return balance;
}

export const deepseekAdapter: QuotaPollAdapter = {
  id: 'deepseek',
  documented: true,
  minIntervalMs: MINUTE,
  authoritative: true,
  supports: (c) => c.provider === 'deepseek' && c.authType === 'api_key',
  async poll(conn, http) {
    const origin = originOf(conn.inferenceUrl) ?? 'https://api.deepseek.com';
    const response = await http({ url: `${origin}/user/balance`, headers: bearer(conn.secret) });
    if (response.status !== 200) return failure(response);
    const body = rec(response.json);
    return ok(
      compact({
        balance: balanceInfos(body, 'total_balance', [
          ['granted_balance', 'granted'],
          ['topped_up_balance', 'prepaid'],
        ]),
        available: typeof body?.is_available === 'boolean' ? body.is_available : undefined,
      }),
    );
  },
};

export const xiaomiApiAdapter: QuotaPollAdapter = {
  id: 'xiaomi:api_key',
  documented: true,
  minIntervalMs: MINUTE,
  authoritative: true,
  supports: (c) => c.provider === 'xiaomi' && c.authType === 'api_key',
  async poll(conn, http) {
    const origin = originOf(conn.inferenceUrl) ?? 'https://api.xiaomimimo.com';
    const response = await http({
      url: `${origin}/v1/platform/balance`,
      headers: bearer(conn.secret),
    });
    if (response.status !== 200) return failure(response);
    const body = rec(response.json);
    return ok(
      compact({
        balance: balanceInfos(body, 'total_available', [
          ['cash_balance', 'prepaid'],
          ['gift_balance', 'granted'],
          ['credit_available', 'credit_line'],
        ]),
        available: typeof body?.is_available === 'boolean' ? body.is_available : undefined,
      }),
    );
  },
};

export const moonshotAdapter: QuotaPollAdapter = {
  id: 'moonshot:api_key',
  documented: true,
  minIntervalMs: MINUTE,
  authoritative: true,
  supports: (c) => c.provider === 'moonshot' && c.authType === 'api_key',
  async poll(conn, http) {
    const origin = originOf(conn.inferenceUrl) ?? 'https://api.moonshot.ai';
    const response = await http({
      url: `${origin}/v1/users/me/balance`,
      headers: bearer(conn.secret),
    });
    if (response.status !== 200) return failure(response);
    const body = rec(response.json);
    const data = rec(body?.data) ?? body;
    const available = numberOf(data?.available_balance);
    if (available === undefined) return ok({});
    // The China platform bills in CNY; the international one in USD.
    const currency = /\.cn$/i.test(new URL(origin).hostname) ? 'CNY' : 'USD';
    const balance: QuotaBalanceReading[] = [{ amount: available, currency, kind: 'total' }];
    const cash = numberOf(data?.cash_balance);
    const voucher = numberOf(data?.voucher_balance);
    if (cash !== undefined && cash !== 0) balance.push({ amount: cash, currency, kind: 'prepaid' });
    if (voucher !== undefined && voucher !== 0) {
      balance.push({ amount: voucher, currency, kind: 'granted' });
    }
    return ok({ balance, available: available > 0 });
  },
};

/** Atlas Cloud `Money`: `{ value: "125.500000", currency: "usd" }`. */
function money(value: unknown): { amount: number; currency: string } | null {
  const m = rec(value);
  const amount = numberOf(m?.value);
  return amount === undefined
    ? null
    : { amount, currency: stringOf(m?.currency)?.toUpperCase() ?? 'USD' };
}

export const atlasCloudAdapter: QuotaPollAdapter = {
  id: 'atlascloud',
  documented: true,
  minIntervalMs: MINUTE,
  authoritative: true,
  supports: (c) => c.provider === 'atlascloud' && c.authType === 'api_key',
  async poll(conn, http) {
    const origin = originOf(conn.inferenceUrl) ?? 'https://api.atlascloud.ai';
    const response = await http({
      url: `${origin}/public/v1/balance`,
      headers: bearer(conn.secret),
    });
    // 403: the key cannot read the account balance (not an invalid key).
    if (response.status !== 200) return failure(response);
    const body = rec(response.json);
    const data = rec(body?.data) ?? body;
    const balance: QuotaBalanceReading[] = [];
    for (const [field, kind] of [
      ['available', 'total'],
      ['cash', 'prepaid'],
      ['bonus', 'granted'],
      ['subscription_bonus', 'included'],
    ] as const) {
      const m = money(data?.[field]);
      if (m && (kind === 'total' || m.amount !== 0)) balance.push({ ...m, kind });
    }
    const overdraft = money(rec(data?.credit_grant)?.remaining_overdraft);
    if (overdraft && overdraft.amount !== 0) balance.push({ ...overdraft, kind: 'credit_line' });
    const total = balance.find((b) => b.kind === 'total');
    return ok(compact({ balance, available: total ? total.amount > 0 : undefined }));
  },
};

/* ── OpenRouter: GET /api/v1/key ── */

export const openrouterAdapter: QuotaPollAdapter = {
  id: 'openrouter',
  documented: true,
  minIntervalMs: MINUTE,
  supports: (c) => c.provider === 'openrouter' && c.authType === 'api_key',
  async poll(conn, http, now) {
    const origin = originOf(conn.inferenceUrl) ?? 'https://openrouter.ai';
    const response = await http({ url: `${origin}/api/v1/key`, headers: bearer(conn.secret) });
    if (response.status !== 200) return failure(response);
    const data = rec(rec(response.json)?.data) ?? rec(response.json);
    const windows: QuotaWindowReading[] = [];
    const limit = numberOf(data?.limit);
    const remaining = numberOf(data?.limit_remaining);
    const budget = rec(data?.effective_budget);
    if (limit !== undefined && limit > 0 && remaining !== undefined) {
      const used = Math.max(0, limit - remaining);
      windows.push(
        compact({
          id: 'key-limit',
          label: 'Key limit',
          used,
          limit,
          remaining,
          unit: 'usd' as const,
          usedPercent: (used / limit) * 100,
          resetsAt: instantOf(budget?.resets_at),
        }),
      );
    }
    const budgetLimit = numberOf(budget?.limit_usd);
    const budgetLeft = numberOf(budget?.remaining_usd);
    if (
      budgetLimit !== undefined &&
      budgetLimit > 0 &&
      budgetLeft !== undefined &&
      !windows.length
    ) {
      const used = Math.max(0, budgetLimit - budgetLeft);
      windows.push(
        compact({
          id: 'budget',
          label: `Budget${stringOf(budget?.scope) ? ` (${String(budget?.scope)})` : ''}`,
          used,
          limit: budgetLimit,
          remaining: budgetLeft,
          unit: 'usd' as const,
          usedPercent: (used / budgetLimit) * 100,
          resetsAt: instantOf(budget?.resets_at),
        }),
      );
    }
    const free = rec(data?.free_model_daily_requests);
    const freeLimit = numberOf(free?.limit);
    const freeUsed = numberOf(free?.used);
    if (freeLimit !== undefined && freeLimit > 0 && freeUsed !== undefined) {
      const day = 24 * 60 * MINUTE;
      windows.push({
        id: 'day',
        label: 'Free models per day',
        scope: 'free',
        used: freeUsed,
        limit: freeLimit,
        remaining: numberOf(free?.remaining) ?? Math.max(0, freeLimit - freeUsed),
        unit: 'requests',
        usedPercent: (freeUsed / freeLimit) * 100,
        // The free daily allowance turns over at 00:00 UTC.
        resetsAt: new Date(now - (now % day) + day).toISOString(),
      });
    }
    const monthly = numberOf(data?.usage_monthly);
    return ok(
      compact({
        windows,
        spend:
          monthly !== undefined
            ? { amount: monthly, currency: 'USD', label: 'Spent this month (key)' }
            : undefined,
        plan: data?.is_free_tier === true ? 'free tier' : undefined,
      }),
    );
  },
};

/* ── Requesty: GET api-v2.requesty.ai/v1/manage/apikey/self ── */

export const requestyAdapter: QuotaPollAdapter = {
  id: 'requesty',
  documented: true,
  minIntervalMs: MINUTE,
  supports: (c) => c.provider === 'requesty' && c.authType === 'api_key',
  async poll(conn, http, now) {
    const response = await http({
      url: 'https://api-v2.requesty.ai/v1/manage/apikey/self',
      headers: bearer(conn.secret),
    });
    if (response.status !== 200) return failure(response);
    const body = rec(response.json);
    const spend = numberOf(body?.monthly_spend);
    const limit = numberOf(body?.monthly_limit);
    if (spend === undefined) return ok({});
    const resetsAt = nextMonthUtcIso(now);
    // A limit of 0 means unlimited.
    const capped = limit !== undefined && limit > 0;
    return ok({
      spend: compact({
        amount: spend,
        currency: 'USD',
        limit: capped ? limit : undefined,
        resetsAt,
        label: 'Spent this month (key)',
      }),
      windows: capped
        ? [
            {
              id: 'month',
              label: 'Monthly key limit',
              used: spend,
              limit,
              remaining: Math.max(0, limit - spend),
              unit: 'usd',
              usedPercent: (spend / limit) * 100,
              resetsAt,
            },
          ]
        : [],
    });
  },
};

/* ── Fireworks: GET /v1/accounts, /v1/accounts/{id}, /v1/accounts/{id}/quotas ── */

const FIREWORKS_OK_STATES = new Set([
  '',
  'UNSUSPENDED',
  'STATE_UNSPECIFIED',
  'SUSPEND_STATE_UNSPECIFIED',
]);

export const fireworksAdapter: QuotaPollAdapter = {
  id: 'fireworks',
  documented: true,
  minIntervalMs: 5 * MINUTE,
  supports: (c) => c.provider === 'fireworks' && c.authType === 'api_key',
  async poll(conn, http) {
    const base = 'https://api.fireworks.ai/v1';
    const headers = bearer(conn.secret);
    const list = await http({ url: `${base}/accounts`, headers });
    if (list.status !== 200) return failure(list);
    const accounts = rec(list.json)?.accounts;
    const first = Array.isArray(accounts) ? rec(accounts[0]) : null;
    // `name` is `accounts/<id>`.
    const name = stringOf(first?.name);
    if (!name) return { status: 'unavailable', message: 'No account' };
    const path = name.startsWith('accounts/') ? name : `accounts/${name}`;
    const reading: QuotaReading = {};
    const account = await http({ url: `${base}/${path}`, headers });
    const info = account.status === 200 ? rec(account.json) : first;
    const state = stringOf(info?.suspendState) ?? '';
    reading.available = FIREWORKS_OK_STATES.has(state);
    if (!reading.available) reading.plan = state;
    const quotas = await http({ url: `${base}/${path}/quotas`, headers });
    if (quotas.status === 200) {
      const items = rec(quotas.json)?.quotas;
      for (const raw of Array.isArray(items) ? items : []) {
        const quota = rec(raw);
        if (!quota || !/monthly-spend-usd/.test(String(quota.name ?? quota.id ?? ''))) continue;
        const limit = numberOf(quota.value);
        const usage = numberOf(quota.usage);
        if (limit === undefined || limit <= 0 || usage === undefined) continue;
        // The unit of `usage` is not documented: only the share is shown.
        reading.windows = [
          { id: 'month', label: 'Monthly spend limit', usedPercent: (usage / limit) * 100 },
        ];
      }
    }
    return ok(reading);
  },
};

/* ── Hugging Face: GET huggingface.co/api/settings/billing/credits ── */

const HF_KINDS: Record<string, QuotaBalanceReading['kind']> = {
  included: 'included',
  purchased: 'purchased',
  granted: 'granted',
};

export const huggingfaceAdapter: QuotaPollAdapter = {
  id: 'huggingface',
  documented: true,
  minIntervalMs: 5 * MINUTE,
  authoritative: true,
  supports: (c) => c.provider === 'huggingface' && c.authType === 'api_key',
  async poll(conn, http) {
    const response = await http({
      url: 'https://huggingface.co/api/settings/billing/credits',
      headers: bearer(conn.secret),
    });
    // 401/403: the token lacks the "read billing" permission.
    if (response.status !== 200) return failure(response);
    const body = rec(response.json);
    const balance: QuotaBalanceReading[] = [];
    const total = numberOf(body?.balanceUsd);
    if (total !== undefined) balance.push({ amount: total, currency: 'USD', kind: 'total' });
    for (const raw of Array.isArray(body?.balances) ? body.balances : []) {
      const item = rec(raw);
      const amount = numberOf(item?.balanceUsd);
      if (!item || amount === undefined) continue;
      balance.push({
        amount,
        currency: 'USD',
        kind: HF_KINDS[String(item.type)] ?? 'granted',
        ...(stringOf(item.name) ? { label: stringOf(item.name) } : {}),
      });
    }
    return ok(compact({ balance, plan: stringOf(body?.billingMode) }));
  },
};

export const DOCUMENTED_ADAPTERS: QuotaPollAdapter[] = [
  openaiAdminAdapter,
  opencodeGoAdapter,
  ollamaCloudAdapter,
  mistralAdapter,
  mimoTokenPlanAdapter,
  deepseekAdapter,
  xiaomiApiAdapter,
  moonshotAdapter,
  atlasCloudAdapter,
  openrouterAdapter,
  requestyAdapter,
  fireworksAdapter,
  huggingfaceAdapter,
];
