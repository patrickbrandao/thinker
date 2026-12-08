import {
  CODEX_CLI_ORIGINATOR,
  CODEX_CLI_USER_AGENT,
  CLAUDE_CODE_USER_AGENT,
  COPILOT_EDITOR_VERSION,
  COPILOT_PLUGIN_VERSION,
  COPILOT_USER_AGENT,
  GROK_CLI_HEADERS,
} from '../../common/constants/subscription-clients';
import {
  CLIENT_ADAPTERS,
  claudeSubscriptionAdapter,
  codexSubscriptionAdapter,
  commandCodeAdapter,
  copilotAdapter,
  geminiCodeAssistAdapter,
  grokSubscriptionAdapter,
  kiloAdapter,
  kimiCodingAdapter,
  kiroAdapter,
  minimaxBalanceAdapter,
  minimaxPlanAdapter,
  pioneerAdapter,
  zaiCodingPlanAdapter,
} from './client-adapters';
import type { QuotaPollConnection, QuotaPollHttp, QuotaPollRequest } from './quota-poll.types';

const NOW = Date.parse('2026-11-05T10:00:00Z');
const at = (iso: string) => new Date(Date.parse(iso)).toISOString();
const SECRET = 'test-secret';

interface Reply {
  status?: number;
  json?: unknown;
  headers?: Record<string, string>;
}

/** A fake `http` that records what it was asked and answers from `route`. */
function fake(route: Reply | ((request: QuotaPollRequest, index: number) => Reply)) {
  const requests: QuotaPollRequest[] = [];
  const http: QuotaPollHttp = async (request) => {
    requests.push(request);
    const reply = typeof route === 'function' ? route(request, requests.length - 1) : route;
    const json = reply.json === undefined ? null : reply.json;
    return {
      status: reply.status ?? 200,
      json,
      text: json === null ? '' : JSON.stringify(json),
      headers: new Headers(reply.headers ?? {}),
    };
  };
  return { http, requests };
}

function header(request: QuotaPollRequest | undefined, name: string): string | undefined {
  const entry = Object.entries(request?.headers ?? {}).find(
    ([key]) => key.toLowerCase() === name.toLowerCase(),
  );
  return entry?.[1];
}

type Conn = QuotaPollConnection;

function conn(provider: string, authType: string, extra: Partial<Conn> = {}): Conn {
  return { provider, authType, secret: SECRET, ...extra };
}

/** An unsigned JWT-shaped test token carrying a ChatGPT account id. */
function chatgptToken(accountId: string): string {
  const payload = Buffer.from(
    JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_account_id: accountId } }),
  ).toString('base64url');
  return `test.${payload}.test`;
}

describe('CLIENT_ADAPTERS', () => {
  it('are all undocumented, rate-limited to a minute or more, and uniquely named', () => {
    expect(CLIENT_ADAPTERS).toHaveLength(13);
    expect(new Set(CLIENT_ADAPTERS.map((a) => a.id)).size).toBe(CLIENT_ADAPTERS.length);
    for (const adapter of CLIENT_ADAPTERS) {
      expect(adapter.documented).toBe(false);
      expect(adapter.minIntervalMs).toBeGreaterThanOrEqual(60_000);
    }
  });

  it('claim one connection kind each', () => {
    const match = (provider: string, authType: string, secret = '') =>
      CLIENT_ADAPTERS.filter((a) => a.supports({ provider, authType, secret })).map((a) => a.id);
    expect(match('anthropic', 'subscription')).toEqual(['anthropic:subscription']);
    expect(match('anthropic', 'api_key')).toEqual([]);
    expect(match('openai', 'subscription')).toEqual(['openai:subscription']);
    expect(match('openai', 'api_key')).toEqual([]);
    expect(match('copilot', 'subscription')).toEqual(['copilot']);
    expect(match('gemini', 'subscription')).toEqual(['gemini:subscription']);
    expect(match('gemini', 'api_key')).toEqual([]);
    expect(match('kiro', 'subscription')).toEqual(['kiro']);
    expect(match('moonshot', 'subscription')).toEqual(['moonshot:subscription']);
    expect(match('moonshot', 'api_key')).toEqual([]);
    expect(match('zai', 'subscription')).toEqual(['zai:subscription']);
    expect(match('zai', 'api_key')).toEqual([]);
    expect(match('minimax', 'subscription')).toEqual(['minimax:subscription']);
    expect(match('minimax', 'api_key')).toEqual(['minimax:api_key']);
    expect(match('minimax', 'api_key', 'sk-api-test')).toEqual(['minimax:api_key']);
    expect(match('minimax', 'api_key', 'sk-cp-test')).toEqual([]);
    expect(match('commandcode', 'subscription')).toEqual(['commandcode']);
    expect(match('xai', 'subscription')).toEqual(['xai:subscription']);
    expect(match('xai', 'api_key')).toEqual([]);
    expect(match('kilo', 'api_key')).toEqual(['kilo']);
    expect(match('pioneer', 'api_key')).toEqual(['pioneer']);
    expect(match('nous', 'subscription')).toEqual([]);
  });
});

