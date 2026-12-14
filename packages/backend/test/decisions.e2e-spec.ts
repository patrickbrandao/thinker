import { INestApplication } from '@nestjs/common';
import type { IncomingMessage, Server, ServerResponse } from 'http';
import * as zlib from 'node:zlib';
import { DataSource } from 'typeorm';
import request from 'supertest';
import {
  createTestApp,
  TEST_OTLP_KEY,
  TEST_API_KEY,
  TEST_AGENT_ID,
  TEST_TENANT_ID,
} from './helpers';
import { closeServer, redirectFetchToLoopback, serveOnLoopback } from './loopback';
import { createSystemOneBodyMiddleware } from '../src/common/middleware/systemone-body.middleware';

let app: INestApplication;
let ds: DataSource;
let upstream: Server;
let restoreFetch: () => void;

interface MockCall {
  path: string;
  headers: IncomingMessage['headers'];
  body: Record<string, unknown> | null;
}

let mockCalls: MockCall[] = [];
let mockMode: 'ok' | 'overload_529' | 'low_confidence' | 'fail_then_succeed' = 'ok';

async function readJson(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
}

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  extraHeaders: Record<string, string> = {},
): void {
  res.writeHead(status, { 'Content-Type': 'application/json', ...extraHeaders });
  res.end(JSON.stringify(body));
}

async function handleMockUpstream(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readJson(req);
  mockCalls.push({ path: req.url ?? '', headers: req.headers, body });

  if (req.url === '/v1/models') {
    return sendJson(res, 200, {
      models: [{ name: 'jev-latest', description: 'Latest Jev', release_date: '2026-10-14' }],
    });
  }

  if (req.url === '/v1/systemone') {
    if (mockMode === 'overload_529') {
      return sendJson(
        res,
        529,
        { detail: 'Service overloaded' },
        { 'retry-after-ms': '1200', 'x-typesafe-request-id': 'up-529' },
      );
    }
    if (mockMode === 'fail_then_succeed' && mockCalls.length === 1) {
      return sendJson(res, 502, { detail: 'Transient gateway error' });
    }
    if (mockMode === 'low_confidence') {
      return sendJson(
        res,
        200,
        {
          model: 'jev-1.14.0',
          answers: {
            tone: {
              type: 'choice',
              choice: 'calm',
              confidence: 0.2,
              probabilities: { calm: 0.6, angry: 0.4 },
            },
          },
          usage: { input_tokens: 120, output_tokens: 20 },
        },
        { 'x-typesafe-request-id': 'up-low-conf' },
      );
    }
    const questions = (body?.questions ?? {}) as Record<string, { type?: string }>;
    const answers: Record<string, unknown> = {};
    for (const [qId, q] of Object.entries(questions)) {
      if (q.type === 'noul') {
        answers[qId] = { type: 'noul', noul: 0.94 };
      } else if (q.type === 'choice') {
        answers[qId] = {
          type: 'choice',
          choice: 'calm',
          confidence: 0.8,
          probabilities: { calm: 0.9, angry: 0.1 },
        };
      } else if (q.type === 'box') {
        answers[qId] = {
          type: 'box',
          box: { top: 0.1, bottom: 0.9, left: 0.2, right: 0.8 },
          confidence: 0.91,
        };
      }
    }
    return sendJson(
      res,
      200,
      {
        model: 'jev-1.14.0',
        answers,
        usage: { input_tokens: 120, output_tokens: 20 },
      },
      { 'x-typesafe-request-id': 'up-ok-1' },
    );
  }

  if (req.url === '/v1/decisions') {
    const questions = (body?.questions ?? []) as Array<{ type?: string; name?: string }>;
    const answers = questions.map((q) => {
      if (q.type === 'choice') {
        return {
          type: 'choice',
          ...(q.name ? { name: q.name } : {}),
          choice: 'angry',
          confidence: 0.9,
          probabilities: [
            { value: 'calm', probability: 0.05 },
            { value: 'angry', probability: 0.95 },
          ],
        };
      }
      return {
        type: 'predicate',
        ...(q.name ? { name: q.name } : {}),
        probability: 0.92,
      };
    });
    return sendJson(
      res,
      200,
      {
        model: 'gpt-6-luna',
        answers,
        usage: {
          input_tokens: 100,
          input_tokens_details: { cached_tokens: 0, cache_write_tokens: 0 },
          output_tokens: 0,
          output_tokens_details: { reasoning_tokens: 0 },
          total_tokens: 100,
        },
      },
      { 'x-request-id': 'oa-dec-1' },
    );
  }

  return sendJson(res, 404, { detail: 'not found' });
}

