import { monthStartUnix, openaiAdminAdapter } from './openai-admin-adapter';
import type { QuotaPollConnection, QuotaPollRequest, QuotaPollResponse } from './quota-poll.types';

/**
 * Mock Admin API answers shaped as the api-openai dossier documents them
 * ("Cotas, créditos e saldo"); none of them was captured live.
 */
const NOW = Date.parse('2026-12-09T15:30:00Z');
const START = Date.parse('2026-12-01T00:00:00Z') / 1000;

const conn: QuotaPollConnection = {
  provider: 'openai',
  authType: 'api_key',
  secret: 'sk-proj-inference',
  adminKey: 'sk-admin-test',
};

function res(status: number, json: unknown): QuotaPollResponse {
  return { status, json, text: JSON.stringify(json), headers: new Headers() };
}

const costBucket = (day: number, ...values: number[]) => ({
  object: 'bucket',
  start_time: START + day * 86400,
  end_time: START + (day + 1) * 86400,
  results: values.map((value) => ({
    object: 'organization.costs.result',
    amount: { value, currency: 'usd' },
  })),
});

const usageBucket = (day: number, input: number, cached: number, output: number, n: number) => ({
  object: 'bucket',
  start_time: START + day * 86400,
  end_time: START + (day + 1) * 86400,
  results: [
    {
      object: 'organization.usage.completions.result',
      input_tokens: input,
      input_cached_tokens: cached,
      output_tokens: output,
      num_model_requests: n,
    },
  ],
});

function router(routes: Record<string, (req: QuotaPollRequest) => QuotaPollResponse>) {
  const calls: QuotaPollRequest[] = [];
  const http = jest.fn(async (req: QuotaPollRequest) => {
    calls.push(req);
    const url = new URL(req.url);
    const handler = routes[url.pathname];
    return handler ? handler(req) : res(404, { error: { message: 'not found' } });
  });
  return { http, calls };
}

describe('openaiAdminAdapter', () => {
  it('runs only for OpenAI API-key connections that hold an admin key', () => {
    expect(openaiAdminAdapter.supports(conn)).toBe(true);
    expect(openaiAdminAdapter.supports({ ...conn, adminKey: undefined })).toBe(false);
    expect(openaiAdminAdapter.supports({ ...conn, authType: 'subscription' })).toBe(false);
    expect(openaiAdminAdapter.supports({ ...conn, provider: 'groq' })).toBe(false);
    expect(openaiAdminAdapter.usesAdminKey).toBe(true);
    expect(openaiAdminAdapter.minIntervalMs).toBeGreaterThanOrEqual(15 * 60_000);
  });

  it('starts the month at 00:00 UTC of the first day', () => {
    expect(monthStartUnix(NOW)).toBe(START);
  });

  it('sums the month cost over pages, reads the limit and the tokens', async () => {
    const { http, calls } = router({
      '/v1/organization/costs': (req) =>
        new URL(req.url).searchParams.get('page') === 'p2'
          ? res(200, {
              object: 'page',
              data: [costBucket(2, 0.5)],
              has_more: false,
              next_page: null,
            })
          : res(200, {
              object: 'page',
              data: [costBucket(0, 1.25, 0.25), costBucket(1, 3)],
              has_more: true,
              next_page: 'p2',
            }),
      '/v1/organization/spend_limit': () =>
        res(200, {
          object: 'organization.spend_limit',
          threshold_amount: 5000,
          currency: 'USD',
          interval: 'month',
          enforcement: { status: 'inactive' },
        }),
      '/v1/organization/usage/completions': () =>
        res(200, {
          object: 'page',
          data: [usageBucket(0, 1000, 200, 300, 4), usageBucket(1, 500, 0, 100, 2)],
          has_more: false,
          next_page: null,
        }),
    });
    const result = await openaiAdminAdapter.poll(conn, http, NOW);
    expect(result.status).toBe('ok');
    expect(result.reading?.spend).toEqual({
      amount: 5,
      currency: 'USD',
      limit: 50,
      enforcing: false,
      resetsAt: '2027-01-01T00:00:00.000Z',
      label: 'Spend this month',
    });
    expect(result.reading?.usage).toEqual({
      period: 'month',
      label: 'Tokens this month',
      inputTokens: 1500,
      cachedInputTokens: 200,
      outputTokens: 400,
      requests: 6,
    });
    // Only the admin key goes out, only to api.openai.com, from the month start.
    for (const call of calls) {
      expect(call.url.startsWith('https://api.openai.com/v1/organization/')).toBe(true);
      expect(call.headers?.authorization).toBe('Bearer sk-admin-test');
    }
    const first = new URL(calls[0].url);
    expect(first.searchParams.get('start_time')).toBe(String(START));
    expect(first.searchParams.get('bucket_width')).toBe('1d');
  });

  it('treats a 404 spend limit as no limit and flags an enforcing one', async () => {
    const noLimit = router({
      '/v1/organization/costs': () => res(200, { data: [costBucket(0, 2)], has_more: false }),
      '/v1/organization/usage/completions': () => res(200, { data: [], has_more: false }),
    });
    const a = await openaiAdminAdapter.poll(conn, noLimit.http, NOW);
    expect(a.reading?.spend).toMatchObject({ amount: 2 });
    expect(a.reading?.spend?.limit).toBeUndefined();
    expect(a.reading?.spend?.enforcing).toBeUndefined();

    const enforcing = router({
      '/v1/organization/costs': () => res(200, { data: [costBucket(0, 100)], has_more: false }),
      '/v1/organization/spend_limit': () =>
        res(200, {
          threshold_amount: 10000,
          currency: 'USD',
          enforcement: { status: 'enforcing' },
        }),
      '/v1/organization/usage/completions': () => res(500, {}),
    });
    const b = await openaiAdminAdapter.poll(conn, enforcing.http, NOW);
    expect(b.status).toBe('ok');
    expect(b.reading?.spend).toMatchObject({ amount: 100, limit: 100, enforcing: true });
    // Usage failing does not drop the spend.
    expect(b.reading?.usage).toBeUndefined();
  });

  it('reports a rejected admin key as unavailable', async () => {
    const { http } = router({
      '/v1/organization/costs': () => res(401, { error: { code: 'invalid_api_key' } }),
    });
    const result = await openaiAdminAdapter.poll(conn, http, NOW);
    expect(result).toMatchObject({ status: 'unavailable', message: 'HTTP 401' });
    expect(http).toHaveBeenCalledTimes(1);
  });
});
