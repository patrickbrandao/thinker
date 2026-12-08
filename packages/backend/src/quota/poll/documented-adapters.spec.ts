import {
  atlasCloudAdapter,
  deepseekAdapter,
  DOCUMENTED_ADAPTERS,
  fireworksAdapter,
  huggingfaceAdapter,
  mimoTokenPlanAdapter,
  mistralAdapter,
  moonshotAdapter,
  ollamaCloudAdapter,
  opencodeGoAdapter,
  openrouterAdapter,
  requestyAdapter,
  xiaomiApiAdapter,
} from './documented-adapters';
import type {
  QuotaPollAdapter,
  QuotaPollConnection,
  QuotaPollRequest,
  QuotaPollResponse,
} from './quota-poll.types';

const NOW = Date.parse('2026-12-07T12:00:00Z');

type Route = { status?: number; json?: unknown; headers?: Record<string, string> };

function fakeHttp(routes: Record<string, Route>) {
  const requests: QuotaPollRequest[] = [];
  const http = async (request: QuotaPollRequest): Promise<QuotaPollResponse> => {
    requests.push(request);
    const route = routes[request.url];
    if (!route) return { status: 404, json: null, text: '', headers: new Headers() };
    return {
      status: route.status ?? 200,
      json: route.json ?? null,
      text: JSON.stringify(route.json ?? null),
      headers: new Headers(route.headers ?? {}),
    };
  };
  return { http, requests };
}

function conn(provider: string, extra: Partial<QuotaPollConnection> = {}): QuotaPollConnection {
  return { provider, authType: 'api_key', secret: 'test-key', ...extra };
}

async function run(
  adapter: QuotaPollAdapter,
  connection: QuotaPollConnection,
  routes: Record<string, Route>,
) {
  const { http, requests } = fakeHttp(routes);
  const result = await adapter.poll(connection, http, NOW);
  return { result, requests };
}

