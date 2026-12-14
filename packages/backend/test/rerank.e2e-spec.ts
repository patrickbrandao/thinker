/**
 * `POST /v1/rerank` (issue #768) through the whole proxy stack: model
 * resolution, the per-provider upstream path and body, the normalized
 * response, and the request/attempt rows with tokens and cost.
 *
 * Built-in providers (OpenRouter, Eden AI, Qwen) are answered by a
 * `global.fetch` stub with the response shapes of their dossiers; a custom
 * OpenAI-compatible provider is a real loopback server.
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
  TEST_USER_ID,
} from './helpers';
import { encrypt, getEncryptionSecret } from '../src/common/utils/crypto.util';
import { RoutingCacheService } from '../src/routing/routing-core/routing-cache.service';

let app: INestApplication;
let ds: DataSource;
let originalFetch: typeof global.fetch;
let customServer: http.Server;
let customPort: number;

interface UpstreamCall {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}
const calls: UpstreamCall[] = [];
/** Status the stub answers with per host; 200 when absent. */
const failing = new Map<string, number>();

const STUB_HOSTS = ['openrouter.ai', 'api.edenai.run', 'dashscope-intl.aliyuncs.com'];

const api = () => request(app.getHttpServer());
const rerank = (body: Record<string, unknown>) =>
  api().post('/v1/rerank').set('Authorization', `Bearer ${TEST_OTLP_KEY}`).send(body);

const DOCS = ['Paris is the capital of France.', 'Bananas are yellow.', 'Berlin is in Germany.'];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

async function connection(id: string, provider: string, region: string | null = null) {
  const now = new Date().toISOString().replace('T', ' ').replace('Z', '').slice(0, 19);
  await ds.query(
    `INSERT INTO tenant_providers
       (id, tenant_id, created_by_user_id, agent_id, provider, auth_type, api_key_encrypted,
        is_active, connected_at, updated_at, key_prefix, label, priority, cached_models, region)
     VALUES ($1,$2,$3,$4,$5,'api_key',$6,true,$7,$7,'sk-test','Default',0,'[]',$8)`,
    [
      id,
      TEST_TENANT_ID,
      TEST_USER_ID,
      TEST_AGENT_ID,
      provider,
      encrypt(`fake-${id}`, getEncryptionSecret()),
      now,
      region,
    ],
  );
  await ds.query(
    `INSERT INTO agent_enabled_providers (agent_id, tenant_provider_id) VALUES ($1,$2)`,
    [TEST_AGENT_ID, id],
  );
}

async function settle(): Promise<void> {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const rows = await ds.query(
      `SELECT COUNT(*)::int AS n FROM requests WHERE tenant_id = $1 AND status = 'pending'`,
      [TEST_TENANT_ID],
    );
    if (Number(rows[0].n) === 0) return;
    await new Promise((r) => setTimeout(r, 50));
  }
}

async function onlyRequest() {
  const reqs = await ds.query(
    `SELECT * FROM requests WHERE tenant_id = $1 AND api_mode = 'rerank'`,
    [TEST_TENANT_ID],
  );
  expect(reqs).toHaveLength(1);
  const attempts = await ds.query(
    `SELECT * FROM agent_messages WHERE request_id = $1 ORDER BY attempt_number`,
    [reqs[0].id],
  );
  return { req: reqs[0], attempts };
}

