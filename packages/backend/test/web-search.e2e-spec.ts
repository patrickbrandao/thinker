/**
 * `POST /v1/search` and `POST /v1/web/fetch` through the whole proxy stack:
 * a loopback SearXNG (answers as the real one, 2026.12.12) and Tavily behind a
 * `global.fetch` stub with its documented shapes.
 */
import { INestApplication } from '@nestjs/common';
import * as http from 'http';
import { DataSource } from 'typeorm';
import request from 'supertest';
import {
  createTestApp,
  TEST_AGENT_ID,
  TEST_API_KEY,
  TEST_OTLP_KEY,
  TEST_TENANT_ID,
} from './helpers';
import { ProviderModelFetcherService } from '../src/model-discovery/provider-model-fetcher.service';
import { RoutingCacheService } from '../src/routing/routing-core/routing-cache.service';

let app: INestApplication;
let ds: DataSource;
let originalFetch: typeof global.fetch;
let server: http.Server;
let enginesDown = false;
let tavilyStatus = 200;
const tavilyCalls: { path: string; auth: string; body: Record<string, unknown> }[] = [];
const searxCalls: URLSearchParams[] = [];

const api = () => request(app.getHttpServer());
const post = (path: string, body: Record<string, unknown>) =>
  api()
    .post(path)
    .set({ Authorization: `Bearer ${TEST_OTLP_KEY}` })
    .send(body);
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

async function attempts(apiMode: string) {
  const deadline = Date.now() + 5000;
  for (;;) {
    const [req] = await ds.query(`SELECT * FROM requests WHERE tenant_id = $1 AND api_mode = $2`, [
      TEST_TENANT_ID,
      apiMode,
    ]);
    if (req && req.status !== 'pending') {
      return ds.query(
        `SELECT * FROM agent_messages WHERE request_id = $1 ORDER BY attempt_number`,
        [req.id],
      );
    }
    if (Date.now() > deadline) throw new Error('request not recorded');
    await new Promise((r) => setTimeout(r, 50));
  }
}

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (req.url === '/config') {
        res.end(JSON.stringify({ version: '2026.12.12', engines: [{ name: 'brave' }] }));
        return;
      }
      const form = new URLSearchParams(Buffer.concat(chunks).toString());
      if (!form.get('q')) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'No query' }));
        return;
      }
      searxCalls.push(form);
      const item = { title: 'Local', url: 'https://l.com', content: 'c', publishedDate: null };
      res.end(
        JSON.stringify({
          query: form.get('q'),
          results: enginesDown ? [] : [item],
          unresponsive_engines: enginesDown ? [['brave', 'timeout']] : [],
        }),
      );
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };

  app = await createTestApp();
  ds = app.get(DataSource);
  originalFetch = global.fetch;
  global.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url,
    );
    if (url.hostname !== 'api.tavily.com') return originalFetch(input, init);
    tavilyCalls.push({
      path: url.pathname,
      auth: new Headers(init?.headers).get('authorization') ?? '',
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
    });
    if (tavilyStatus !== 200)
      return json({ detail: { error: 'Plan limit reached' } }, tavilyStatus);
    if (url.pathname === '/extract') {
      return json({
        results: [{ url: 'https://a.com', raw_content: '# A' }],
        failed_results: [],
        usage: { credits: 1 },
        request_id: 'e1',
      });
    }
    return json({
      results: [{ title: 'Cloud', url: 'https://t.com', content: 'c' }],
      usage: { credits: 1 },
      request_id: 's1',
    });
  }) as typeof fetch;

  await api()
    .post('/api/v1/routing/test-agent/providers')
    .set('X-API-Key', TEST_API_KEY)
    .send({ provider: 'tavily', apiKey: 'tvly-fake-0123456789abcdef', authType: 'api_key' })
    .expect(201);
  await api()
    .post('/api/v1/routing/test-agent/custom-providers')
    .set('X-API-Key', TEST_API_KEY)
    .send({
      name: 'searx',
      local_type: 'searxng',
      local_config: { scheme: 'http', host: '127.0.0.1', port },
      models: [
        {
          model_name: 'searxng',
          output_modalities: ['search'],
          input_price_per_million_tokens: 0,
          output_price_per_million_tokens: 0,
        },
      ],
    })
    .expect(201);
  // The harness stubs discovery: fill the catalog with what the real one lists.
  const listed = await new ProviderModelFetcherService().fetch('tavily', 'unused', 'api_key');
  await ds.query(
    `UPDATE tenant_providers SET cached_models = $2
      WHERE tenant_id = $1 AND provider = 'tavily'`,
    [TEST_TENANT_ID, JSON.stringify(listed.map((m) => ({ ...m, authType: 'api_key' })))],
  );
  app.get(RoutingCacheService).invalidateAgent(TEST_AGENT_ID);
}, 60000);