describe('claudeSubscriptionAdapter', () => {
  const login = conn('anthropic', 'subscription', {
    oauth: true,
    inferenceUrl: 'https://api.anthropic.com',
  });

  it('reads the windows, the per-model limits and extra usage', async () => {
    const { http, requests } = fake({
      json: {
        five_hour: { utilization: 42, resets_at: '2026-11-05T12:00:00Z' },
        seven_day: { utilization: 10.5, resets_at: '2026-11-09T00:00:00Z' },
        seven_day_oauth_apps: null,
        seven_day_opus: null,
        seven_day_sonnet: { utilization: 3, resets_at: '2026-11-09T00:00:00Z' },
        extra_usage: {
          is_enabled: true,
          monthly_limit: 5000,
          used_credits: 1250,
          utilization: 25,
          currency: 'usd',
        },
        limits: [
          { kind: 'session', percent: 42, resets_at: '2026-11-05T12:00:00Z', severity: 'normal' },
          {
            kind: 'weekly_scoped',
            percent: 60,
            resets_at: '2026-11-09T00:00:00Z',
            severity: 'warning',
            is_active: true,
            scope: { model: { display_name: 'Fable' } },
          },
          { kind: 'weekly_scoped', percent: 3, scope: { model: { display_name: 'Sonnet' } } },
          { kind: 'spend', percent: 25 },
        ],
      },
    });
    const result = await claudeSubscriptionAdapter.poll(login, http, NOW);

    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe('https://api.anthropic.com/api/oauth/usage');
    expect(requests[0]?.method ?? 'GET').toBe('GET');
    expect(header(requests[0], 'authorization')).toBe(`Bearer ${SECRET}`);
    expect(header(requests[0], 'anthropic-beta')).toBe('oauth-2025-04-20');
    expect(header(requests[0], 'user-agent')).toBe(CLAUDE_CODE_USER_AGENT);
    expect(header(requests[0], 'x-stainless-helper-method')).toBeUndefined();

    expect(result.status).toBe('ok');
    expect(result.reading?.windows).toEqual([
      { id: '5h', label: '5-hour window', usedPercent: 42, resetsAt: at('2026-11-05T12:00:00Z') },
      { id: '7d', label: 'Weekly', usedPercent: 10.5, resetsAt: at('2026-11-09T00:00:00Z') },
      {
        id: '7d_sonnet',
        label: 'Weekly (Sonnet)',
        usedPercent: 3,
        resetsAt: at('2026-11-09T00:00:00Z'),
      },
      {
        id: '7d',
        label: 'Weekly (Fable)',
        scope: 'Fable',
        usedPercent: 60,
        resetsAt: at('2026-11-09T00:00:00Z'),
        status: 'warning',
      },
      { id: 'overage', label: 'Extra usage', usedPercent: 25, used: 12.5, limit: 50, unit: 'usd' },
    ]);
    expect(result.reading?.spend).toEqual({
      amount: 12.5,
      currency: 'USD',
      limit: 50,
      label: 'Extra usage this month',
    });
  });

  it('gives an empty reading for an unknown or empty body', async () => {
    for (const json of [undefined, [], 'nope', { something_else: { utilization: 'x' } }]) {
      const { http } = fake({ json });
      expect(await claudeSubscriptionAdapter.poll(login, http, NOW)).toEqual({
        status: 'ok',
        reading: {},
      });
    }
  });

  it('drops malformed fields without failing', async () => {
    const { http } = fake({
      json: {
        five_hour: { utilization: 'many', resets_at: 12 },
        seven_day: { utilization: '55', resets_at: 'not a date' },
        limits: 'none',
        extra_usage: { is_enabled: false, used_credits: 900 },
      },
    });
    expect(await claudeSubscriptionAdapter.poll(login, http, NOW)).toEqual({
      status: 'ok',
      reading: { windows: [{ id: '7d', label: 'Weekly', usedPercent: 55 }] },
    });
  });

  it('does not ask with a pasted setup-token', async () => {
    const { http, requests } = fake({ json: {} });
    const pasted: Conn = { ...login, oauth: false };
    const result = await claudeSubscriptionAdapter.poll(pasted, http, NOW);
    expect(result.status).toBe('unavailable');
    expect(requests).toHaveLength(0);
  });

  it('maps 401/403 to unavailable and 429 to an error with the wait', async () => {
    for (const status of [401, 403]) {
      const { http } = fake({ status, json: { error: { type: 'permission_error' } } });
      expect(await claudeSubscriptionAdapter.poll(login, http, NOW)).toEqual({
        status: 'unavailable',
        message: `HTTP ${status}`,
      });
    }
    const { http } = fake({ status: 429, headers: { 'retry-after': '30' } });
    expect(await claudeSubscriptionAdapter.poll(login, http, NOW)).toEqual({
      status: 'error',
      message: 'HTTP 429',
      retryAfterMs: 30_000,
    });
    const server = fake({ status: 500 });
    expect((await claudeSubscriptionAdapter.poll(login, server.http, NOW)).status).toBe('error');
  });
});

describe('codexSubscriptionAdapter', () => {
  const login = conn('openai', 'subscription', {
    oauth: true,
    secret: chatgptToken('acct-123'),
    inferenceUrl: 'https://chatgpt.com/backend-api',
  });

  it('reads both windows, extra limits, credits and the plan', async () => {
    const { http, requests } = fake({
      json: {
        plan_type: 'plus',
        rate_limit: {
          allowed: true,
          limit_reached: false,
          primary_window: {
            used_percent: 37,
            limit_window_seconds: 18_000,
            reset_after_seconds: 3600,
            reset_at: NOW / 1000 + 3600,
          },
          secondary_window: {
            used_percent: 80,
            limit_window_seconds: 604_800,
            reset_after_seconds: 86_400,
          },
        },
        credits: { has_credits: true, unlimited: false, balance: '12.5' },
        additional_rate_limits: [
          {
            limit_name: 'codex_bengalfox',
            metered_feature: 'codex_bengalfox',
            rate_limit: {
              primary_window: {
                used_percent: 5,
                limit_window_seconds: 18_000,
                reset_at: NOW / 1000 + 1800,
              },
              secondary_window: null,
            },
          },
        ],
        rate_limit_reached_type: null,
      },
    });
    const result = await codexSubscriptionAdapter.poll(login, http, NOW);

    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe('https://chatgpt.com/backend-api/wham/usage');
    expect(requests[0]?.method ?? 'GET').toBe('GET');
    expect(header(requests[0], 'authorization')).toBe(`Bearer ${login.secret}`);
    expect(header(requests[0], 'chatgpt-account-id')).toBe('acct-123');
    expect(header(requests[0], 'originator')).toBe(CODEX_CLI_ORIGINATOR);
    expect(header(requests[0], 'user-agent')).toBe(CODEX_CLI_USER_AGENT);
    expect(header(requests[0], 'x-openai-codex-luna-reserve')).toBeUndefined();

    expect(result).toEqual({
      status: 'ok',
      reading: {
        plan: 'plus',
        windows: [
          {
            id: '5h',
            label: '5-hour window',
            usedPercent: 37,
            resetsAt: at('2026-11-05T11:00:00Z'),
          },
          { id: '7d', label: 'Weekly', usedPercent: 80, resetsAt: at('2026-11-06T10:00:00Z') },
          {
            id: '5h',
            label: '5-hour window',
            scope: 'codex_bengalfox',
            usedPercent: 5,
            resetsAt: at('2026-11-05T10:30:00Z'),
          },
        ],
        balance: [{ amount: 12.5, currency: 'credits', kind: 'purchased', label: 'Credits' }],
      },
    });
  });

  it('marks the account unavailable when the backend says it is not allowed', async () => {
    const { http } = fake({
      json: {
        rate_limit: { allowed: false, primary_window: { used_percent: 100 } },
        credits: { has_credits: false, unlimited: false, balance: '0' },
      },
    });
    expect(await codexSubscriptionAdapter.poll(login, http, NOW)).toEqual({
      status: 'ok',
      reading: {
        available: false,
        windows: [{ id: '5h', label: '5-hour window', usedPercent: 100 }],
        balance: [],
      },
    });
  });

  it('gives an empty reading for an unknown or empty body', async () => {
    for (const json of [undefined, 42, { detail: 'hello' }]) {
      const { http } = fake({ json });
      expect(await codexSubscriptionAdapter.poll(login, http, NOW)).toEqual({
        status: 'ok',
        reading: {},
      });
    }
  });
});