beforeAll(async () => {
  customServer = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c: Buffer) => (raw += c.toString()));
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (req.url?.endsWith('/models')) {
        res.end(JSON.stringify({ object: 'list', data: [{ id: 'mock-rerank', object: 'model' }] }));
        return;
      }
      const body = JSON.parse(raw || '{}') as Record<string, unknown>;
      calls.push({ url: `custom${req.url}`, headers: {}, body });
      // llama-server / Jina shape: no id, no document, raw scores.
      res.end(
        JSON.stringify({
          model: body.model,
          object: 'list',
          usage: { prompt_tokens: 40, total_tokens: 40 },
          results: [
            { index: 2, relevance_score: -1.5 },
            { index: 0, relevance_score: 3.2 },
          ],
        }),
      );
    });
  });
  await new Promise<void>((resolve) => customServer.listen(0, '127.0.0.1', resolve));
  customPort = (customServer.address() as { port: number }).port;

  app = await createTestApp();
  ds = app.get(DataSource);

  await connection('rr-openrouter', 'openrouter');
  await connection('rr-edenai', 'edenai');
  await connection('rr-qwen', 'qwen', 'singapore');

  await api()
    .post('/api/v1/routing/test-agent/custom-providers')
    .set('X-API-Key', TEST_API_KEY)
    .send({
      name: 'rrlocal',
      base_url: `http://127.0.0.1:${customPort}/v1`,
      apiKey: 'mock-key',
      models: [{ model_name: 'mock-rerank', input_price_per_million_tokens: 2 }],
    })
    .expect(201);
  app.get(RoutingCacheService).invalidateAgent(TEST_AGENT_ID);

  originalFetch = global.fetch;
  global.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const parsed = new URL(url);
    if (!STUB_HOSTS.includes(parsed.hostname)) return originalFetch(input, init);
    const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<
      string,
      unknown
    >;
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string>, body });
    const status = failing.get(parsed.hostname);
    if (status) return json({ error: { message: 'upstream down', code: status } }, status);
    if (parsed.hostname === 'openrouter.ai') {
      return json({
        id: 'gen-rerank-1',
        model: body.model,
        provider: 'Cohere',
        results: [
          { index: 0, relevance_score: 0.98, document: { text: DOCS[0] } },
          { index: 2, relevance_score: 0.4, document: { text: DOCS[2] } },
          { index: 1, relevance_score: 0.01, document: { text: DOCS[1] } },
        ],
        usage: { search_units: 1, total_tokens: 30, cost: 0.002 },
      });
    }
    if (parsed.hostname === 'api.edenai.run') {
      return json({
        id: 'eden-1',
        results: [
          { index: 0, relevance_score: 0.9 },
          { index: 2, relevance_score: 0.3 },
        ],
        usage: { search_units: 1, total_tokens: null },
        cost: 0.001,
        provider: 'vertex',
      });
    }
    // Qwen compatible-api.
    return json({
      object: 'list',
      id: 'qwen-1',
      model: body.model,
      results: [
        { index: 0, relevance_score: 0.93 },
        { index: 2, relevance_score: 0.2 },
        { index: 1, relevance_score: 0.05 },
      ],
      usage: { total_tokens: 1000 },
    });
  }) as typeof fetch;
}, 60000);

afterAll(async () => {
  if (originalFetch) global.fetch = originalFetch;
  await app?.close();
  customServer?.close();
});

beforeEach(async () => {
  calls.length = 0;
  failing.clear();
  await settle();
  await ds.query(`DELETE FROM agent_messages WHERE tenant_id = $1`, [TEST_TENANT_ID]);
  await ds.query(`DELETE FROM requests WHERE tenant_id = $1`, [TEST_TENANT_ID]);
  await ds.query(`DELETE FROM virtual_models WHERE agent_id = $1`, [TEST_AGENT_ID]);
  app.get(RoutingCacheService).invalidateAgent(TEST_AGENT_ID);
});