afterAll(async () => {
  if (originalFetch) global.fetch = originalFetch;
  await app?.close();
  server?.close();
});

beforeEach(async () => {
  enginesDown = false;
  tavilyStatus = 200;
  tavilyCalls.length = 0;
  searxCalls.length = 0;
  await ds.query(`DELETE FROM agent_messages WHERE tenant_id = $1`, [TEST_TENANT_ID]);
  await ds.query(`DELETE FROM requests WHERE tenant_id = $1`, [TEST_TENANT_ID]);
});

describe('POST /v1/search', () => {
  it('lists the search models', async () => {
    const res = await api()
      .get('/v1/models')
      .set({ Authorization: `Bearer ${TEST_OTLP_KEY}` })
      .expect(200);
    const ids = res.body.data.map((m: { id: string }) => m.id);
    expect(ids).toEqual(
      expect.arrayContaining(['searx/searxng', 'tavily/search', 'tavily/extract']),
    );
  });

  it('uses the local server when no model is named, at no cost', async () => {
    const res = await post('/v1/search', { query: 'hello' }).expect(200);
    expect(res.body).toEqual({
      object: 'search',
      results: [
        { title: 'Local', url: 'https://l.com', snippet: 'c', date: null, last_updated: null },
      ],
    });
    expect(searxCalls[0]!.get('format')).toBe('json');
    expect(tavilyCalls).toHaveLength(0);
    const [row] = await attempts('search');
    expect(row.service_type).toBe('search');
    expect(Number(row.cost_usd)).toBe(0);
  });

  it('falls back to Tavily when no engine answers', async () => {
    enginesDown = true;
    const res = await post('/v1/search', { query: 'hello' }).expect(200);
    expect(res.body.results[0].title).toBe('Cloud');
    expect(tavilyCalls[0]).toMatchObject({
      path: '/search',
      auth: 'Bearer tvly-fake-0123456789abcdef',
      body: { query: 'hello', search_depth: 'basic' },
    });
    const rows = await attempts('search');
    expect(rows).toHaveLength(2);
    expect(rows[0].error_message).toContain('brave (timeout)');
    expect(Number(rows[1].cost_usd)).toBeCloseTo(0.008);
  });

  it('honours the model and passes a plan limit on', async () => {
    tavilyStatus = 432;
    const res = await post('/v1/search', { query: 'hello', model: 'tavily/search-fast' });
    expect(res.status).toBe(432);
    expect(res.body.error.message).toContain('Plan limit reached');
    expect(tavilyCalls[0]!.body.search_depth).toBe('fast');
  });

  it('rejects a bad body and a chat model', async () => {
    await post('/v1/search', {}).expect(400);
    await post('/v1/search', { query: 'x', model: 'tavily/extract' }).expect((r) =>
      expect(r.status).toBeGreaterThanOrEqual(400),
    );
    expect(tavilyCalls).toHaveLength(0);
  });
});

describe('POST /v1/web/fetch', () => {
  it('reads a page through Tavily', async () => {
    const res = await post('/v1/web/fetch', { url: 'https://a.com' }).expect(200);
    expect(res.body).toMatchObject({ object: 'web_fetch', url: 'https://a.com', content: '# A' });
    const [row] = await attempts('web_fetch');
    expect(Number(row.cost_usd)).toBeCloseTo(0.008);
  });
});
