/**
 * OpenAI API (API key) with an admin key: cost and tokens of the current
 * calendar month and the organization's monthly spend limit, read from the
 * Admin API. Project keys cannot read these routes, so the adapter runs only
 * for connections that also hold an admin key, and sends only that key.
 *
 * Source: docs/externos/api/api-openai.md, "Cotas, créditos e saldo":
 * - GET /v1/organization/costs?start_time&bucket_width=1d → daily buckets,
 *   `results[].amount{value, currency:"usd"}`; paged by `next_page`.
 * - GET /v1/organization/usage/completions?start_time&bucket_width=1d →
 *   `results[].input_tokens|input_cached_tokens|output_tokens|num_model_requests`.
 * - GET /v1/organization/spend_limit → `threshold_amount` in cents,
 *   `enforcement.status` inactive|enforcing; 404 when no limit is set.
 * None of these was seen on the wire yet: every field is read defensively.
 */
import type { QuotaSpendReading, QuotaUsageReading } from '../quota-snapshot';
import {
  bearer,
  failure,
  nextMonthUtcIso,
  numberOf,
  rec,
  stringOf,
  type QuotaPollAdapter,
  type QuotaPollHttp,
  type QuotaPollResponse,
  type Rec,
} from './quota-poll.types';

const OPENAI_API = 'https://api.openai.com';
/** A month has at most 31 daily buckets; a few pages cover any grouping. */
const MAX_PAGES = 5;

/** 00:00 UTC of the first day of the month of `now`, in Unix seconds. */
export function monthStartUnix(now: number): number {
  const d = new Date(now);
  return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000);
}

type PageResult = { ok: true; results: Rec[] } | { ok: false; response: QuotaPollResponse };

/** Every `data[].results[]` of a paged Admin API listing. */
async function readBuckets(
  http: QuotaPollHttp,
  path: string,
  adminKey: string,
  startTime: number,
): Promise<PageResult> {
  const results: Rec[] = [];
  let page: string | undefined;
  for (let i = 0; i < MAX_PAGES; i++) {
    const query = new URLSearchParams({
      start_time: String(startTime),
      bucket_width: '1d',
      limit: '31',
    });
    if (page) query.set('page', page);
    const response = await http({
      url: `${OPENAI_API}${path}?${query.toString()}`,
      headers: bearer(adminKey),
    });
    if (response.status !== 200) return { ok: false, response };
    const body = rec(response.json);
    const data = Array.isArray(body?.data) ? body.data : [];
    for (const bucket of data) {
      const bucketResults = rec(bucket)?.results;
      if (!Array.isArray(bucketResults)) continue;
      for (const r of bucketResults) {
        const item = rec(r);
        if (item) results.push(item);
      }
    }
    page = body?.has_more === true ? stringOf(body.next_page) : undefined;
    if (!page) break;
  }
  return { ok: true, results };
}

function sum(results: Rec[], field: string): number | undefined {
  let total: number | undefined;
  for (const r of results) {
    const n = numberOf(r[field]);
    if (n !== undefined) total = (total ?? 0) + n;
  }
  return total;
}

/** USD cost of the results; other currencies (none documented) are skipped. */
function sumUsd(results: Rec[]): number {
  let total = 0;
  for (const r of results) {
    const amount = rec(r.amount);
    const currency = (stringOf(amount?.currency) ?? 'usd').toLowerCase();
    const value = numberOf(amount?.value);
    if (value !== undefined && currency === 'usd') total += value;
  }
  return Math.round(total * 1e6) / 1e6;
}

export const openaiAdminAdapter: QuotaPollAdapter = {
  id: 'openai:admin',
  documented: true,
  // The Admin API is not a hot path: a conservative pace keeps it cheap.
  minIntervalMs: 15 * 60_000,
  usesAdminKey: true,
  supports: (c) => c.provider === 'openai' && c.authType === 'api_key' && !!c.adminKey,
  async poll(conn, http, now) {
    const adminKey = conn.adminKey;
    if (!adminKey) return { status: 'unavailable', message: 'no admin key' };
    const start = monthStartUnix(now);

    const costs = await readBuckets(http, '/v1/organization/costs', adminKey, start);
    if (!costs.ok) return failure(costs.response);

    const spend: QuotaSpendReading = {
      amount: sumUsd(costs.results),
      currency: 'USD',
      resetsAt: nextMonthUtcIso(now),
      label: 'Spend this month',
    };

    const limitResponse = await http({
      url: `${OPENAI_API}/v1/organization/spend_limit`,
      headers: bearer(adminKey),
    });
    if (limitResponse.status === 200) {
      const body = rec(limitResponse.json);
      const cents = numberOf(body?.threshold_amount);
      const currency = (stringOf(body?.currency) ?? 'USD').toUpperCase();
      if (cents !== undefined && currency === 'USD') spend.limit = cents / 100;
      const status = stringOf(rec(body?.enforcement)?.status);
      if (status) spend.enforcing = status === 'enforcing';
    }
    // 404 is "no limit set"; any other failure just leaves the limit out.

    let usage: QuotaUsageReading | undefined;
    const completions = await readBuckets(
      http,
      '/v1/organization/usage/completions',
      adminKey,
      start,
    );
    if (completions.ok) {
      usage = { period: 'month', label: 'Tokens this month' };
      const input = sum(completions.results, 'input_tokens');
      const cached = sum(completions.results, 'input_cached_tokens');
      const output = sum(completions.results, 'output_tokens');
      const requests = sum(completions.results, 'num_model_requests');
      usage.inputTokens = input ?? 0;
      usage.outputTokens = output ?? 0;
      if (cached !== undefined) usage.cachedInputTokens = cached;
      if (requests !== undefined) usage.requests = requests;
    }

    return { status: 'ok', reading: { spend, ...(usage ? { usage } : {}) } };
  },
};