describe('copilotAdapter', () => {
  const login = conn('copilot', 'subscription', { secret: 'gho_test' });

  it('reads the share left of each limited quota', async () => {
    const { http, requests } = fake({
      json: {
        copilot_plan: 'individual_pro',
        token_based_billing: true,
        quota_reset_date: '2026-12-01',
        quota_snapshots: {
          chat: { entitlement: -1, remaining: -1, unlimited: true, percent_remaining: 100 },
          completions: { unlimited: true, percent_remaining: 100 },
          premium_interactions: {
            quota_id: 'premium_interactions',
            entitlement: 1200,
            remaining: 300,
            unlimited: false,
            overage_count: 0,
            overage_permitted: false,
            percent_remaining: 25,
            has_quota: true,
          },
        },
      },
    });
    const result = await copilotAdapter.poll(login, http, NOW);

    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe('https://api.github.com/copilot_internal/user');
    expect(requests[0]?.method ?? 'GET').toBe('GET');
    expect(header(requests[0], 'authorization')).toBe('token gho_test');
    expect(header(requests[0], 'x-github-api-version')).toBe('2025-04-01');
    expect(header(requests[0], 'editor-version')).toBe(COPILOT_EDITOR_VERSION);
    expect(header(requests[0], 'editor-plugin-version')).toBe(COPILOT_PLUGIN_VERSION);
    expect(header(requests[0], 'user-agent')).toBe(COPILOT_USER_AGENT);
    expect(header(requests[0], 'copilot-integration-id')).toBe('vscode-chat');
    expect(header(requests[0], 'openai-intent')).toBeUndefined();

    expect(result).toEqual({
      status: 'ok',
      reading: {
        plan: 'individual_pro',
        windows: [
          {
            id: 'premium_interactions',
            label: 'Premium requests',
            usedPercent: 75,
            resetsAt: at('2026-12-01T00:00:00Z'),
          },
        ],
      },
    });
  });

  it('falls back to the fields the CLI reads', async () => {
    const { http } = fake({
      json: {
        quota_reset_date_utc: '2026-12-01T00:00:00.000Z',
        quota_snapshots: { chat: { entitlement: 50, quota_remaining: 40 }, broken: 'x' },
      },
    });
    expect((await copilotAdapter.poll(login, http, NOW)).reading?.windows).toEqual([
      { id: 'chat', label: 'Chat', usedPercent: 20, resetsAt: at('2026-12-01T00:00:00Z') },
    ]);
  });

  it('gives an empty reading for an unknown body and never sends a Copilot API token', async () => {
    const unknown = fake({ json: { login: 'someone' } });
    expect(await copilotAdapter.poll(login, unknown.http, NOW)).toEqual({
      status: 'ok',
      reading: {},
    });
    const exchanged = fake({ json: {} });
    const copilotToken: Conn = { ...login, secret: 'tid=abc;exp=1' };
    const result = await copilotAdapter.poll(copilotToken, exchanged.http, NOW);
    expect(result.status).toBe('unavailable');
    expect(exchanged.requests).toHaveLength(0);
  });
});

describe('geminiCodeAssistAdapter', () => {
  const login = conn('gemini', 'subscription', {
    oauth: true,
    inferenceUrl: 'https://cloudcode-pa.googleapis.com',
    account: { resource: 'project-123' },
  });

  it('posts the project and reads one daily window per model', async () => {
    const { http, requests } = fake({
      json: {
        buckets: [
          {
            modelId: 'gemini-3-pro',
            remainingAmount: '750',
            remainingFraction: 0.75,
            resetTime: '2026-11-06T08:00:00Z',
            tokenType: 'REQUESTS',
          },
          { modelId: 'gemini-3-pro', remainingFraction: 1, resetTime: '2026-11-06T08:00:00Z' },
          { modelId: 'gemini-3-flash', remainingFraction: 1, resetTime: '2026-11-06T08:00:00Z' },
          { remainingFraction: 0.5 },
        ],
      },
    });
    const result = await geminiCodeAssistAdapter.poll(login, http, NOW);

    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe(
      'https://cloudcode-pa.googleapis.com/v1internal:retrieveUserQuota',
    );
    expect(requests[0]?.method).toBe('POST');
    expect(header(requests[0], 'authorization')).toBe(`Bearer ${SECRET}`);
    expect(header(requests[0], 'content-type')).toBe('application/json');
    expect(JSON.parse(requests[0]?.body ?? '{}')).toEqual({ project: 'project-123' });

    expect(result).toEqual({
      status: 'ok',
      reading: {
        windows: [
          {
            id: 'day',
            label: 'Daily requests',
            scope: 'gemini-3-pro',
            usedPercent: 25,
            remaining: 750,
            limit: 1000,
            used: 250,
            unit: 'requests',
            resetsAt: at('2026-11-06T08:00:00Z'),
          },
          {
            id: 'day',
            label: 'Daily requests',
            scope: 'gemini-3-flash',
            usedPercent: 0,
            resetsAt: at('2026-11-06T08:00:00Z'),
          },
        ],
      },
    });
  });

  it('gives an empty reading for an unknown body and does not ask without a project', async () => {
    const unknown = fake({ json: { quota: [] } });
    expect(await geminiCodeAssistAdapter.poll(login, unknown.http, NOW)).toEqual({
      status: 'ok',
      reading: {},
    });
    const none = fake({ json: {} });
    const noProject: Conn = { ...login, account: {} };
    const result = await geminiCodeAssistAdapter.poll(noProject, none.http, NOW);
    expect(result.status).toBe('unavailable');
    expect(none.requests).toHaveLength(0);
  });
});