beforeAll(async () => {
  upstream = await serveOnLoopback((req, res) => void handleMockUpstream(req, res));
  const restoreTypeSafe = redirectFetchToLoopback('https://api.typesafe.ai', upstream);
  const restoreOpenAi = redirectFetchToLoopback('https://api.openai.com', upstream);
  restoreFetch = () => {
    restoreOpenAi();
    restoreTypeSafe();
  };

  app = await createTestApp({
    configureApp: (instance) => {
      const mw = createSystemOneBodyMiddleware();
      instance.use('/v1/systemone', mw);
      instance.use('/typesafe/v1/systemone', mw);
    },
  });

  ds = app.get(DataSource);

  // Connect typesafe and openai API-key providers for TEST_AGENT
  await request(app.getHttpServer())
    .post('/api/v1/routing/test-agent/providers')
    .set('X-API-Key', TEST_API_KEY)
    .send({ provider: 'typesafe', apiKey: 'ts_test_key_1234567890', authType: 'api_key' })
    .expect(201);

  await request(app.getHttpServer())
    .post('/api/v1/routing/test-agent/providers')
    .set('X-API-Key', TEST_API_KEY)
    .send({ provider: 'openai', apiKey: 'sk-test-openai-key-1234567890123456789012345678901234567890', authType: 'api_key' })
    .expect(201);
});

afterAll(async () => {
  restoreFetch();
  await closeServer(upstream);
  await app.close();
});

beforeEach(async () => {
  mockCalls = [];
  mockMode = 'ok';
  await ds.query('DELETE FROM agent_messages');
  await ds.query('DELETE FROM requests');
});