describe('POST /v1/rerank', () => {
  it('forwards to OpenRouter and records the reported cost', async () => {
    const res = await rerank({
      model: 'openrouter/cohere/rerank-v3.5',
      query: 'capital of France',
      documents: [DOCS[0], { text: DOCS[1] }, DOCS[2]],
      top_n: 2,
    }).expect(200);

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://openrouter.ai/api/v1/rerank');
    expect(calls[0].body).toEqual({
      model: 'cohere/rerank-v3.5',
      query: 'capital of France',
      documents: DOCS,
      top_n: 2,
    });
    expect(res.body).toEqual({
      id: 'gen-rerank-1',
      model: 'openrouter/cohere/rerank-v3.5',
      results: [
        { index: 0, relevance_score: 0.98, document: { text: DOCS[0] } },
        { index: 2, relevance_score: 0.4, document: { text: DOCS[2] } },
      ],
      usage: { total_tokens: 30, search_units: 1 },
    });
    expect(res.headers['x-thinker-cost-usd']).toBe('0.002');

    const { req, attempts } = await onlyRequest();
    expect(req.status).toBe('success');
    expect(req.requested_model).toBe('openrouter/cohere/rerank-v3.5');
    expect(attempts).toHaveLength(1);
    expect(attempts[0].service_type).toBe('rerank');
    expect(attempts[0].provider).toBe('openrouter');
    expect(attempts[0].input_tokens).toBe(30);
    expect(Number(attempts[0].cost_usd)).toBeCloseTo(0.002, 10);
    expect(attempts[0].served_provider).toBe('Cohere');
  });

  it('drops documents when return_documents is false', async () => {
    const res = await rerank({
      model: 'openrouter/cohere/rerank-v3.5',
      query: 'q',
      documents: DOCS,
      return_documents: false,
    }).expect(200);
    expect(res.body.results[0]).toEqual({ index: 0, relevance_score: 0.98 });
    // OpenRouter has no return_documents field.
    expect(calls[0].body).not.toHaveProperty('return_documents');
  });

  it('uses Eden AI /v3/rerank and its top-level cost', async () => {
    const res = await rerank({
      model: 'edenai/vertex/semantic-ranker-default-004',
      query: 'q',
      documents: DOCS,
      return_documents: true,
    }).expect(200);
    expect(calls[0].url).toBe('https://api.edenai.run/v3/rerank');
    expect(calls[0].body.model).toBe('vertex/semantic-ranker-default-004');
    expect(calls[0].body.return_documents).toBe(true);
    // Eden omitted the text: Thinker fills it from the request.
    expect(res.body.results[0]).toEqual({
      index: 0,
      relevance_score: 0.9,
      document: { text: DOCS[0] },
    });
    const { attempts } = await onlyRequest();
    expect(Number(attempts[0].cost_usd)).toBeCloseTo(0.001, 10);
  });

  it('uses Qwen compatible-api on the region host and prices tokens from the seed', async () => {
    const res = await rerank({ model: 'qwen/qwen3-rerank', query: 'q', documents: DOCS }).expect(
      200,
    );
    expect(calls[0].url).toBe('https://dashscope-intl.aliyuncs.com/compatible-api/v1/reranks');
    expect(res.body.usage).toEqual({ total_tokens: 1000 });
    const { attempts } = await onlyRequest();
    // 1000 tokens * $0.10 / 1M
    expect(Number(attempts[0].cost_usd)).toBeCloseTo(0.0001, 10);
  });

  it('forwards to a custom OpenAI-compatible provider at <base>/v1/rerank with its catalog price', async () => {
    const res = await rerank({
      model: 'rrlocal/mock-rerank',
      query: 'q',
      documents: DOCS,
      return_documents: true,
    }).expect(200);
    expect(calls[0].url).toBe('custom/v1/rerank');
    expect(calls[0].body.model).toBe('mock-rerank');
    expect(res.body.results).toEqual([
      { index: 0, relevance_score: 3.2, document: { text: DOCS[0] } },
      { index: 2, relevance_score: -1.5, document: { text: DOCS[2] } },
    ]);
    const { attempts } = await onlyRequest();
    expect(attempts[0].input_tokens).toBe(40);
    // 40 tokens * $2 / 1M
    expect(Number(attempts[0].cost_usd)).toBeCloseTo(0.00008, 10);
  });

  it('routes a virtual model through its own routes, falling back on a 5xx', async () => {
    await ds.query(
      `INSERT INTO virtual_models
         (id, tenant_id, agent_id, name, sort_order, enabled, override_route, fallback_routes,
          continue_on_default, response_mode, output_modality)
       VALUES ('rr-vm', $1, $2, 'my-reranker', 1, true, $3::jsonb, $4::jsonb, false, 'buffered', 'text')`,
      [
        TEST_TENANT_ID,
        TEST_AGENT_ID,
        JSON.stringify({ provider: 'edenai', authType: 'api_key', model: 'vertex/x' }),
        JSON.stringify([{ provider: 'qwen', authType: 'api_key', model: 'qwen3-rerank' }]),
      ],
    );
    app.get(RoutingCacheService).invalidateAgent(TEST_AGENT_ID);
    failing.set('api.edenai.run', 503);

    const res = await rerank({ model: 'my-reranker', query: 'q', documents: DOCS }).expect(200);
    expect(res.body.model).toBe('my-reranker');
    expect(calls.map((c) => new URL(c.url).hostname)).toEqual([
      'api.edenai.run',
      'dashscope-intl.aliyuncs.com',
    ]);
    const { req, attempts } = await onlyRequest();
    expect(req.status).toBe('success');
    expect(attempts.map((a: { status: string }) => a.status)).toEqual(['failed', 'success']);
    expect(attempts[0].superseded).toBe(true);
    expect(attempts[1].virtual_model_name).toBe('my-reranker');
  });

  it('answers M302 for a model no connection serves, without falling back to chat', async () => {
    const res = await rerank({ model: 'auto', query: 'q', documents: DOCS }).expect(404);
    expect(res.body.error.code).toBe('M302');
    expect(calls).toHaveLength(0);
    const { req } = await onlyRequest();
    expect(req.status).toBe('failed');
  });

  it('refuses a provider without a rerank route', async () => {
    await connection('rr-atlas', 'atlascloud');
    app.get(RoutingCacheService).invalidateAgent(TEST_AGENT_ID);
    const res = await rerank({ model: 'atlascloud/some-model', query: 'q', documents: DOCS });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toContain('no rerank route');
  });

  it('validates the body', async () => {
    await rerank({ model: 'qwen/qwen3-rerank', query: 'q', documents: [] }).expect(400);
    await rerank({ model: 'qwen/qwen3-rerank', query: 'q', documents: [{ foo: 1 }] }).expect(400);
    await rerank({ model: 'qwen/qwen3-rerank', query: 'q', documents: DOCS, top_n: 0 }).expect(400);
    expect(calls).toHaveLength(0);
  });

  it('requires the harness key', async () => {
    await api()
      .post('/v1/rerank')
      .send({ model: 'qwen/qwen3-rerank', query: 'q', documents: DOCS })
      .expect(401);
  });
});