describe('kiroAdapter', () => {
  const login = conn('kiro', 'subscription', {
    oauth: true,
    inferenceUrl: 'https://q.us-east-1.amazonaws.com',
  });

  it('calls GetUsageLimits and reads the monthly credits', async () => {
    const { http, requests } = fake({
      json: {
        nextDateReset: Date.parse('2026-12-01T00:00:00Z') / 1000,
        daysUntilReset: 26,
        usageBreakdownList: [
          {
            resourceType: 'CREDIT',
            displayName: 'Credits',
            currentUsage: 62,
            currentUsageWithPrecision: 62.5,
            usageLimit: 250,
            usageLimitWithPrecision: 250,
            currentOverages: 0,
            overageRate: 0.04,
            overageCap: 10_000,
            overageCharges: 0,
            currency: 'USD',
            freeTrialInfo: { freeTrialStatus: 'EXPIRED', currentUsage: 500, usageLimit: 500 },
          },
        ],
        subscriptionInfo: { type: 'Q_DEVELOPER_STANDALONE_PRO', subscriptionTitle: 'KIRO PRO' },
        overageConfiguration: { overageStatus: 'DISABLED' },
      },
    });
    const result = await kiroAdapter.poll(login, http, NOW);

    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe(
      'https://q.us-east-1.amazonaws.com/?origin=KIRO_CLI&resourceType=AGENTIC_REQUEST',
    );
    expect(requests[0]?.method).toBe('POST');
    expect(header(requests[0], 'authorization')).toBe(`Bearer ${SECRET}`);
    expect(header(requests[0], 'x-amz-target')).toBe('AmazonCodeWhispererService.GetUsageLimits');
    expect(header(requests[0], 'content-type')).toBe('application/x-amz-json-1.0');
    expect(JSON.parse(requests[0]?.body ?? '{}')).toEqual({
      origin: 'KIRO_CLI',
      resourceType: 'AGENTIC_REQUEST',
    });

    expect(result).toEqual({
      status: 'ok',
      reading: {
        plan: 'KIRO PRO',
        windows: [
          {
            id: 'month',
            label: 'Credits',
            used: 62.5,
            limit: 250,
            remaining: 187.5,
            unit: 'credits',
            usedPercent: 25,
            resetsAt: at('2026-12-01T00:00:00Z'),
          },
        ],
      },
    });
  });

  it('reads an active trial, bonuses and overage charges', async () => {
    const { http } = fake({
      json: {
        usageBreakdownList: [
          {
            currentUsage: 1000,
            usageLimit: 1000,
            overageCharges: 2,
            overageRate: 0.04,
            overageCap: 500,
            freeTrialInfo: {
              freeTrialStatus: 'ACTIVE',
              freeTrialExpiry: '2026-11-20T00:00:00Z',
              currentUsage: 100,
              usageLimit: 500,
            },
            bonuses: [
              {
                bonusType: 'ADD_ON',
                displayName: 'Add-on credits',
                currentUsage: 50,
                usageLimit: 200,
                expiresAt: '2027-01-01T00:00:00Z',
                status: 'ACTIVE',
              },
              { bonusType: 'OLD', currentUsage: 10, usageLimit: 10, status: 'EXPIRED' },
            ],
          },
        ],
      },
    });
    const result = await kiroAdapter.poll(login, http, NOW);
    // No reset date in the answer: the 1st of next month, 00:00 UTC.
    const reset = at('2026-12-01T00:00:00Z');
    expect(result.reading?.windows).toEqual([
      {
        id: 'month',
        label: 'Monthly credits',
        used: 1000,
        limit: 1000,
        remaining: 0,
        unit: 'credits',
        usedPercent: 100,
        resetsAt: reset,
      },
      {
        id: 'trial',
        label: 'Free trial',
        used: 100,
        limit: 500,
        remaining: 400,
        unit: 'credits',
        usedPercent: 20,
        resetsAt: at('2026-11-20T00:00:00Z'),
      },
      {
        id: 'bonus',
        label: 'Add-on credits',
        scope: 'ADD_ON',
        used: 50,
        limit: 200,
        remaining: 150,
        unit: 'credits',
        usedPercent: 25,
        resetsAt: at('2027-01-01T00:00:00Z'),
      },
    ]);
    expect(result.reading?.spend).toEqual({
      amount: 2,
      currency: 'USD',
      resetsAt: reset,
      label: 'Overage this month',
    });
  });

  it('gives an empty reading for an unknown body and unavailable for a refused account', async () => {
    const unknown = fake({ json: { message: 'ok' } });
    expect(await kiroAdapter.poll(login, unknown.http, NOW)).toEqual({ status: 'ok', reading: {} });
    const denied = fake({
      status: 400,
      json: { __type: 'com.amazon.aws.codewhisperer#AccessDeniedException', message: 'no' },
    });
    expect(await kiroAdapter.poll(login, denied.http, NOW)).toEqual({
      status: 'unavailable',
      message: 'HTTP 400 AccessDeniedException',
    });
    const unsupported = fake({ status: 403, json: { reason: 'FEATURE_NOT_SUPPORTED' } });
    expect((await kiroAdapter.poll(login, unsupported.http, NOW)).status).toBe('unavailable');
  });
});

