/**
 * The routed non-chat services (`routing/services/`) through the whole proxy
 * stack: `POST /v1/completions`, `/v1/moderations`, `/v1/ocr` and
 * `/v1/audio/translations`, plus what Codex reads from a gateway
 * (`GET /v1/models?client_version=`, `GET /v1/usage/me`).
 *
 * A custom OpenAI-compatible provider is a real loopback server (it also
 * checks the custom key header); Mistral is answered by a `global.fetch` stub
 * with the shapes probed live (chat-shaped FIM, moderation without `flagged`).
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
let server: http.Server;
let port: number;

interface UpstreamCall {
  url: string;
  headers: Record<string, string | string[] | undefined>;
  body: Record<string, unknown>;
  raw: string;
}
const calls: UpstreamCall[] = [];
let completionsStatus = 200;

const api = () => request(app.getHttpServer());
const auth = { Authorization: `Bearer ${TEST_OTLP_KEY}` };
const post = (path: string, body: Record<string, unknown>) => api().post(path).set(auth).send(body);

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

async function connection(id: string, provider: string) {
  const now = new Date().toISOString().replace('T', ' ').replace('Z', '').slice(0, 19);
  await ds.query(
    `INSERT INTO tenant_providers
       (id, tenant_id, created_by_user_id, agent_id, provider, auth_type, api_key_encrypted,
        is_active, connected_at, updated_at, key_prefix, label, priority, cached_models)
     VALUES ($1,$2,$3,$4,$5,'api_key',$6,true,$7,$7,'sk-test','Default',0,'[]')`,
    [
      id,
      TEST_TENANT_ID,
      TEST_USER_ID,
      TEST_AGENT_ID,
      provider,
      encrypt(`fake-${id}`, getEncryptionSecret()),
      now,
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

async function recorded(apiMode: string) {
  await settle();
  const reqs = await ds.query(`SELECT * FROM requests WHERE tenant_id = $1 AND api_mode = $2`, [
    TEST_TENANT_ID,
    apiMode,
  ]);
  expect(reqs).toHaveLength(1);
  const attempts = await ds.query(
    `SELECT * FROM agent_messages WHERE request_id = $1 ORDER BY attempt_number`,
    [reqs[0].id],
  );
  return { req: reqs[0], attempts };
}

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('latin1');
      const url = req.url ?? '';
      if (url.endsWith('/models')) {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ object: 'list', data: [{ id: 'mock-text', object: 'model' }] }));
        return;
      }
      let body: Record<string, unknown> = {};
      try {
        body = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        // multipart upload
      }
      calls.push({ url: `custom${url}`, headers: req.headers, body, raw });
      if (url.endsWith('/completions') && completionsStatus !== 200) {
        res.statusCode = completionsStatus;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ error: { message: 'overloaded' } }));
        return;
      }
      if (url.endsWith('/completions') && body.stream === true) {
        res.setHeader('content-type', 'text/event-stream');
        const chunk = (text: string, extra: Record<string, unknown> = {}) =>
          `data: ${JSON.stringify({
            id: 'cmpl-1',
            object: 'text_completion',
            model: body.model,
            choices: [{ index: 0, text, finish_reason: null }],
            ...extra,
          })}\n\n`;
        res.write(chunk('Par'));
        res.write(chunk('is', { usage: { prompt_tokens: 5, completion_tokens: 2 } }));
        res.end('data: [DONE]\n\n');
        return;
      }
      res.setHeader('content-type', 'application/json');
      if (url.endsWith('/completions')) {
        res.end(
          JSON.stringify({
            id: 'cmpl-1',
            object: 'text_completion',
            model: body.model,
            choices: [{ index: 0, text: ' Paris', finish_reason: 'stop' }],
            usage: { prompt_tokens: 5, completion_tokens: 1, total_tokens: 6 },
          }),
        );
      } else if (url.endsWith('/moderations')) {
        res.end(JSON.stringify({ id: 'modr-1', model: body.model, results: [{ flagged: false }] }));
      } else if (url.endsWith('/ocr')) {
        res.end(
          JSON.stringify({
            pages: [{ index: 0, markdown: 'hello' }],
            model: body.model,
            usage_info: { pages_processed: 2 },
          }),
        );
      } else if (url.endsWith('/audio/translations')) {
        res.end(JSON.stringify({ text: 'good morning', duration: 12, language: 'english' }));
      } else {
        res.statusCode = 404;
        res.end('{}');
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as { port: number }).port;

  app = await createTestApp();
  ds = app.get(DataSource);
  await connection('svc-mistral', 'mistral');

  await api()
    .post('/api/v1/routing/test-agent/custom-providers')
    .set('X-API-Key', TEST_API_KEY)
    .send({
      name: 'svclocal',
      base_url: `http://127.0.0.1:${port}/v1`,
      apiKey: 'mock-key',
      auth_header: 'X-Custom-Key',
      models: [
        {
          model_name: 'mock-text',
          input_price_per_million_tokens: 2,
          output_price_per_million_tokens: 4,
        },
      ],
    })
    .expect(201);
  app.get(RoutingCacheService).invalidateAgent(TEST_AGENT_ID);

  originalFetch = global.fetch;
  global.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const parsed = new URL(url);
    if (parsed.hostname !== 'api.mistral.ai') return originalFetch(input, init);
    const raw = typeof init?.body === 'string' ? init.body : '';
    const body = JSON.parse(raw || '{}') as Record<string, unknown>;
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string>, body, raw });
    if (parsed.pathname === '/v1/fim/completions') {
      return json({
        id: 'fim-1',
        object: 'chat.completion',
        model: body.model,
        choices: [
          { index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'a + b' } },
        ],
        usage: { prompt_tokens: 13, completion_tokens: 4, total_tokens: 17 },
      });
    }
    if (parsed.pathname === '/v1/moderations') {
      return json({
        id: 'mod-1',
        model: body.model,
        usage: { prompt_tokens: 8, total_tokens: 8 },
        results: [{ categories: { hate: false, violence: true }, category_scores: {} }],
      });
    }
    if (parsed.pathname === '/v1/ocr') {
      return json({
        pages: [{ index: 0, markdown: 'text' }],
        model: body.model,
        usage_info: { pages_processed: 3 },
      });
    }
    return json({ error: { message: 'not found' } }, 404);
  }) as typeof fetch;
}, 60000);

afterAll(async () => {
  if (originalFetch) global.fetch = originalFetch;
  await app?.close();
  server?.close();
});

beforeEach(async () => {
  calls.length = 0;
  completionsStatus = 200;
  await settle();
  await ds.query(`DELETE FROM agent_messages WHERE tenant_id = $1`, [TEST_TENANT_ID]);
  await ds.query(`DELETE FROM requests WHERE tenant_id = $1`, [TEST_TENANT_ID]);
});

describe('POST /v1/completions', () => {
  it('forwards to a custom provider with its key header and records tokens and cost', async () => {
    const res = await post('/v1/completions', {
      model: 'svclocal/mock-text',
      prompt: 'The capital of France is',
      max_tokens: 4,
    }).expect(200);

    expect(res.body.choices[0].text).toBe(' Paris');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('custom/v1/completions');
    expect(calls[0].headers['x-custom-key']).toBe('mock-key');
    expect(calls[0].headers.authorization).toBeUndefined();
    expect(calls[0].body).toMatchObject({ model: 'mock-text', prompt: 'The capital of France is' });
    expect(res.headers['x-thinker-provider']).toMatch(/^custom:/);

    const { req, attempts } = await recorded('completions');
    expect(req.status).toBe('success');
    expect(attempts).toHaveLength(1);
    expect(attempts[0].service_type).toBe('completions');
    expect(attempts[0].input_tokens).toBe(5);
    expect(attempts[0].output_tokens).toBe(1);
    expect(Number(attempts[0].cost_usd)).toBeCloseTo((5 * 2 + 1 * 4) / 1e6, 10);
  });

  it('relays a stream and reads its usage', async () => {
    const res = await post('/v1/completions', {
      model: 'svclocal/mock-text',
      prompt: 'x',
      stream: true,
    }).expect(200);

    expect(res.headers['content-type']).toContain('text/event-stream');
    expect(res.text).toContain('"text":"Par"');
    expect(res.text.trim().endsWith('data: [DONE]')).toBe(true);
    expect(calls[0].body.stream_options).toEqual({ include_usage: true });

    const { attempts } = await recorded('completions');
    expect(attempts[0].status).toBe('success');
    expect(attempts[0].input_tokens).toBe(5);
    expect(attempts[0].output_tokens).toBe(2);
  });

  it('speaks Mistral FIM and answers as a text completion', async () => {
    const res = await post('/v1/completions', {
      model: 'mistral/codestral-latest',
      prompt: 'def add(a, b):\n    return ',
      suffix: '\n',
      seed: 3,
      logprobs: 1,
    }).expect(200);

    expect(calls[0].url).toBe('https://api.mistral.ai/v1/fim/completions');
    expect(calls[0].body).toEqual({
      model: 'codestral-latest',
      prompt: 'def add(a, b):\n    return ',
      suffix: '\n',
      random_seed: 3,
    });
    expect(res.body.object).toBe('text_completion');
    expect(res.body.choices).toEqual([{ index: 0, finish_reason: 'stop', text: 'a + b' }]);
    const { attempts } = await recorded('completions');
    expect(attempts[0].provider).toBe('mistral');
    expect(attempts[0].input_tokens).toBe(13);
  });

  it('falls back along a virtual model and records both attempts', async () => {
    completionsStatus = 503;
    const custom = await ds.query(
      `SELECT provider FROM tenant_providers WHERE tenant_id = $1 AND provider LIKE 'custom:%'`,
      [TEST_TENANT_ID],
    );
    await ds.query(
      `INSERT INTO virtual_models
         (id, tenant_id, agent_id, name, sort_order, enabled, override_route, fallback_routes,
          continue_on_default, response_mode, output_modality)
       VALUES ('svc-vm', $1, $2, 'fim', 1, true, $3::jsonb, $4::jsonb, false, 'buffered', 'text')`,
      [
        TEST_TENANT_ID,
        TEST_AGENT_ID,
        JSON.stringify({ provider: custom[0].provider, authType: 'api_key', model: 'mock-text' }),
        JSON.stringify([{ provider: 'mistral', authType: 'api_key', model: 'codestral-latest' }]),
      ],
    );
    app.get(RoutingCacheService).invalidateAgent(TEST_AGENT_ID);

    const res = await post('/v1/completions', { model: 'fim', prompt: 'x' }).expect(200);
    expect(res.headers['x-thinker-provider']).toBe('mistral');
    expect(calls.map((c) => c.url)).toEqual([
      'custom/v1/completions',
      'https://api.mistral.ai/v1/fim/completions',
    ]);
    const { req, attempts } = await recorded('completions');
    expect(req.status).toBe('success');
    expect(attempts.map((a: { status: string }) => a.status)).toEqual(['failed', 'success']);

    await ds.query(`DELETE FROM virtual_models WHERE agent_id = $1`, [TEST_AGENT_ID]);
    app.get(RoutingCacheService).invalidateAgent(TEST_AGENT_ID);
  });

  it('rejects a bad body and an unknown model', async () => {
    await post('/v1/completions', { model: 'svclocal/mock-text' }).expect(400);
    const res = await post('/v1/completions', { model: 'nope/none', prompt: 'x' }).expect(404);
    expect(res.body.error.message).toContain('M302');
    expect(calls).toHaveLength(0);
  });
});

describe('POST /v1/moderations', () => {
  it('adds `flagged` to a Mistral answer', async () => {
    const res = await post('/v1/moderations', {
      model: 'mistral/mistral-moderation-latest',
      input: ['hello'],
    }).expect(200);
    expect(calls[0].url).toBe('https://api.mistral.ai/v1/moderations');
    expect(res.body.results[0].flagged).toBe(true);
    const { attempts } = await recorded('moderations');
    expect(attempts[0].service_type).toBe('moderations');
    expect(attempts[0].input_tokens).toBe(8);
  });

  it('needs a connection for the default model', async () => {
    const res = await post('/v1/moderations', { input: 'hello' }).expect(404);
    expect(res.body.error.message).toContain('omni-moderation-latest');
  });
});

describe('POST /v1/ocr', () => {
  const document = { type: 'document_url', document_url: 'https://example.test/a.pdf' };

  it('bills Mistral per processed page', async () => {
    const res = await post('/v1/ocr', { model: 'mistral/mistral-ocr-latest', document }).expect(
      200,
    );
    expect(calls[0].url).toBe('https://api.mistral.ai/v1/ocr');
    expect(calls[0].body).toEqual({ model: 'mistral-ocr-latest', document });
    expect(res.body.pages).toHaveLength(1);
    const { attempts } = await recorded('ocr');
    expect(attempts[0].description).toBe('3 page(s)');
    expect(Number(attempts[0].cost_usd)).toBeGreaterThan(0);
    expect(Number(res.headers['x-thinker-cost-usd'])).toBeCloseTo(Number(attempts[0].cost_usd));
  });

  it('reaches a custom provider and rejects a body without a document', async () => {
    await post('/v1/ocr', { model: 'svclocal/mock-text', document }).expect(200);
    expect(calls[0].url).toBe('custom/v1/ocr');
    await post('/v1/ocr', { model: 'svclocal/mock-text' }).expect(400);
  });
});

describe('POST /v1/audio/translations', () => {
  it('uploads the file and answers `{ text }`', async () => {
    const res = await api()
      .post('/v1/audio/translations')
      .set(auth)
      .field('model', 'svclocal/mock-text')
      .attach('file', Buffer.from('RIFFfake'), { filename: 'a.wav', contentType: 'audio/wav' })
      .expect(200);

    expect(res.body).toEqual({ text: 'good morning' });
    expect(calls[0].url).toBe('custom/v1/audio/translations');
    expect(calls[0].raw).toContain('name="model"');
    expect(calls[0].raw).toContain('mock-text');
    expect(calls[0].raw).toContain('verbose_json');
    expect(calls[0].raw).toContain('RIFFfake');
    const { attempts } = await recorded('audio_translations');
    expect(attempts[0].description).toBe('12 s of audio');
  });
});

describe('Codex gateway endpoints', () => {
  it('answers the native catalog when client_version is sent', async () => {
    const res = await api().get('/v1/models?client_version=0.177.4').set(auth).expect(200);
    expect(res.body.object).toBeUndefined();
    const slugs = res.body.models.map((m: { slug: string }) => m.slug);
    expect(slugs[0]).toBe('auto');
    expect(slugs).toContain('svclocal/mock-text');
    for (const model of res.body.models) {
      expect(model).toMatchObject({
        shell_type: 'shell_command',
        visibility: 'list',
        supported_in_api: true,
        experimental_supported_tools: [],
        truncation_policy: { mode: 'tokens', limit: 10000 },
      });
      expect(typeof model.display_name).toBe('string');
      expect(typeof model.priority).toBe('number');
      expect(typeof model.support_verbosity).toBe('boolean');
      expect(Array.isArray(model.supported_reasoning_levels)).toBe(true);
      expect(model.base_instructions.length).toBeGreaterThan(1000);
    }
    const plain = await api().get('/v1/models').set(auth).expect(200);
    expect(plain.body.object).toBe('list');
  });

  it('reports the month spend in the usage_url shape', async () => {
    const res = await api().get('/v1/usage/me').set(auth).expect(200);
    expect(res.body.reached).toBe(false);
    expect(res.body.usage_periods).toHaveLength(1);
    const period = res.body.usage_periods[0];
    expect(period.period).toBe('month');
    expect(period.period_end).toBeGreaterThan(period.period_start);
    expect(period.current_usage_amount.amount).toMatch(/^\d+\.\d{2,9}$/);
    expect(period.current_usage_amount.unit).toBe('usd');
    expect(period).toHaveProperty('effective_usage_limit', null);
  });
});