describe('Decisions E2E (System One, OpenAI Decisions, Vercel Evaluate)', () => {
  it('handles POST /v1/systemone, persists 10-decimal cost_usd and served_model, and emits x-typesafe-request-id', async () => {
    const res = await request(app.getHttpServer())
      .post('/v1/systemone')
      .set('Authorization', `Bearer ${TEST_OTLP_KEY}`)
      .send({
        model: 'jev-latest',
        state: 'I was charged twice for my subscription.',
        questions: { billing: { type: 'noul', instructions: 'Is this about billing?' } },
      })
      .expect(200);

    expect(res.headers['x-typesafe-request-id']).toBeTruthy();
    expect(res.body.model).toBe('jev-1.14.0');
    expect(res.body.answers.billing).toEqual({ type: 'noul', noul: 0.94 });
    expect(res.body.answers.billing).not.toHaveProperty('confidence');
    expect(res.body.usage).toEqual({ input_tokens: 120, output_tokens: 20 });

    const reqRows = await ds.query('SELECT * FROM requests WHERE tenant_id = $1', [TEST_TENANT_ID]);
    expect(reqRows).toHaveLength(1);
    expect(reqRows[0].status).toBe('success');
    expect(reqRows[0].api_mode).toBe('systemone');

    const msgRows = await ds.query('SELECT * FROM agent_messages WHERE request_id = $1', [reqRows[0].id]);
    expect(msgRows).toHaveLength(1);
    expect(msgRows[0].status).toBe('success');
    expect(msgRows[0].served_model).toBe('jev-1.14.0');
    // 120 * 4.2e-8 = 0.00000504 (preserved with numeric(16, 10) precision!)
    expect(Number(msgRows[0].cost_usd)).toBeCloseTo(0.00000504, 10);
  });

  it('supports gzip and zstd compression on POST /v1/systemone and rejects unsupported encoding with 415', async () => {
    const addr = app.getHttpServer().address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    const body = Buffer.from(
      JSON.stringify({
        model: 'jev-latest',
        state: 'x'.repeat(2048),
        questions: { billing: { type: 'noul', instructions: 'Is billing?' } },
      }),
    );

    const gz = zlib.gzipSync(body);
    const gzRes = await fetch(`${baseUrl}/v1/systemone`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${TEST_OTLP_KEY}`,
        'Content-Type': 'application/json',
        'Content-Encoding': 'gzip',
      },
      body: new Uint8Array(gz),
    });
    expect(gzRes.status).toBe(200);
    const gzJson = (await gzRes.json()) as { model: string };
    expect(gzJson.model).toBe('jev-1.14.0');

    const zstdCompressSync = (zlib as unknown as { zstdCompressSync?: (b: Buffer) => Buffer }).zstdCompressSync;
    if (typeof zstdCompressSync === 'function') {
      const zst = zstdCompressSync(body);
      const zstRes = await fetch(`${baseUrl}/typesafe/v1/systemone`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${TEST_OTLP_KEY}`,
          'Content-Type': 'application/json',
          'Content-Encoding': 'zstd',
        },
        body: new Uint8Array(zst),
      });
      expect(zstRes.status).toBe(200);
      const zstJson = (await zstRes.json()) as { model: string };
      expect(zstJson.model).toBe('jev-1.14.0');
    }

    const badEnc = await fetch(`${baseUrl}/v1/systemone`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${TEST_OTLP_KEY}`,
        'Content-Type': 'application/json',
        'Content-Encoding': 'br',
      },
      body: new Uint8Array(body),
    });
    expect(badEnc.status).toBe(415);
    expect(badEnc.headers.get('x-typesafe-request-id')).toBeTruthy();
    const badJson = (await badEnc.json()) as { detail?: unknown };
    expect(badJson).toHaveProperty('detail');
  });

  it('supports multipart/form-data with PNG image + box question', async () => {
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
    const boundary = 'thinkerE2eBoundary';
    const reqJson = JSON.stringify({
      model: 'jev-1.14.0',
      state: { photo: 'img-ref-1' },
      assets: { 'img-ref-1': { type: 'image', part: 'kitchen-photo' } },
      questions: { mug: { type: 'box', instructions: 'Find the mug' } },
    });
    const multipart = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="request"\r\nContent-Type: application/json\r\n\r\n${reqJson}` +
          `\r\n--${boundary}\r\nContent-Disposition: form-data; name="kitchen-photo"\r\nContent-Type: image/png\r\n\r\n`,
      ),
      pngBytes,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);

    const res = await request(app.getHttpServer())
      .post('/v1/systemone')
      .set('Authorization', `Bearer ${TEST_OTLP_KEY}`)
      .set('TypeSafe-Danger-Zone-Images', 'true')
      .set('Content-Type', `multipart/form-data; boundary=${boundary}`)
      .send(multipart)
      .expect(200);

    expect(res.body.answers.mug.type).toBe('box');
    expect(res.body.answers.mug.box.left).toBe(0.2);
  });

  it('multiplexes GET /v1/models for TypeSafe SDK and serves GET /typesafe/v1/models', async () => {
    const tsModels = await request(app.getHttpServer())
      .get('/typesafe/v1/models')
      .set('Authorization', `Bearer ${TEST_OTLP_KEY}`)
      .expect(200);
    expect(Array.isArray(tsModels.body.models)).toBe(true);
    expect(tsModels.headers['x-typesafe-request-id']).toBeTruthy();

    const muxModels = await request(app.getHttpServer())
      .get('/v1/models')
      .set('Authorization', `Bearer ${TEST_OTLP_KEY}`)
      .set('X-TypeSafe-SDK', 'typesafe-sdk/0.7.0')
      .expect(200);
    expect(Array.isArray(muxModels.body.models)).toBe(true);
    expect(muxModels.body).not.toHaveProperty('object');
  });

  it('returns 422 with Pydantic loc on schema errors and 529 with retry-after-ms on overload', async () => {
    const err422 = await request(app.getHttpServer())
      .post('/v1/systemone')
      .set('Authorization', `Bearer ${TEST_OTLP_KEY}`)
      .send({ model: 'jev-latest', state: null, questions: { q: { type: 'noul', instructions: 'x' } } })
      .expect(422);
    expect(Array.isArray(err422.body.detail)).toBe(true);
    expect(err422.body.detail[0].loc).toEqual(['body', 'state']);
    expect(err422.headers['x-typesafe-request-id']).toBeTruthy();

    mockMode = 'overload_529';
    const err529 = await request(app.getHttpServer())
      .post('/v1/systemone')
      .set('Authorization', `Bearer ${TEST_OTLP_KEY}`)
      .send({ model: 'jev-latest', state: 'hi', questions: { q: { type: 'noul', instructions: 'x' } } })
      .expect(529);
    expect(err529.body).toHaveProperty('detail');
    expect(err529.headers['retry-after-ms']).toBe('1200');
    expect(err529.headers['retry-after']).toBe('2');
  });

  it('cross-translates POST /v1/decisions and executes stage-2 uncertainty escalation (2 billed success attempts)', async () => {
    const oaRes = await request(app.getHttpServer())
      .post('/v1/decisions')
      .set('Authorization', `Bearer ${TEST_OTLP_KEY}`)
      .send({
        model: 'gpt-6-luna',
        input: 'I am angry',
        questions: [
          {
            type: 'choice',
            name: 'tone',
            instructions: 'Tone?',
            choices: [{ value: 'calm' }, { value: 'angry' }],
          },
        ],
      })
      .expect(200);
    expect(oaRes.body.model).toBe('gpt-6-luna');
    expect(oaRes.body.answers[0].choice).toBe('angry');

    // Now test Vercel /v1/evaluate with stage-2 uncertainty escalation (jev -> gpt-6-luna)
    mockMode = 'low_confidence';
    const evRes = await request(app.getHttpServer())
      .post('/v1/evaluate')
      .set('Authorization', `Bearer ${TEST_OTLP_KEY}`)
      .send({
        model: 'jev-latest',
        state: 'ambiguous message',
        questions: {
          tone: { type: 'choice', instructions: 'Tone?', criteria: { calm: 'calm', angry: 'angry' } },
        },
        providerOptions: {
          gateway: {
            models: [
              { model: 'gpt-6-luna', when: { question: 'tone', confidenceBelow: 0.5 } },
            ],
          },
        },
      })
      .expect(200);

    expect(evRes.headers['x-thinker-decision-fallback-triggered']).toBe('true');
    expect(evRes.headers['x-thinker-decision-fallback-primary-model']).toBe('jev-1.14.0');
    expect(evRes.headers['x-thinker-decision-fallback-final-model']).toBe('gpt-6-luna');
    expect(evRes.body.model).toBe('gpt-6-luna');

    const reqRows = await ds.query(
      "SELECT * FROM requests WHERE api_mode = 'evaluate' AND tenant_id = $1",
      [TEST_TENANT_ID],
    );
    expect(reqRows).toHaveLength(1);
    expect(reqRows[0].status).toBe('success');

    const msgRows = await ds.query(
      'SELECT * FROM agent_messages WHERE request_id = $1 ORDER BY attempt_number ASC',
      [reqRows[0].id],
    );
    expect(msgRows).toHaveLength(2);
    expect(msgRows[0].status).toBe('success');
    expect(msgRows[1].status).toBe('success');
    expect(msgRows[1].decision_metadata.escalationStage).toBe(2);
    expect(Number(msgRows[0].cost_usd)).toBeGreaterThan(0);
    expect(Number(msgRows[1].cost_usd)).toBeGreaterThan(0);
  });

  it('lists and calls the decision model of a registered local server with its key', async () => {
    const calls: { path: string; auth?: string; model?: unknown }[] = [];
    const lmStudio = await serveOnLoopback(async (req, res) => {
      const body = await readJson(req);
      const path = (req.url ?? '').split('?')[0]!;
      calls.push({ path, auth: req.headers.authorization, model: body?.model });
      if (path === '/api/v1/models') {
        return sendJson(res, 200, {
          models: [
            { type: 'decision', key: 'cloudflare/clef', loaded_instances: [] },
            { type: 'llm', key: 'gemma', loaded_instances: [] },
          ],
        });
      }
      if (path !== '/v1/systemone') return sendJson(res, 404, { error: 'not found' });
      return sendJson(res, 200, {
        model: 'cloudflare/clef',
        answers: { billing: { type: 'noul', noul: 0.7 } },
        usage: { input_tokens: 10, output_tokens: 0 },
      });
    });
    try {
      const local_config = {
        scheme: 'http',
        host: '127.0.0.1',
        port: (lmStudio.address() as { port: number }).port,
        path_prefix: '',
      };
      const dashboard = (path: string) =>
        request(app.getHttpServer())
          .post(`/api/v1/routing/test-agent${path}`)
          .set('X-API-Key', TEST_API_KEY);
      const probe = await dashboard('/custom-providers/probe').send({
        local_type: 'lmstudio',
        local_config,
        apiKey: 'lm-secret',
      });
      const saved = await dashboard('/custom-providers')
        .send({
          name: 'lm-box',
          alias: 'lmbox',
          local_type: 'lmstudio',
          local_config,
          apiKey: 'lm-secret',
          models: probe.body.models.map(
            ({ loaded: _loaded, ...model }: Record<string, unknown>) => model,
          ),
        })
        .expect(201);

      const harness = (r: request.Test) => r.set('Authorization', `Bearer ${TEST_OTLP_KEY}`);
      const listed = await harness(request(app.getHttpServer()).get('/typesafe/v1/models'));
      const names = listed.body.models.map((m: { name: string }) => m.name);
      const internalId = `custom:${saved.body.id}/cloudflare/clef`;
      expect(names).toContain(internalId);
      expect(names).not.toContain(`custom:${saved.body.id}/gemma`);

      const all = await harness(request(app.getHttpServer()).get('/v1/models'));
      expect(all.body.data.map((m: { id: string }) => m.id)).toContain('lmbox/cloudflare/clef');
      // Claude Code picks chat models from this shape.
      const anthropic = await harness(request(app.getHttpServer()).get('/v1/models')).set(
        'anthropic-version',
        '2023-06-01',
      );
      const anthropicIds = anthropic.body.data.map((m: { id: string }) => m.id);
      expect(anthropicIds).toContain('lmbox/gemma');
      expect(anthropicIds).not.toContain('lmbox/cloudflare/clef');

      const ask = (model: string) =>
        harness(request(app.getHttpServer()).post('/v1/systemone')).send({
          model,
          state: 'I was charged twice.',
          questions: { billing: { type: 'noul', instructions: 'Is this about billing?' } },
        });
      for (const model of [internalId, 'lmbox/cloudflare/clef']) {
        const res = await ask(model).expect(200);
        expect(res.body.answers.billing).toEqual({ type: 'noul', noul: 0.7 });
        expect(calls.at(-1)).toEqual({
          path: '/v1/systemone',
          auth: 'Bearer lm-secret',
          model: 'cloudflare/clef',
        });
      }

      // A chat model of the same server is not asked natively.
      const before = calls.length;
      await ask('lmbox/gemma').expect(400);
      expect(calls).toHaveLength(before);
    } finally {
      await closeServer(lmStudio);
    }
  });
});