describe('kimiCodingAdapter', () => {
  const key = conn('moonshot', 'subscription', { inferenceUrl: 'https://api.kimi.com/coding' });

  it('reads the current format: a used ratio per pool and the Extra Usage wallet', async () => {
    const { http, requests } = fake({
      json: {
        usages: {
          limit_5h: { used_ratio: 0.5, reset_time: '2026-11-05T13:00:00Z' },
          limit_7d: null,
          limit_month_total: { used_ratio: '0.25' },
          limit_month_code: { used_ratio: 0.125, reset_time: '2026-12-01T00:00:00Z' },
        },
        boosterWallet: {
          balance: { type: 'BOOSTER', amount: 5_000_000_000, amountLeft: 2_500_000_000 },
          monthlyChargeLimitEnabled: true,
          monthlyChargeLimit: { priceInCents: 10_000, currency: 'CNY' },
          monthlyUsed: { priceInCents: 1500, currency: 'CNY' },
        },
      },
    });
    const result = await kimiCodingAdapter.poll(key, http, NOW);

    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe('https://api.kimi.com/coding/v1/usages');
    expect(requests[0]?.method ?? 'GET').toBe('GET');
    expect(header(requests[0], 'authorization')).toBe(`Bearer ${SECRET}`);
    expect(header(requests[0], 'user-agent')).toBeUndefined();

    expect(result).toEqual({
      status: 'ok',
      reading: {
        windows: [
          {
            id: '5h',
            label: '5-hour window',
            usedPercent: 50,
            resetsAt: at('2026-11-05T13:00:00Z'),
          },
          { id: 'month', label: 'Monthly', usedPercent: 25 },
          {
            id: 'month_code',
            label: 'Monthly (coding)',
            usedPercent: 12.5,
            resetsAt: at('2026-12-01T00:00:00Z'),
          },
        ],
        balance: [{ amount: 25, currency: 'CNY', kind: 'prepaid', label: 'Extra Usage' }],
        spend: { amount: 15, currency: 'CNY', limit: 100, label: 'Extra Usage this month' },
      },
    });
  });

  it('reads the older format: a weekly summary and windowed limits', async () => {
    const { http } = fake({
      json: {
        usage: { limit: '100', remaining: '40', resetTime: '2026-11-10T00:00:00Z' },
        limits: [
          {
            window: { duration: 300, timeUnit: 'TIME_UNIT_MINUTE' },
            detail: { limit: '50', used: '10', resetTime: '2026-11-05T12:00:00Z' },
          },
          { window: { duration: 1, timeUnit: 'TIME_UNIT_FORTNIGHT' }, detail: { limit: 1 } },
        ],
        user: { membership: { level: 'LEVEL_INTERMEDIATE' } },
      },
    });
    expect(await kimiCodingAdapter.poll(key, http, NOW)).toEqual({
      status: 'ok',
      reading: {
        plan: 'intermediate',
        windows: [
          {
            id: '5h',
            label: '5-hour window',
            used: 10,
            limit: 50,
            remaining: 40,
            usedPercent: 20,
            resetsAt: at('2026-11-05T12:00:00Z'),
          },
          {
            id: '7d',
            label: 'Weekly',
            used: 60,
            limit: 100,
            remaining: 40,
            usedPercent: 60,
            resetsAt: at('2026-11-10T00:00:00Z'),
          },
        ],
      },
    });
  });

  it('gives an empty reading for an unknown body and unavailable for 401/404', async () => {
    for (const json of [undefined, { ok: true }, { usages: 'soon' }]) {
      const { http } = fake({ json });
      expect(await kimiCodingAdapter.poll(key, http, NOW)).toEqual({ status: 'ok', reading: {} });
    }
    for (const status of [401, 404]) {
      const { http } = fake({ status, json: { error: 'Authorization failed' } });
      expect((await kimiCodingAdapter.poll(key, http, NOW)).status).toBe('unavailable');
    }
  });
});

describe('zaiCodingPlanAdapter', () => {
  const key = conn('zai', 'subscription', {
    inferenceUrl: 'https://api.z.ai/api/coding/paas/v4',
  });
  const resetMs = Date.parse('2026-11-05T14:00:00Z');
  const quota = {
    code: 200,
    success: true,
    data: {
      level: 'pro',
      limits: [
        {
          type: 'CREDIT_LIMIT',
          unit: 3,
          number: 5,
          usage: 1000,
          currentValue: 250,
          remaining: 750,
          percentage: 25,
          nextResetTime: resetMs,
        },
        {
          type: 'CREDIT_LIMIT',
          unit: 6,
          number: 1,
          usage: 8000,
          currentValue: 800,
          remaining: 7200,
          percentage: 10,
        },
        { type: 'TIME_LIMIT', unit: 5, number: 1, usage: 100, currentValue: 5, percentage: 5 },
        { type: 'NEW_KIND' },
      ],
    },
  };

  it('sends the bare key and tells the windows apart by unit and number', async () => {
    const { http, requests } = fake({ json: quota });
    const result = await zaiCodingPlanAdapter.poll(key, http, NOW);

    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe('https://api.z.ai/api/monitor/usage/quota/limit');
    expect(requests[0]?.method ?? 'GET').toBe('GET');
    expect(header(requests[0], 'authorization')).toBe(SECRET);

    expect(result).toEqual({
      status: 'ok',
      reading: {
        plan: 'pro',
        windows: [
          {
            id: '5h',
            label: '5-hour window',
            usedPercent: 25,
            used: 250,
            limit: 1000,
            remaining: 750,
            unit: 'credits',
            resetsAt: at('2026-11-05T14:00:00Z'),
          },
          {
            id: '7d',
            label: 'Weekly',
            usedPercent: 10,
            used: 800,
            limit: 8000,
            remaining: 7200,
            unit: 'credits',
          },
          { id: 'month', label: 'MCP monthly', scope: 'mcp', usedPercent: 5, used: 5, limit: 100 },
        ],
      },
    });
  });

  it('uses the China host of a China plan', async () => {
    const { http, requests } = fake({ json: quota });
    await zaiCodingPlanAdapter.poll(
      { ...key, inferenceUrl: 'https://open.bigmodel.cn/api/coding/paas/v4' },
      http,
      NOW,
    );
    expect(requests[0]?.url).toBe('https://open.bigmodel.cn/api/monitor/usage/quota/limit');
  });

  it('retries once with Bearer when the bare key is refused in a 200 body', async () => {
    const refused = { code: 1001, msg: 'Authentication parameter not received', success: false };
    const second = fake((_request, index) => ({ json: index === 0 ? refused : quota }));
    const result = await zaiCodingPlanAdapter.poll(key, second.http, NOW);
    expect(second.requests).toHaveLength(2);
    expect(header(second.requests[1], 'authorization')).toBe(`Bearer ${SECRET}`);
    expect(result.reading?.windows).toHaveLength(3);

    const both = fake({ json: refused });
    expect(await zaiCodingPlanAdapter.poll(key, both.http, NOW)).toEqual({
      status: 'unavailable',
      message: 'code 1001',
    });
    expect(both.requests).toHaveLength(2);
  });

  it('gives an empty reading for an unknown body and an error for another failure code', async () => {
    const unknown = fake({ json: { code: 200, success: true, data: { level: 'pro' } } });
    expect(await zaiCodingPlanAdapter.poll(key, unknown.http, NOW)).toEqual({
      status: 'ok',
      reading: {},
    });
    const busy = fake({ json: { code: 500, msg: 'busy', success: false } });
    expect(await zaiCodingPlanAdapter.poll(key, busy.http, NOW)).toEqual({
      status: 'error',
      message: 'code 500',
    });
    expect(busy.requests).toHaveLength(1);
  });
});

