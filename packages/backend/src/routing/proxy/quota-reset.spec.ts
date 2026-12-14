import {
  parseDurationMs,
  parseInstantMs,
  parseQuotaSignal,
  quotaFamilyOf,
  untilNextMonthUtc,
  untilPacificMidnight,
} from './quota-reset';

// Thursday 2026-11-05 10:00 UTC (02:00 in US Pacific, standard time).
const NOW = Date.parse('2026-11-05T10:00:00Z');
const NEXT_MONTH = Date.parse('2026-12-01T00:00:00Z') - NOW;
const HOUR = 3_600_000;

const api = (provider: string) => ({ provider, authType: 'api_key' });
const sub = (provider: string) => ({ provider, authType: 'subscription' });
const json = (value: unknown) => JSON.stringify(value);
const signal = (
  ref: { provider: string; authType: string },
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
) => parseQuotaSignal(ref, status, headers, typeof body === 'string' ? body : json(body), NOW);

describe('helpers', () => {
  it('parses Go durations and bare seconds', () => {
    expect(parseDurationMs('2m59.56s')).toBeCloseTo(179_560);
    expect(parseDurationMs('6m0s')).toBe(360_000);
    expect(parseDurationMs('7.66s')).toBeCloseTo(7_660);
    expect(parseDurationMs('1h2m')).toBe(3_720_000);
    expect(parseDurationMs('11726')).toBe(11_726_000);
    expect(parseDurationMs('soon')).toBeUndefined();
  });

  it('tells epoch seconds, epoch milliseconds and ISO apart', () => {
    expect(parseInstantMs(NOW / 1000)).toBe(NOW);
    expect(parseInstantMs(String(NOW))).toBe(NOW);
    expect(parseInstantMs('2026-11-05T10:00:00Z')).toBe(NOW);
    expect(parseInstantMs('nope')).toBeUndefined();
  });

  it('computes calendar resets', () => {
    expect(untilNextMonthUtc(NOW)).toBe(NEXT_MONTH);
    expect(untilPacificMidnight(NOW)).toBe(22 * HOUR);
  });

  it('splits models into the free and paid families', () => {
    expect(quotaFamilyOf('meta/llama-4:free')).toBe('free');
    expect(quotaFamilyOf('big-pickle-free')).toBe('free');
    expect(quotaFamilyOf('claude-fable-5-2')).toBe('paid');
  });
});