describe('documented quota adapters', () => {
  it('every adapter is marked documented and never polls faster than once a minute', () => {
    expect(DOCUMENTED_ADAPTERS).toHaveLength(12);
    for (const adapter of DOCUMENTED_ADAPTERS) {
      expect(adapter.documented).toBe(true);
      expect(adapter.minIntervalMs).toBeGreaterThanOrEqual(60_000);
    }
  });

  describe('OpenCode Go', () => {
    const url = 'https://opencode.ai/inference/go/v1/usage';
    const usage = {
      usage: {
        rolling: { status: 'ok', percent: 12, resetsAt: '2026-12-07T15:00:00Z' },
        weekly: { status: 'rate-limited', percent: 100, resetsAt: '2026-12-14T00:00:00Z' },
        monthly: { status: 'ok', percent: 40, resetsAt: '2027-01-01T00:00:00Z' },
      },
    };

    it('reads the three windows with a pasted API key (no organization header)', async () => {
      const { result, requests } = await run(
        opencodeGoAdapter,
        conn('opencode-go', { authType: 'subscription' }),
        { [url]: { json: usage } },
      );
      expect(requests[0]?.headers?.authorization).toBe('Bearer test-key');
      expect(requests[0]?.headers?.['x-opencode-org-id']).toBeUndefined();
      expect(result.status).toBe('ok');
      expect(result.reading?.windows?.map((w) => [w.id, w.usedPercent, w.status])).toEqual([
        ['5h', 12, undefined],
        ['7d', 100, 'exhausted'],
        ['month', 40, undefined],
      ]);
      expect(result.reading?.windows?.[0]?.resetsAt).toBe('2026-12-07T15:00:00.000Z');
    });

    it('names the workspace of a Console login', async () => {
      const { requests } = await run(
        opencodeGoAdapter,
        conn('opencode-go', {
          authType: 'subscription',
          oauth: true,
          account: { orgId: 'org_1', resource: 'org_1' },
        }),
        { [url]: { json: usage } },
      );
      expect(requests[0]?.headers?.['x-opencode-org-id']).toBe('org_1');
    });

    it('a workspace without Go (403) is unavailable, not an error', async () => {
      const { result } = await run(opencodeGoAdapter, conn('opencode-go'), {
        [url]: { status: 403 },
      });
      expect(result.status).toBe('unavailable');
    });

    it('a 429 carries the wait asked by the provider', async () => {
      const { result } = await run(opencodeGoAdapter, conn('opencode-go'), {
        [url]: { status: 429, headers: { 'retry-after': '30' } },
      });
      expect(result).toMatchObject({ status: 'error', retryAfterMs: 30_000 });
    });

    it('an unexpected body yields no windows', async () => {
      const { result } = await run(opencodeGoAdapter, conn('opencode-go'), {
        [url]: { json: { usage: 'soon' } },
      });
      expect(result).toEqual({ status: 'ok', reading: { windows: [] } });
    });
  });

  it('Ollama Cloud: included allowance, legacy windows and purchased balance', async () => {
    const { result, requests } = await run(ollamaCloudAdapter, conn('ollama-cloud'), {
      'https://ollama.com/api/balance': {
        json: {
          included: {
            balance_usd: 15,
            allowance_usd: 20,
            period: { until: '2027-01-01T00:00:00Z' },
            session: { remaining_percent: 70, resets_at: '2026-12-07T17:00:00Z' },
          },
          purchased: { balance_usd: 3.5 },
        },
      },
    });
    expect(requests[0]?.headers?.authorization).toBe('Bearer test-key');
    const month = result.reading?.windows?.find((w) => w.id === 'month');
    expect(month).toMatchObject({ used: 5, limit: 20, usedPercent: 25, unit: 'usd' });
    expect(result.reading?.windows?.find((w) => w.id === 'session')?.usedPercent).toBe(30);
    expect(result.reading?.balance).toEqual([
      { amount: 15, currency: 'USD', kind: 'included' },
      { amount: 3.5, currency: 'USD', kind: 'purchased' },
    ]);
  });

  it('Mistral: budgets as a share, plan name from the subscription route', async () => {
    const { result } = await run(mistralAdapter, conn('mistral'), {
      'https://api.mistral.ai/v1/billing/budget': {
        json: {
          api_budget: {
            usage_percentage: 37.5,
            initial_budget: 100,
            currency: 'eur',
            reset_at: '2027-01-01T00:00:00Z',
          },
          vibe_budget: null,
        },
      },
      'https://api.mistral.ai/v1/billing/subscription': { json: { plan_name: 'Scale' } },
    });
    expect(result.reading?.plan).toBe('Scale');
    expect(result.reading?.windows).toEqual([
      {
        id: 'api',
        label: 'API budget (100 EUR)',
        usedPercent: 37.5,
        resetsAt: '2027-01-01T00:00:00.000Z',
      },
    ]);
  });

  it('Mistral: a key without the usage permission (403) is unavailable', async () => {
    const { result } = await run(mistralAdapter, conn('mistral'), {
      'https://api.mistral.ai/v1/billing/budget': { status: 403 },
    });
    expect(result.status).toBe('unavailable');
  });

  it('MiMo Token Plan: credits on the regional inference host', async () => {
    const { result, requests } = await run(
      mimoTokenPlanAdapter,
      conn('xiaomi', {
        authType: 'subscription',
        inferenceUrl: 'https://token-plan-sgp.xiaomimimo.com/v1',
      }),
      {
        'https://token-plan-sgp.xiaomimimo.com/v1/platform/token_plan': {
          json: {
            plan_code: 'pro',
            period: { end_at: '2027-01-01T00:00:00Z' },
            quota: { total_credits: 1000, used_credits: 250, remaining_credits: 750 },
          },
        },
      },
    );
    expect(requests).toHaveLength(1);
    expect(result.reading?.plan).toBe('pro');
    expect(result.reading?.windows?.[0]).toMatchObject({
      id: 'period',
      used: 250,
      limit: 1000,
      remaining: 750,
      usedPercent: 25,
      unit: 'credits',
    });
  });

  it('MiMo Token Plan: without an inference host nothing is asked', async () => {
    const { result, requests } = await run(
      mimoTokenPlanAdapter,
      conn('xiaomi', { authType: 'subscription' }),
      {},
    );
    expect(requests).toHaveLength(0);
    expect(result.status).toBe('unavailable');
  });

  it('DeepSeek: balance per currency and availability', async () => {
    const { result } = await run(
      deepseekAdapter,
      conn('deepseek', { inferenceUrl: 'https://api.deepseek.com/v1' }),
      {
        'https://api.deepseek.com/user/balance': {
          json: {
            is_available: true,
            balance_infos: [
              {
                currency: 'USD',
                total_balance: '110.00',
                granted_balance: '10.00',
                topped_up_balance: '100.00',
              },
            ],
          },
        },
      },
    );
    expect(result.reading).toEqual({
      available: true,
      balance: [
        { amount: 110, currency: 'USD', kind: 'total' },
        { amount: 10, currency: 'USD', kind: 'granted' },
        { amount: 100, currency: 'USD', kind: 'prepaid' },
      ],
    });
  });

  it('Xiaomi API: available balance and its parts', async () => {
    const { result } = await run(xiaomiApiAdapter, conn('xiaomi'), {
      'https://api.xiaomimimo.com/v1/platform/balance': {
        json: {
          is_available: false,
          balance_infos: [
            { currency: 'CNY', total_available: '0', cash_balance: '0', gift_balance: '0' },
          ],
        },
      },
    });
    expect(result.reading).toEqual({
      available: false,
      balance: [{ amount: 0, currency: 'CNY', kind: 'total' }],
    });
  });

  it('Moonshot: CNY on the China host, USD elsewhere', async () => {
    const body = {
      json: { data: { available_balance: 49.5, voucher_balance: 46.5, cash_balance: 3 } },
    };
    const cn = await run(
      moonshotAdapter,
      conn('moonshot', { inferenceUrl: 'https://api.moonshot.cn/v1' }),
      { 'https://api.moonshot.cn/v1/users/me/balance': body },
    );
    expect(cn.result.reading?.balance?.[0]).toEqual({
      amount: 49.5,
      currency: 'CNY',
      kind: 'total',
    });
    expect(cn.result.reading?.available).toBe(true);
    const intl = await run(moonshotAdapter, conn('moonshot'), {
      'https://api.moonshot.ai/v1/users/me/balance': body,
    });
    expect(intl.result.reading?.balance?.map((b) => b.currency)).toEqual(['USD', 'USD', 'USD']);
  });

  it('Atlas Cloud: money values as decimal strings', async () => {
    const { result } = await run(atlasCloudAdapter, conn('atlascloud'), {
      'https://api.atlascloud.ai/public/v1/balance': {
        json: {
          data: {
            available: { value: '125.500000', currency: 'usd' },
            cash: { value: '100', currency: 'usd' },
            bonus: { value: '25.5', currency: 'usd' },
            subscription_bonus: { value: '0', currency: 'usd' },
          },
        },
      },
    });
    expect(result.reading).toEqual({
      available: true,
      balance: [
        { amount: 125.5, currency: 'USD', kind: 'total' },
        { amount: 100, currency: 'USD', kind: 'prepaid' },
        { amount: 25.5, currency: 'USD', kind: 'granted' },
      ],
    });
  });

  it('OpenRouter: key limit, free daily allowance and monthly spend', async () => {
    const { result } = await run(openrouterAdapter, conn('openrouter'), {
      'https://openrouter.ai/api/v1/key': {
        json: {
          data: {
            limit: 50,
            limit_remaining: 12.5,
            usage_monthly: 37.5,
            is_free_tier: false,
            free_model_daily_requests: { limit: 1000, used: 10, remaining: 990 },
          },
        },
      },
    });
    const windows = result.reading?.windows ?? [];
    expect(windows.find((w) => w.id === 'key-limit')).toMatchObject({
      used: 37.5,
      limit: 50,
      usedPercent: 75,
    });
    expect(windows.find((w) => w.id === 'day')).toMatchObject({
      scope: 'free',
      used: 10,
      limit: 1000,
      resetsAt: '2026-12-08T00:00:00.000Z',
    });
    expect(result.reading?.spend).toMatchObject({ amount: 37.5, currency: 'USD' });
  });

  it('OpenRouter: an unlimited key has no limit window', async () => {
    const { result } = await run(openrouterAdapter, conn('openrouter'), {
      'https://openrouter.ai/api/v1/key': { json: { data: { limit: null, usage_monthly: 1 } } },
    });
    expect(result.reading?.windows).toEqual([]);
  });

  it('Requesty: monthly spend against the key limit; 0 means unlimited', async () => {
    const url = 'https://api-v2.requesty.ai/v1/manage/apikey/self';
    const capped = await run(requestyAdapter, conn('requesty'), {
      [url]: { json: { monthly_spend: 5, monthly_limit: 20 } },
    });
    expect(capped.result.reading?.windows?.[0]).toMatchObject({
      id: 'month',
      usedPercent: 25,
      resetsAt: '2027-01-01T00:00:00.000Z',
    });
    const unlimited = await run(requestyAdapter, conn('requesty'), {
      [url]: { json: { monthly_spend: 5, monthly_limit: 0 } },
    });
    expect(unlimited.result.reading?.windows).toEqual([]);
    expect(unlimited.result.reading?.spend?.limit).toBeUndefined();
  });

  it('Fireworks: account state and the monthly spend share', async () => {
    const base = 'https://api.fireworks.ai/v1';
    const { result, requests } = await run(fireworksAdapter, conn('fireworks'), {
      [`${base}/accounts`]: { json: { accounts: [{ name: 'accounts/acme' }] } },
      [`${base}/accounts/acme`]: { json: { suspendState: 'UNSUSPENDED' } },
      [`${base}/accounts/acme/quotas`]: {
        json: {
          quotas: [{ name: 'accounts/acme/quotas/monthly-spend-usd', value: 200, usage: 50 }],
        },
      },
    });
    expect(requests.map((r) => r.url)).toEqual([
      `${base}/accounts`,
      `${base}/accounts/acme`,
      `${base}/accounts/acme/quotas`,
    ]);
    expect(result.reading?.available).toBe(true);
    expect(result.reading?.windows?.[0]).toMatchObject({ id: 'month', usedPercent: 25 });
  });

  it('Fireworks: a suspended account is not available', async () => {
    const base = 'https://api.fireworks.ai/v1';
    const { result } = await run(fireworksAdapter, conn('fireworks'), {
      [`${base}/accounts`]: { json: { accounts: [{ name: 'accounts/acme' }] } },
      [`${base}/accounts/acme`]: { json: { suspendState: 'EXHAUSTED_BALANCE' } },
    });
    expect(result.reading).toMatchObject({ available: false, plan: 'EXHAUSTED_BALANCE' });
  });

  it('Hugging Face: total credits and each balance', async () => {
    const { result } = await run(huggingfaceAdapter, conn('huggingface'), {
      'https://huggingface.co/api/settings/billing/credits': {
        json: {
          billingMode: 'prepaid',
          balanceUsd: 12,
          balances: [
            { type: 'included', balanceUsd: 2, name: 'PRO monthly credits' },
            { type: 'purchased', balanceUsd: 10 },
          ],
        },
      },
    });
    expect(result.reading?.plan).toBe('prepaid');
    expect(result.reading?.balance).toEqual([
      { amount: 12, currency: 'USD', kind: 'total' },
      { amount: 2, currency: 'USD', kind: 'included', label: 'PRO monthly credits' },
      { amount: 10, currency: 'USD', kind: 'purchased' },
    ]);
  });

  it('Hugging Face: a token without the billing permission is unavailable', async () => {
    const { result } = await run(huggingfaceAdapter, conn('huggingface'), {
      'https://huggingface.co/api/settings/billing/credits': { status: 401 },
    });
    expect(result.status).toBe('unavailable');
  });
});