describe('minimaxPlanAdapter', () => {
  const key = conn('minimax', 'subscription', {
    secret: 'sk-cp-test',
    inferenceUrl: 'https://api.minimax.io/anthropic/v1',
  });
  const start = Date.parse('2026-11-05T08:00:00Z');
  const end = Date.parse('2026-11-05T13:00:00Z');
  const weekEnd = Date.parse('2026-11-09T00:00:00Z');

  it('reads the 5-hour and weekly windows of each model in the plan', async () => {
    const { http, requests } = fake({
      json: {
        model_remains: [
          {
            model_name: 'MiniMax-M3.1-Flash',
            start_time: start,
            end_time: end,
            remains_time: end - NOW,
            current_interval_total_count: 1000,
            current_interval_usage_count: 400,
            current_interval_remaining_percent: 40,
            current_interval_status: 1,
            weekly_end_time: weekEnd,
            current_weekly_total_count: 10_000,
            current_weekly_usage_count: 9000,
            current_weekly_remaining_percent: 90,
            current_weekly_status: 1,
          },
          {
            model_name: 'MiniMax-M4',
            current_interval_total_count: 0,
            current_interval_status: 3,
            weekly_end_time: weekEnd,
            current_weekly_remaining_percent: 0,
            current_weekly_status: 2,
          },
          { model_name: 'image-01', current_interval_status: 3, current_weekly_status: 3 },
          'broken',
        ],
        base_resp: { status_code: 0, status_msg: 'success' },
      },
    });
    const result = await minimaxPlanAdapter.poll(key, http, NOW);

    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe('https://api.minimax.io/v1/token_plan/remains');
    expect(requests[0]?.method ?? 'GET').toBe('GET');
    expect(header(requests[0], 'authorization')).toBe('Bearer sk-cp-test');

    expect(result).toEqual({
      status: 'ok',
      reading: {
        windows: [
          {
            id: '5h',
            label: '5-hour window',
            scope: 'MiniMax-M3.1-Flash',
            usedPercent: 60,
            resetsAt: at('2026-11-05T13:00:00Z'),
          },
          {
            id: '7d',
            label: 'Weekly',
            scope: 'MiniMax-M3.1-Flash',
            usedPercent: 10,
            resetsAt: at('2026-11-09T00:00:00Z'),
          },
          {
            id: '7d',
            label: 'Weekly',
            scope: 'MiniMax-M4',
            usedPercent: 100,
            resetsAt: at('2026-11-09T00:00:00Z'),
            status: 'exhausted',
          },
        ],
      },
    });
  });

  it('reads a count without a percentage as what is left, like the CLI', async () => {
    const { http } = fake({
      json: {
        model_remains: [
          {
            model_name: 'm',
            current_interval_total_count: 200,
            current_interval_usage_count: 150,
            current_interval_status: 1,
          },
        ],
      },
    });
    expect((await minimaxPlanAdapter.poll(key, http, NOW)).reading?.windows).toEqual([
      { id: '5h', label: '5-hour window', scope: 'm', usedPercent: 25 },
    ]);
  });

  it('asks the regional host an OAuth login was issued for', async () => {
    const { http, requests } = fake({ json: { model_remains: [] } });
    const china: Conn = {
      ...key,
      oauth: true,
      account: { resource: 'https://api.minimaxi.com/anthropic/v1' },
    };
    await minimaxPlanAdapter.poll(china, http, NOW);
    expect(requests[0]?.url).toBe('https://api.minimaxi.com/v1/token_plan/remains');

    const other = fake({ json: { model_remains: [] } });
    const foreign: Conn = {
      ...key,
      oauth: true,
      account: { resource: 'https://example.test/anthropic/v1' },
    };
    await minimaxPlanAdapter.poll(foreign, other.http, NOW);
    expect(other.requests[0]?.url).toBe('https://api.minimax.io/v1/token_plan/remains');
  });

  it('treats base_resp errors in a 200 as failures and an unknown body as empty', async () => {
    const login = fake({ json: { base_resp: { status_code: 1004, status_msg: 'login fail' } } });
    expect(await minimaxPlanAdapter.poll(key, login.http, NOW)).toEqual({
      status: 'unavailable',
      message: 'base_resp 1004',
    });
    const other = fake({ json: { base_resp: { status_code: 1000, status_msg: 'unknown' } } });
    expect(await minimaxPlanAdapter.poll(key, other.http, NOW)).toEqual({
      status: 'error',
      message: 'base_resp 1000',
    });
    const unknown = fake({ json: { base_resp: { status_code: 0 }, data: {} } });
    expect(await minimaxPlanAdapter.poll(key, unknown.http, NOW)).toEqual({
      status: 'ok',
      reading: {},
    });
  });
});

describe('minimaxBalanceAdapter', () => {
  const key = conn('minimax', 'api_key', {
    secret: 'sk-api-test',
    inferenceUrl: 'https://api.minimax.io',
  });

  it('reads the prepaid balance', async () => {
    const { http, requests } = fake({
      json: {
        available_amount: '12.34',
        cash_balance: '10.00',
        voucher_balance: '2.34',
        credit_balance: '0',
        owed_amount: '0',
        balance_alert_switch: false,
        base_resp: { status_code: 0, status_msg: 'success' },
      },
    });
    const result = await minimaxBalanceAdapter.poll(key, http, NOW);

    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe('https://api.minimax.io/account/query_balance');
    expect(requests[0]?.method ?? 'GET').toBe('GET');
    expect(header(requests[0], 'authorization')).toBe('Bearer sk-api-test');

    expect(result).toEqual({
      status: 'ok',
      reading: {
        available: true,
        balance: [
          { amount: 12.34, currency: 'USD', kind: 'total' },
          { amount: 10, currency: 'USD', kind: 'prepaid' },
          { amount: 2.34, currency: 'USD', kind: 'granted' },
        ],
      },
    });
  });

  it('reads CNY on the China host', async () => {
    const { http } = fake({ json: { available_amount: '0' } });
    const result = await minimaxBalanceAdapter.poll(
      { ...key, inferenceUrl: 'https://api.minimaxi.com' },
      http,
      NOW,
    );
    expect(result.reading).toEqual({
      available: false,
      balance: [{ amount: 0, currency: 'CNY', kind: 'total' }],
    });
  });

  it('gives an empty reading for an unknown body and unavailable for an unauthorized key', async () => {
    const unknown = fake({ json: { base_resp: { status_code: 0 } } });
    expect(await minimaxBalanceAdapter.poll(key, unknown.http, NOW)).toEqual({
      status: 'ok',
      reading: {},
    });
    const denied = fake({
      status: 400,
      json: { base_resp: { status_code: 1004, status_msg: 'not authorized' } },
    });
    expect(await minimaxBalanceAdapter.poll(key, denied.http, NOW)).toEqual({
      status: 'unavailable',
      message: 'base_resp 1004',
    });
  });
});