describe('parseQuotaSignal', () => {
  it('ignores successes and plain errors', () => {
    expect(signal(api('openai'), 200, '')).toBeNull();
    expect(signal(api('openai'), 429, 'rate limited')).toBeNull();
    expect(signal(api('deepseek'), 500, 'boom')).toBeNull();
  });

  // 1
  it('Anthropic subscription: unified rejected lasts until unified-reset', () => {
    const body = { type: 'error', error: { type: 'rate_limit_error', message: 'limit' } };
    expect(
      signal(sub('anthropic'), 429, body, {
        'anthropic-ratelimit-unified-status': 'rejected',
        'anthropic-ratelimit-unified-representative-claim': 'five_hour',
        'anthropic-ratelimit-unified-reset': String(NOW / 1000 + 2 * 3600),
      }),
    ).toMatchObject({ exhausted: true, scope: 'connection', resetInMs: 2 * HOUR });
    // A per-model weekly window stops only that model.
    expect(
      signal(sub('anthropic'), 429, body, {
        'anthropic-ratelimit-unified-status': 'rejected',
        'anthropic-ratelimit-unified-representative-claim': 'seven_day_opus',
        'anthropic-ratelimit-unified-7d_oi-reset': String(NOW / 1000 + 3600),
      }),
    ).toMatchObject({ exhausted: true, scope: 'model', resetInMs: HOUR });
    // allowed_warning or no header: an ordinary rate limit.
    expect(
      signal(sub('anthropic'), 429, body, {
        'anthropic-ratelimit-unified-status': 'allowed_warning',
      }),
    ).toBeNull();
    expect(
      signal(sub('anthropic'), 400, {
        error: { type: 'invalid_request_error', details: { error_code: 'credits_required' } },
      }),
    ).toMatchObject({ exhausted: true, scope: 'model' });
  });

  // 2
  it('Anthropic API: spend caps, own limit and empty balance', () => {
    for (const code of ['enforced_spend_limit_reached', 'contract_spend_limit_reached']) {
      expect(
        signal(api('anthropic'), 429, {
          error: { type: 'rate_limit_error', message: 'x', details: { error_code: code } },
        }),
      ).toMatchObject({ exhausted: true, scope: 'connection', resetInMs: NEXT_MONTH });
    }
    expect(
      signal(api('anthropic'), 400, {
        error: {
          type: 'invalid_request_error',
          message:
            'You have reached your specified API usage limits. You will regain access on 2026-12-01T00:00:00Z.',
        },
      }),
    ).toMatchObject({ exhausted: true, scope: 'connection', resetInMs: NEXT_MONTH });
    expect(
      signal(api('anthropic'), 400, {
        error: {
          type: 'invalid_request_error',
          message: 'Your credit balance is too low to access the API.',
        },
      }),
    ).toMatchObject({ exhausted: true, scope: 'connection' });
    expect(
      signal(api('anthropic'), 429, {
        error: { type: 'rate_limit_error', details: { error_code: 'ramp_limit_exceeded' } },
      }),
    ).toBeNull();
  });

  // 3
  it('OpenAI API: spend limits until next month, empty balance without reset', () => {
    for (const code of [
      'organization_usage_limit_exceeded',
      'organization_spend_limit_exceeded',
      'project_spend_limit_exceeded',
      'api_key_spend_limit_exceeded',
    ]) {
      expect(
        signal(api('openai'), 429, { error: { code, type: 'insufficient_quota', message: 'x' } }),
      ).toMatchObject({ exhausted: true, scope: 'connection', resetInMs: NEXT_MONTH });
    }
    const balance = signal(api('openai'), 429, {
      error: { code: 'credit_balance_exhausted', type: 'insufficient_quota' },
    });
    expect(balance).toMatchObject({ exhausted: true, scope: 'connection' });
    expect(balance?.resetInMs).toBeUndefined();
    expect(
      signal(api('openai'), 429, { error: { code: 'rate_limit_exceeded', type: 'requests' } }),
    ).toBeNull();
  });

  it('Codex: usage_limit_reached with resets_at, scoped by x-codex-active-limit', () => {
    const body = { error: { type: 'usage_limit_reached', resets_at: NOW / 1000 + 3600 } };
    expect(signal(sub('openai'), 429, body)).toMatchObject({
      exhausted: true,
      scope: 'connection',
      resetInMs: HOUR,
    });
    expect(signal(sub('openai'), 429, body, { 'x-codex-active-limit': 'codex' })).toMatchObject({
      scope: 'connection',
    });
    expect(
      signal(sub('openai'), 429, body, { 'x-codex-active-limit': 'codex_bengalfox' }),
    ).toMatchObject({ scope: 'model' });
    expect(
      signal(sub('openai'), 429, { error: { type: 'usage_limit_reached', resets_in_seconds: 60 } }),
    ).toMatchObject({ exhausted: true, resetInMs: 60_000 });
  });

  // 4
  it('Gemini API: daily quota, spending cap and RetryInfo', () => {
    const perDay = {
      error: {
        code: 429,
        status: 'RESOURCE_EXHAUSTED',
        message: 'You exceeded your current quota.',
        details: [
          {
            '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
            violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }],
          },
          { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '56s' },
        ],
      },
    };
    expect(signal(api('gemini'), 429, perDay)).toMatchObject({
      exhausted: true,
      scope: 'model',
      resetInMs: 22 * HOUR,
    });
    const perMinute = {
      error: {
        code: 429,
        details: [
          {
            '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
            violations: [{ quotaId: 'GenerateContentInputTokensPerModelPerMinute' }],
          },
          { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '56s' },
        ],
      },
    };
    expect(signal(api('gemini'), 429, perMinute)).toMatchObject({
      exhausted: false,
      resetInMs: 56_000,
    });
    expect(
      signal(api('gemini'), 429, {
        error: {
          code: 429,
          message: 'Your project has exceeded its monthly spending cap.',
          details: [],
        },
      }),
    ).toMatchObject({ exhausted: true, scope: 'connection', resetInMs: NEXT_MONTH });
    // Prepay balance at zero.
    expect(signal(api('gemini'), 402, { error: { status: 'RESOURCE_EXHAUSTED' } })).toMatchObject({
      exhausted: true,
    });
  });

  // 5
  it('Gemini subscription: QUOTA_EXHAUSTED with its reset; capacity is not quota', () => {
    const exhausted = [
      {
        error: {
          code: 429,
          details: [
            {
              '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
              reason: 'QUOTA_EXHAUSTED',
              metadata: { quotaResetTimeStamp: '2026-11-05T13:00:00Z', quotaResetDelay: '3h0m0s' },
            },
            { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '7200s' },
          ],
        },
      },
    ];
    expect(signal(sub('gemini'), 429, exhausted)).toMatchObject({
      exhausted: true,
      scope: 'model',
      resetInMs: 3 * HOUR,
    });
    const retryOnly = {
      error: {
        details: [
          { '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'QUOTA_EXHAUSTED' },
          { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '7200s' },
        ],
      },
    };
    expect(signal(sub('gemini'), 429, retryOnly)).toMatchObject({ resetInMs: 2 * HOUR });
    for (const reason of ['MODEL_CAPACITY_EXHAUSTED', 'RATE_LIMIT_EXCEEDED']) {
      expect(
        signal(sub('gemini'), 429, {
          error: { details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason }] },
        }),
      ).toBeNull();
    }
  });

  // 6
  it('Copilot: weekly and global limits, billing stops', () => {
    for (const code of ['user_weekly_rate_limited', 'user_global_rate_limited']) {
      expect(signal(sub('copilot'), 429, { error: { code, message: 'x' } })).toMatchObject({
        exhausted: true,
        scope: 'connection',
      });
    }
    expect(signal(sub('copilot'), 402, { error: { code: 'quota_exceeded' } })).toMatchObject({
      exhausted: true,
      scope: 'connection',
    });
    expect(signal(sub('copilot'), 429, { error: { code: 'rate_limited' } })).toBeNull();
  });

  // 7
  it('Kiro: monthly credits back on day 1 at 00:00 UTC', () => {
    expect(
      signal(sub('kiro'), 429, { __type: 'ThrottlingException', reason: 'MONTHLY_REQUEST_COUNT' }),
    ).toMatchObject({ exhausted: true, scope: 'connection', resetInMs: NEXT_MONTH });
    expect(
      signal(sub('kiro'), 400, {
        __type: 'ServiceQuotaExceededException',
        reason: 'OVERAGE_REQUEST_LIMIT_EXCEEDED',
      }),
    ).toMatchObject({ exhausted: true, resetInMs: NEXT_MONTH });
    expect(
      signal(sub('kiro'), 429, {
        __type: 'ThrottlingException',
        reason: 'INSUFFICIENT_MODEL_CAPACITY',
      }),
    ).toBeNull();
  });

  // 8
  it('Kimi and Moonshot: exceeded_current_quota_error', () => {
    const body = { error: { type: 'exceeded_current_quota_error', message: 'quota' } };
    expect(signal(sub('moonshot'), 429, body)).toMatchObject({
      exhausted: true,
      scope: 'connection',
    });
    expect(signal(api('moonshot'), 429, body)).toMatchObject({
      exhausted: true,
      scope: 'connection',
    });
    expect(
      signal(api('moonshot'), 429, { error: { type: 'rate_limit_reached_error' } }),
    ).toBeNull();
  });

  // 9
  it('MiniMax: base_resp codes and the (NNNN) suffix on the Anthropic route', () => {
    expect(signal(sub('minimax'), 429, { base_resp: { status_code: 2056 } })).toMatchObject({
      exhausted: true,
      scope: 'model',
    });
    expect(
      signal(sub('minimax'), 429, {
        type: 'error',
        error: {
          type: 'rate_limit_error',
          message: 'usage limit exceeded, resets at 2026-11-05T12:00:00Z (2056)',
        },
      }),
    ).toMatchObject({ exhausted: true, scope: 'model', resetInMs: 2 * HOUR });
    for (const code of [1008, 2053, 2067]) {
      expect(
        signal(api('minimax'), 400, {
          base_resp: { status_code: code, status_msg: 'insufficient balance' },
        }),
      ).toMatchObject({ exhausted: true, scope: 'connection' });
    }
    expect(
      signal(api('minimax'), 429, {
        error: { type: 'error', message: `insufficient balance (1008)` },
      }),
    ).toMatchObject({ exhausted: true, scope: 'connection' });
    expect(signal(sub('minimax'), 429, { base_resp: { status_code: 2062 } })).toBeNull();
  });

  // 10
  it('MiMo Token Plan: quota exhausted', () => {
    expect(
      signal(sub('xiaomi'), 429, {
        error: { code: '429', type: 'limitation', message: 'quota exhausted' },
      }),
    ).toMatchObject({ exhausted: true, scope: 'connection' });
    expect(
      signal(api('xiaomi'), 429, {
        error: { code: '429', type: 'rate_limit', message: 'too many requests' },
      }),
    ).toBeNull();
  });

  // 11
  it('ClinePass: plan limit, spend limit and credits', () => {
    expect(
      signal(sub('cline-pass'), 429, {
        error: 'You have reached your ClinePass limit for this window, please try again later.',
      }),
    ).toMatchObject({ exhausted: true, scope: 'connection' });
    expect(
      signal(sub('cline-pass'), 429, {
        error: {
          code: 'SPEND_LIMIT_EXCEEDED',
          limit_usd: 10,
          spent_usd: 10,
          resets_at: '2026-11-05T11:00:00Z',
        },
      }),
    ).toMatchObject({ exhausted: true, resetInMs: HOUR });
    expect(
      signal(sub('cline-pass'), 402, {
        error: { code: 'insufficient_credits', current_balance: 0 },
      }),
    ).toMatchObject({ exhausted: true });
  });

  // 12
  it('Command Code: RATE_LIMITED with rateLimit.reset, credits', () => {
    expect(
      signal(sub('commandcode'), 429, {
        success: false,
        error: {
          code: 'RATE_LIMITED',
          status: 429,
          message: 'You have reached the usage limit for your plan.',
          rateLimit: { window: 'fiveHour', reset: NOW / 1000 + 5400 },
        },
      }),
    ).toMatchObject({ exhausted: true, scope: 'connection', resetInMs: 1.5 * HOUR });
    expect(
      signal(sub('commandcode'), 400, {
        success: false,
        error: { message: 'Insufficient credits' },
      }),
    ).toMatchObject({ exhausted: true, scope: 'family', family: 'paid' });
    expect(
      signal(sub('commandcode'), 403, { success: false, error: { code: 'upgrade_required' } }),
    ).toMatchObject({ exhausted: true });
    expect(
      signal(sub('commandcode'), 429, { error: { type: 'rate_limit_error', message: 'upstream' } }),
    ).toBeNull();
  });

  // 13
  it('Grok and xAI: credits used up', () => {
    expect(
      signal(sub('xai'), 403, { error: 'You have run out of credits for this period.' }),
    ).toMatchObject({ exhausted: true, scope: 'connection' });
    expect(
      signal(sub('xai'), 429, { code: 'subscription:free-usage-exhausted', error: 'limit' }),
    ).toMatchObject({ exhausted: true });
    expect(
      signal(api('xai'), 403, {
        error:
          'Your team has either used all available credits or reached its monthly spending limit.',
      }),
    ).toMatchObject({ exhausted: true, scope: 'connection' });
    expect(signal(api('xai'), 403, { error: 'Forbidden' })).toBeNull();
  });

  // 14
  it('Nous: paid credits gone, window gauges give the reset', () => {
    expect(
      signal(api('nous'), 404, { status: 404, message: 'insufficient_credits_for_paid_model' }),
    ).toMatchObject({ exhausted: true, scope: 'family', family: 'paid' });
    expect(
      signal(api('nous'), 401, {
        status: 401,
        message: 'API key is invalid, blocked or out of funds',
      }),
    ).toMatchObject({ exhausted: true });
    expect(
      signal(
        sub('nous'),
        402,
        { status: 402, message: 'usage_window_and_credits_exhausted' },
        {
          'x-nous-credits-window-gauges': json([
            { id: 'day', scope: 'all', used_bp: 10000, resets_at_ms: NOW + 4 * HOUR },
            { id: 'week', scope: 'all', used_bp: 4200, resets_at_ms: NOW + 90 * HOUR },
          ]),
        },
      ),
    ).toMatchObject({ exhausted: true, scope: 'family', resetInMs: 4 * HOUR });
  });

  // 15
  it('BytePlus Coding Plan: QuotaExceeded with a reset in China time', () => {
    expect(
      signal(sub('byteplus'), 429, {
        error: {
          code: 'QuotaExceeded',
          message:
            'You have exceeded the usage quota of your plan. It will reset at 2026-11-05 20:00:00 +0800 CST.',
        },
      }),
    ).toMatchObject({ exhausted: true, scope: 'connection', resetInMs: 2 * HOUR });
    expect(
      signal(sub('byteplus'), 429, {
        error: { code: 'QuotaExceeded', message: 'The request has exceeded the quota.' },
      }),
    ).toBeNull();
    expect(
      signal(api('byteplus'), 403, { error: { code: 'AccountOverdueError', message: 'overdue' } }),
    ).toMatchObject({ exhausted: true, scope: 'connection' });
  });

  // 16
  it('Groq: daily limit and blocked_api_access', () => {
    const tpd = {
      error: {
        message:
          'Rate limit reached for model `x` in organization `org` service tier `on_demand` on tokens per day (TPD): Limit 200000, Used 199000, Requested 5000. Please try again in 7m12.5s.',
        type: 'tokens',
        code: 'rate_limit_exceeded',
      },
    };
    expect(signal(api('groq'), 429, tpd)).toMatchObject({
      exhausted: true,
      scope: 'model',
      resetInMs: 432_500,
    });
    expect(
      signal(
        api('groq'),
        429,
        {
          error: {
            message: 'Rate limit reached on requests per day (RPD): Limit 1000.',
            code: 'rate_limit_exceeded',
          },
        },
        { 'x-ratelimit-reset-requests': '2h30m0s' },
      ),
    ).toMatchObject({ exhausted: true, resetInMs: 2.5 * HOUR });
    expect(
      signal(api('groq'), 429, {
        error: {
          message: 'Rate limit reached on tokens per minute (TPM).',
          code: 'rate_limit_exceeded',
        },
      }),
    ).toBeNull();
    expect(
      signal(api('groq'), 400, { error: { code: 'blocked_api_access', message: 'spend limit' } }),
    ).toMatchObject({ exhausted: true, scope: 'connection', resetInMs: NEXT_MONTH });
  });

  // 17
  it('Cerebras: daily bucket spent', () => {
    expect(
      signal(
        api('cerebras'),
        429,
        {
          message: 'Requests per day limit exceeded',
          type: 'too_many_requests_error',
          code: 'request_quota_exceeded',
        },
        {
          'x-ratelimit-remaining-requests-day': '0',
          'x-ratelimit-reset-requests-day': '11726.5',
          'x-ratelimit-remaining-tokens-minute': '60000',
        },
      ),
    ).toMatchObject({ exhausted: true, scope: 'model', resetInMs: 11_726_500 });
    expect(
      signal(
        api('cerebras'),
        429,
        { message: 'Tokens per minute limit exceeded', code: 'token_quota_exceeded' },
        { 'x-ratelimit-remaining-requests-day': '900', 'x-ratelimit-remaining-tokens-minute': '0' },
      ),
    ).toBeNull();
  });

  // 18
  it('OpenRouter: free daily limit, budgets and per-request 402s', () => {
    const rate = {
      error: { code: 429, message: 'Rate limit exceeded: free-models-per-day', metadata: {} },
    };
    expect(
      signal(api('openrouter'), 429, rate, {
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': String(NOW + 14 * HOUR),
      }),
    ).toMatchObject({ exhausted: true, scope: 'family', family: 'free', resetInMs: 14 * HOUR });
    expect(
      signal(
        api('openrouter'),
        429,
        { error: { code: 429, message: 'Rate limit exceeded: free-models-per-min' } },
        { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(NOW + 40_000) },
      ),
    ).toMatchObject({ exhausted: false, resetInMs: 40_000 });
    expect(
      signal(api('openrouter'), 403, {
        error: {
          code: 403,
          message: 'Key limit exceeded. $5 of $5 used; resets 2026-12-01T00:00:00Z.',
          metadata: {
            limit_source: 'openrouter_key_limit',
            scope: 'key_limit',
            limit_usd: 5,
            spend_usd: 5,
            resets_at: '2026-12-01T00:00:00Z',
          },
        },
      }),
    ).toMatchObject({ exhausted: true, scope: 'connection', resetInMs: NEXT_MONTH });
    expect(
      signal(api('openrouter'), 402, {
        error: { code: 402, metadata: { limit_source: 'openrouter_credits' } },
      }),
    ).toMatchObject({ exhausted: true, scope: 'connection' });
    expect(
      signal(api('openrouter'), 402, {
        error: {
          code: 402,
          metadata: { limit_source: 'openrouter_credits', reason: 'weight_exceeds_budget' },
        },
      }),
    ).toMatchObject({ exhausted: false });
    expect(
      signal(api('openrouter'), 402, {
        error: { code: 402, metadata: { limit_source: 'openrouter_in_flight_budget' } },
      }),
    ).toMatchObject({ exhausted: false });
  });

  // 19
  it('Requesty: 412 monthly spend limit of the key', () => {
    expect(
      signal(api('requesty'), 412, { error: 'Reached monthly spend limit for API key' }),
    ).toMatchObject({ exhausted: true, scope: 'connection', resetInMs: NEXT_MONTH });
  });

  // 20
  it('Fireworks: 412 suspended account counts like a 402', () => {
    expect(
      signal(api('fireworks'), 412, { error: { message: 'Account suspended' } }),
    ).toMatchObject({
      exhausted: true,
      scope: 'connection',
    });
    expect(signal(api('fireworks'), 402, '{}')).toMatchObject({
      exhausted: true,
      scope: 'connection',
    });
  });

  // 21
  it('Fastino: credit ceiling and card required', () => {
    for (const code of ['credit_ceiling_reached', 'card_required', 'out_of_credits']) {
      expect(
        signal(api('pioneer'), 403, { code, message: 'x', resolution_url: 'https://example.test' }),
      ).toMatchObject({ exhausted: true, scope: 'connection' });
    }
    expect(signal(api('pioneer'), 403, { code: 'forbidden', message: 'x' })).toBeNull();
  });

  // 22
  it('Bedrock: daily token cap and service quota', () => {
    expect(
      signal(api('bedrock'), 429, {
        message: 'Too many tokens per day, please wait before trying again.',
      }),
    ).toMatchObject({ exhausted: true, scope: 'connection' });
    expect(
      signal(api('bedrock'), 400, { __type: 'ServiceQuotaExceededException', message: 'quota' }),
    ).toMatchObject({ exhausted: true, scope: 'model' });
    expect(signal(api('bedrock'), 429, { message: 'Too many requests' })).toBeNull();
  });

  // 23
  it('Mistral: billing codes and the monthly 1300', () => {
    for (const [status, code] of [
      [402, '2303'],
      [402, '2308'],
      [403, '2306'],
    ] as const) {
      expect(
        signal(api('mistral'), status, { object: 'error', message: 'x', type: 'billing', code }),
      ).toMatchObject({ exhausted: true, scope: 'connection' });
    }
    expect(
      signal(
        api('mistral'),
        429,
        { object: 'error', message: 'Rate limit exceeded', code: '1300' },
        { 'x-ratelimit-remaining-tokens-month': '0' },
      ),
    ).toMatchObject({ exhausted: true, resetInMs: NEXT_MONTH });
    expect(
      signal(
        api('mistral'),
        429,
        { object: 'error', message: 'Rate limit exceeded', code: '1300' },
        { 'x-ratelimit-remaining-req-minute': '0' },
      ),
    ).toBeNull();
  });

  // 24
  it('Qwen: insufficient_quota is a minute limit on the API and exhaustion on the Token Plan', () => {
    const body = {
      error: {
        code: 'insufficient_quota',
        type: 'insufficient_quota',
        message: 'You exceeded your current quota',
      },
    };
    expect(signal(api('qwen'), 429, body)).toMatchObject({ exhausted: false, resetInMs: 60_000 });
    expect(
      signal(sub('qwen'), 429, {
        error: { code: 'insufficient_quota', message: 'Your token-plan quota has been exhausted.' },
      }),
    ).toMatchObject({ exhausted: true, scope: 'connection' });
    expect(
      signal(api('qwen'), 403, {
        error: { code: 'Arrearage', message: 'Access denied, overdue payment' },
      }),
    ).toMatchObject({ exhausted: true, scope: 'connection' });
    expect(
      signal(api('qwen'), 403, {
        error: { code: 'AllocationQuota.FreeTierOnly', message: 'free tier' },
      }),
    ).toMatchObject({ exhausted: true, scope: 'model' });
  });

  // 25
  it('OpenCode: budget with resetsAt, empty balance for the paid models', () => {
    expect(
      signal(api('opencode'), 429, {
        type: 'error',
        error: {
          type: 'BudgetLimitError',
          message: 'budget',
          metadata: { coverage: 'all', resetsAt: '2026-12-01T00:00:00Z' },
        },
      }),
    ).toMatchObject({ exhausted: true, scope: 'family', family: 'paid', resetInMs: NEXT_MONTH });
    expect(
      signal(api('opencode'), 429, {
        error: {
          type: 'BudgetLimitError',
          metadata: { coverage: 'models', resetsAt: '2026-12-01T00:00:00Z' },
        },
      }),
    ).toMatchObject({ scope: 'model', resetInMs: NEXT_MONTH });
    expect(
      signal(api('opencode'), 402, {
        error: {
          type: 'invalid_request_error',
          message: 'Your balance is empty. Switch to an OpenCode Go model',
        },
      }),
    ).toMatchObject({ exhausted: true, scope: 'family', family: 'paid' });
    expect(signal(api('opencode'), 429, { error: { type: 'FreeUsageLimitError' } })).toMatchObject({
      exhausted: true,
      scope: 'model',
    });
  });

  // 26
  it('OpenCode Go: one allowance for the connection, until resetsAt', () => {
    expect(
      signal(sub('opencode-go'), 429, {
        type: 'error',
        error: {
          type: 'GoUsageLimitError',
          message: 'limit',
          metadata: { limitName: '5 hour', workspace: 'wrk_1', resetsAt: '2026-11-05T12:30:00Z' },
        },
      }),
    ).toMatchObject({ exhausted: true, scope: 'connection', resetInMs: 2.5 * HOUR });
  });

  it('keeps the existing Z.ai, Ollama Cloud and generic rules', () => {
    expect(
      signal(sub('zai'), 429, {
        error: { code: '1308', message: 'Usage limit reached, resets at 2026-11-05 20:00:00' },
      }),
    ).toMatchObject({ exhausted: true, resetInMs: 2 * HOUR });
    expect(signal(sub('zai'), 429, { error: { code: '1311' } })).toBeNull();
    expect(
      signal(sub('ollama-cloud'), 429, {
        error: {
          message: 'you (x) have reached your monthly usage limit, upgrade for higher limits',
        },
      }),
    ).toMatchObject({ exhausted: true, scope: 'connection' });
    // A custom endpoint relaying a known shape still cools its model down.
    expect(
      signal(api('custom:abc'), 429, { error: { type: 'FreeUsageLimitError' } }),
    ).toMatchObject({ exhausted: true, scope: 'model' });
    expect(
      signal(api('deepseek'), 402, { error: { message: 'Insufficient Balance' } }),
    ).toMatchObject({
      exhausted: true,
      scope: 'connection',
    });
    expect(signal(api('custom:abc'), 402, '')).toMatchObject({ exhausted: true, scope: 'model' });
  });
});