describe('commandCodeAdapter', () => {
  const key = conn('commandcode', 'subscription', {
    inferenceUrl: 'https://api.commandcode.ai/provider',
  });
  const fiveHourReset = Date.parse('2026-11-05T13:00:00Z');
  const weeklyReset = Date.parse('2026-11-10T00:00:00Z');
  const credits = {
    credits: {
      planId: 'pro',
      monthlyCredits: 30,
      purchasedCredits: 5,
      freeCredits: 0,
      windowLimits: {
        limited: true,
        fiveHour: { used: 2, cap: 8, resetAt: fiveHourReset },
        weekly: { used: 10, cap: 40, resetAt: weeklyReset },
      },
    },
  };

  it('reads credits and both windows of an organization key', async () => {
    const { http, requests } = fake((request) => {
      if (request.url.includes('/v1/whoami')) {
        return {
          json: {
            user: { name: 'Test', userName: 'test' },
            org: { id: 'org_1', login: 'acme' },
            orgLimits: [
              {
                scope: 'org',
                spent: 20,
                limit: 100,
                exceeded: false,
                resetInterval: 'monthly',
                resetAt: '2026-12-01T00:00:00Z',
              },
            ],
          },
        };
      }
      if (request.url.includes('/v1/billing/credits')) return { json: credits };
      return { json: { data: { planId: 'pro', status: 'active' } } };
    });
    const result = await commandCodeAdapter.poll(key, http, NOW);

    expect(requests.map((r) => r.url)).toEqual([
      'https://api.commandcode.ai/v1/whoami?limits=1',
      'https://api.commandcode.ai/v1/billing/credits?orgId=org_1',
      'https://api.commandcode.ai/v1/billing/subscriptions?orgId=org_1',
    ]);
    for (const request of requests) {
      expect(request.method ?? 'GET').toBe('GET');
      expect(header(request, 'authorization')).toBe(`Bearer ${SECRET}`);
      expect(header(request, 'user-agent')).toBeUndefined();
    }

    expect(result).toEqual({
      status: 'ok',
      reading: {
        plan: 'pro',
        windows: [
          {
            id: '5h',
            label: '5-hour window',
            used: 2,
            limit: 8,
            remaining: 6,
            unit: 'usd',
            usedPercent: 25,
            resetsAt: at('2026-11-05T13:00:00Z'),
          },
          {
            id: '7d',
            label: 'Weekly',
            used: 10,
            limit: 40,
            remaining: 30,
            unit: 'usd',
            usedPercent: 25,
            resetsAt: at('2026-11-10T00:00:00Z'),
          },
          {
            id: 'org-limit',
            label: 'Organization limit',
            used: 20,
            limit: 100,
            unit: 'usd',
            usedPercent: 20,
            resetsAt: at('2026-12-01T00:00:00Z'),
          },
        ],
        balance: [
          { amount: 35, currency: 'USD', kind: 'total' },
          { amount: 30, currency: 'USD', kind: 'included', label: 'Monthly credits' },
          { amount: 5, currency: 'USD', kind: 'purchased', label: 'Extra credits' },
        ],
      },
    });
  });

  it('leaves orgId out for a personal key and survives a failing subscriptions call', async () => {
    const { http, requests } = fake((request) => {
      if (request.url.includes('/v1/whoami'))
        return { json: { user: { name: 'Test' }, org: null } };
      if (request.url.includes('/v1/billing/credits')) return { json: credits };
      return { status: 500 };
    });
    const result = await commandCodeAdapter.poll(key, http, NOW);
    expect(requests[1]?.url).toBe('https://api.commandcode.ai/v1/billing/credits');
    expect(result.status).toBe('ok');
    expect(result.reading?.plan).toBe('pro');
  });

  it('gives an empty reading for an unknown body and unavailable for a refused key', async () => {
    const unknown = fake((request) =>
      request.url.includes('/v1/whoami') ? { json: {} } : { json: { success: true } },
    );
    expect(await commandCodeAdapter.poll(key, unknown.http, NOW)).toEqual({
      status: 'ok',
      reading: {},
    });
    const denied = fake({
      status: 401,
      json: { success: false, error: { code: 'UNAUTHORIZED', status: 401 } },
    });
    expect(await commandCodeAdapter.poll(key, denied.http, NOW)).toEqual({
      status: 'unavailable',
      message: 'HTTP 401',
    });
    expect(denied.requests).toHaveLength(1);
  });
});

describe('grokSubscriptionAdapter', () => {
  const login = conn('xai', 'subscription', {
    oauth: true,
    inferenceUrl: 'https://cli-chat-proxy.grok.com',
  });

  it('reads the weekly pool and the prepaid credits with the CLI headers', async () => {
    const { http, requests } = fake({
      json: {
        config: {
          creditUsagePercent: 42.5,
          currentPeriod: {
            type: 'USAGE_PERIOD_TYPE_WEEKLY',
            start: '2026-11-02T00:00:00Z',
            end: '2026-11-09T00:00:00Z',
          },
          prepaidBalance: { val: 1500 },
          onDemandCap: {},
          onDemandUsed: {},
          isUnifiedBillingUser: true,
        },
      },
    });
    const result = await grokSubscriptionAdapter.poll(login, http, NOW);

    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe('https://cli-chat-proxy.grok.com/v1/billing?format=credits');
    expect(requests[0]?.method ?? 'GET').toBe('GET');
    expect(header(requests[0], 'authorization')).toBe(`Bearer ${SECRET}`);
    for (const [name, value] of Object.entries(GROK_CLI_HEADERS)) {
      expect(header(requests[0], name)).toBe(value);
    }
    expect(header(requests[0], 'x-userid')).toBeUndefined();

    expect(result).toEqual({
      status: 'ok',
      reading: {
        windows: [
          {
            id: '7d',
            label: 'Weekly limit',
            usedPercent: 42.5,
            resetsAt: at('2026-11-09T00:00:00Z'),
          },
        ],
        balance: [{ amount: 15, currency: 'USD', kind: 'prepaid', label: 'Extra usage credits' }],
      },
    });
  });

  it('reads a monthly period, an omitted zero percentage and on-demand spend', async () => {
    const { http } = fake({
      json: {
        config: {
          currentPeriod: { type: 'USAGE_PERIOD_TYPE_MONTHLY', end: '2026-12-01T00:00:00Z' },
          onDemandCap: { val: 5000 },
          onDemandUsed: { val: 1250 },
        },
      },
    });
    expect(await grokSubscriptionAdapter.poll(login, http, NOW)).toEqual({
      status: 'ok',
      reading: {
        windows: [
          {
            id: 'month',
            label: 'Monthly limit',
            usedPercent: 0,
            resetsAt: at('2026-12-01T00:00:00Z'),
          },
        ],
        balance: [],
        spend: {
          amount: 12.5,
          currency: 'USD',
          limit: 50,
          resetsAt: at('2026-12-01T00:00:00Z'),
          label: 'On-demand usage',
        },
      },
    });
  });

  it('reads the legacy shape and gives an empty reading for an unknown body', async () => {
    const legacy = fake({
      json: {
        config: {
          monthlyLimit: { val: 2000 },
          used: { val: 500 },
          billingPeriodEnd: '2026-12-01T00:00:00Z',
        },
      },
    });
    expect((await grokSubscriptionAdapter.poll(login, legacy.http, NOW)).reading?.windows).toEqual([
      {
        id: 'month',
        label: 'Monthly limit',
        usedPercent: 25,
        resetsAt: at('2026-12-01T00:00:00Z'),
      },
    ]);
    for (const json of [undefined, { error: 'nope' }, { config: 'x' }]) {
      const { http } = fake({ json });
      expect(await grokSubscriptionAdapter.poll(login, http, NOW)).toEqual({
        status: 'ok',
        reading: {},
      });
    }
  });
});

describe('kiloAdapter', () => {
  const key = conn('kilo', 'api_key', { inferenceUrl: 'https://api.kilo.ai/api/gateway' });

  it('reads the balance', async () => {
    const { http, requests } = fake({ json: { balance: 12.5 } });
    const result = await kiloAdapter.poll(key, http, NOW);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe('https://api.kilo.ai/api/profile/balance');
    expect(requests[0]?.method ?? 'GET').toBe('GET');
    expect(header(requests[0], 'authorization')).toBe(`Bearer ${SECRET}`);
    expect(header(requests[0], 'x-kilocode-organizationid')).toBeUndefined();
    expect(result).toEqual({
      status: 'ok',
      reading: { available: true, balance: [{ amount: 12.5, currency: 'USD', kind: 'total' }] },
    });
  });

  it('gives an empty reading for an unknown body and shows an empty balance', async () => {
    for (const json of [undefined, {}, { balance: 'plenty' }]) {
      const { http } = fake({ json });
      expect(await kiloAdapter.poll(key, http, NOW)).toEqual({ status: 'ok', reading: {} });
    }
    const { http } = fake({ json: { balance: 0 } });
    expect((await kiloAdapter.poll(key, http, NOW)).reading?.available).toBe(false);
  });
});

describe('pioneerAdapter', () => {
  const key = conn('pioneer', 'api_key', {
    secret: 'fast_sk_test',
    inferenceUrl: 'https://api.fastino.ai',
  });

  it('reads the balance and the team usage of the month', async () => {
    const { http, requests } = fake((request) => {
      if (request.url.endsWith('/v1/billing/ledger/balance')) return { json: { total: 42.5 } };
      if (request.url.endsWith('/v1/teams')) {
        return { json: { teams: [{ id: 'team_1', name: 'Acme', current_user_role: 'owner' }] } };
      }
      return { json: { team_name: 'Acme', total_usage: 1234, members: [] } };
    });
    const result = await pioneerAdapter.poll(key, http, NOW);

    expect(requests.map((r) => r.url)).toEqual([
      'https://api.fastino.ai/v1/billing/ledger/balance',
      'https://api.fastino.ai/v1/teams',
      'https://api.fastino.ai/v1/billing/team/team_1/usage',
    ]);
    for (const request of requests) {
      expect(request.method ?? 'GET').toBe('GET');
      expect(header(request, 'x-api-key')).toBe('fast_sk_test');
      expect(header(request, 'authorization')).toBeUndefined();
      const names = Object.keys(request.headers ?? {}).map((name) => name.toLowerCase());
      expect(names.filter((name) => name.startsWith('x-fastino-client'))).toEqual([]);
    }

    expect(result).toEqual({
      status: 'ok',
      reading: {
        available: true,
        balance: [{ amount: 42.5, currency: 'USD', kind: 'total' }],
        spend: {
          amount: 12.34,
          currency: 'USD',
          resetsAt: at('2026-12-01T00:00:00Z'),
          label: 'Team usage this month',
        },
      },
    });
  });

  it('keeps the balance when a viewer key cannot read the team', async () => {
    const { http } = fake((request) =>
      request.url.endsWith('/v1/billing/ledger/balance')
        ? { json: { total: 3 } }
        : { status: 403, json: { code: 'forbidden' } },
    );
    expect(await pioneerAdapter.poll(key, http, NOW)).toEqual({
      status: 'ok',
      reading: { available: true, balance: [{ amount: 3, currency: 'USD', kind: 'total' }] },
    });
  });

  it('gives an empty reading for an unknown body and unavailable for 403', async () => {
    const unknown = fake({ json: { ledger: [] } });
    expect(await pioneerAdapter.poll(key, unknown.http, NOW)).toEqual({
      status: 'ok',
      reading: {},
    });
    expect(unknown.requests).toHaveLength(1);
    const denied = fake({ status: 403, json: { code: 'cli_disabled' } });
    expect((await pioneerAdapter.poll(key, denied.http, NOW)).status).toBe('unavailable');
  });
});
