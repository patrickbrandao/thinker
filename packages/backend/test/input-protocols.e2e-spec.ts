/**
 * The input protocols (`routing/protocols/`) through the whole proxy stack,
 * mounted as in main.ts, against a custom provider on a loopback server:
 * foreign URL and credential in, the same pipeline, foreign answer out. The
 * translations themselves are covered by `protocols.spec.ts`.
 */
import { INestApplication } from '@nestjs/common';
import * as express from 'express';
import * as http from 'http';
import type { AddressInfo } from 'net';
import { DataSource } from 'typeorm';
import request from 'supertest';
import {
  bodyParserErrorHandler,
  createProxyBodyBudgetMiddleware,
  createProxyPreAuthMiddleware,
  skipRefusedProxyBodies,
} from '../src/common/middleware/body-parser-limits';
import { AgentKeyAuthGuard } from '../src/otlp/guards/agent-key-auth.guard';
import {
  createProtocolRequestMiddleware,
  createProtocolRouteMiddleware,
} from '../src/routing/protocols/protocol-middleware';
import { RoutingCacheService } from '../src/routing/routing-core/routing-cache.service';
import {
  createTestApp,
  TEST_AGENT_ID,
  TEST_API_KEY,
  TEST_OTLP_KEY,
  TEST_TENANT_ID,
} from './helpers';

let app: INestApplication;
let ds: DataSource;
let server: http.Server;
const calls: { url: string; body: Record<string, unknown>; raw: string }[] = [];

const MODEL = 'protolocal/mock-chat';
const bearer = { Authorization: `Bearer ${TEST_OTLP_KEY}` };
const api = () => request(app.getHttpServer());
const binary = (res: http.IncomingMessage, done: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(chunk));
  res.on('end', () => done(null, Buffer.concat(chunks)));
};

async function recorded() {
  const deadline = Date.now() + 10_000;
  for (;;) {
    const rows = await ds.query(`SELECT * FROM requests WHERE tenant_id = $1`, [TEST_TENANT_ID]);
    if (rows.length > 0 && rows.every((r: { status: string }) => r.status !== 'pending')) {
      return rows as Record<string, unknown>[];
    }
    if (Date.now() > deadline) throw new Error('the request was never recorded');
    await new Promise((r) => setTimeout(r, 50));
  }
}

const USAGE = { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 };

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const url = req.url ?? '';
      const raw = Buffer.concat(chunks).toString('latin1');
      res.setHeader('content-type', 'application/json');
      if (url.endsWith('/models')) {
        res.end(JSON.stringify({ object: 'list', data: [{ id: 'mock-chat', object: 'model' }] }));
        return;
      }
      let body: Record<string, unknown> = {};
      try {
        body = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        // multipart upload
      }
      calls.push({ url, body, raw });
      if (url.endsWith('/audio/transcriptions')) {
        res.end(JSON.stringify({ text: 'bom dia' }));
        return;
      }
      if (body.stream === true) {
        res.setHeader('content-type', 'text/event-stream');
        const chunk = (delta: unknown, finish: string | null = null, extra = {}) =>
          `data: ${JSON.stringify({
            id: 'c1',
            object: 'chat.completion.chunk',
            model: body.model,
            choices: [{ index: 0, delta, finish_reason: finish }],
            ...extra,
          })}\n\n`;
        res.write(chunk({ role: 'assistant', content: 'po' }));
        res.write(chunk({ content: 'ng' }));
        res.end(`${chunk({}, 'stop', { usage: USAGE })}data: [DONE]\n\n`);
        return;
      }
      res.end(
        JSON.stringify({
          id: 'c1',
          object: 'chat.completion',
          model: body.model,
          choices: [
            { index: 0, message: { role: 'assistant', content: 'pong' }, finish_reason: 'stop' },
          ],
          usage: USAGE,
        }),
      );
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  app = await createTestApp({
    configureApp: (instance) => {
      const guard = instance.get(AgentKeyAuthGuard, { strict: false });
      instance.use(createProtocolRouteMiddleware());
      instance.use(
        '/v1',
        createProxyPreAuthMiddleware((req) => guard.authenticate(req)),
      );
      instance.use('/v1', createProxyBodyBudgetMiddleware());
      instance.use('/v1', skipRefusedProxyBodies(express.json()));
      instance.use(createProtocolRequestMiddleware());
      instance.use(bodyParserErrorHandler);
    },
  });
  ds = app.get(DataSource);
  await api()
    .post('/api/v1/routing/test-agent/custom-providers')
    .set('X-API-Key', TEST_API_KEY)
    .send({
      name: 'protolocal',
      base_url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
      apiKey: 'mock-key',
      models: [
        {
          model_name: 'mock-chat',
          input_price_per_million_tokens: 2,
          output_price_per_million_tokens: 4,
        },
      ],
    })
    .expect(201);
  app.get(RoutingCacheService).invalidateAgent(TEST_AGENT_ID);
}, 120_000);

afterAll(async () => {
  await app?.close();
  server?.close();
});

beforeEach(async () => {
  calls.length = 0;
  await ds.query(`DELETE FROM agent_messages WHERE tenant_id = $1`, [TEST_TENANT_ID]);
  await ds.query(`DELETE FROM requests WHERE tenant_id = $1`, [TEST_TENANT_ID]);
});

const contents = [{ role: 'user', parts: [{ text: 'ping' }] }];
const messages = [{ role: 'user', content: 'ping' }];

it('Gemini: serves ?key=, records tokens and cost, and stores the key nowhere', async () => {
  const res = await api()
    .post(`/v1beta/models/${MODEL}:generateContent?key=${TEST_OTLP_KEY}`)
    .send({ contents })
    .expect(200);
  expect(res.body.candidates[0]).toMatchObject({
    content: { parts: [{ text: 'pong' }], role: 'model' },
    finishReason: 'STOP',
  });
  expect(res.body.usageMetadata).toMatchObject({ promptTokenCount: 5, candidatesTokenCount: 2 });
  expect(calls[0]!.body).toMatchObject({ model: 'mock-chat', messages });

  const [row] = await recorded();
  expect(row).toMatchObject({ status: 'success', api_mode: 'chat_completions' });
  expect(JSON.stringify(row)).not.toContain(TEST_OTLP_KEY);
  const [attempt] = await ds.query(`SELECT * FROM agent_messages WHERE tenant_id = $1`, [
    TEST_TENANT_ID,
  ]);
  expect(Number(attempt.cost_usd)).toBeCloseTo((5 * 2 + 2 * 4) / 1e6, 10);
});

it('Gemini: streams to a client with the key header, which is stored redacted', async () => {
  const res = await api()
    .post(`/gemini/v1beta/models/${MODEL}:streamGenerateContent?alt=sse`)
    .set('x-goog-api-key', TEST_OTLP_KEY)
    .send({ contents })
    .expect(200);
  expect(res.headers['content-type']).toContain('text/event-stream');
  expect(res.text).toContain('"text":"po"');
  expect(res.text).toContain('"finishReason":"STOP"');
  const [row] = await recorded();
  expect(JSON.stringify(row)).not.toContain(TEST_OTLP_KEY);
  // A text column: the raw row holds the JSON itself.
  const headers = JSON.parse(String(row!.request_headers)) as Record<string, string>;
  expect(headers['x-goog-api-key']).toBe('[REDACTED]');
});

it('refuses a bad or missing key in the envelope of each protocol', async () => {
  const gemini = await api()
    .post(`/v1beta/models/${MODEL}:streamGenerateContent?alt=sse&key=thk_not-a-real-key-000`)
    .send({ contents })
    .expect(401);
  expect(gemini.body.error).toMatchObject({ code: 401, status: 'UNAUTHENTICATED' });
  const ollama = await api().get('/api/tags').expect(401);
  expect(typeof ollama.body.error).toBe('string');
  await api().post('/api/show').send({ model: MODEL }).expect(401);
  const bedrock = await api()
    .post(`/model/${encodeURIComponent(MODEL)}/converse`)
    .send({});
  expect(bedrock.status).toBe(401);
  expect(bedrock.headers['x-amzn-errortype']).toBe('AccessDeniedException');
  expect(calls).toHaveLength(0);
});

it('Ollama: streams NDJSON to curl, which sends JSON as a form', async () => {
  const res = await api()
    .post('/api/chat')
    .set(bearer)
    .set('Content-Type', 'application/x-www-form-urlencoded')
    .send(JSON.stringify({ model: MODEL, messages }))
    .expect(200);
  expect(res.headers['content-type']).toContain('application/x-ndjson');
  const lines = res.text
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  expect(lines.map((l) => l.message.content).join('')).toBe('pong');
  expect(lines.at(-1)).toMatchObject({ done: true, prompt_eval_count: 5, eval_count: 2 });
});

it('Ollama: lists and shows the models of the harness', async () => {
  const tags = await api().get('/api/tags').set(bearer).expect(200);
  expect(tags.body.models.map((m: { name: string }) => m.name)).toContain(MODEL);
  const shown = await api().post('/api/show').set(bearer).send({ model: MODEL }).expect(200);
  expect(shown.body.capabilities).toContain('completion');
  expect(shown.body.capabilities).not.toContain('vision');
  const missing = await api().post('/api/show').set(bearer).send({ model: 'nope' }).expect(404);
  expect(missing.body.error).toContain('nope');
});

it('LM Studio: answers harness keys only and shadows no dashboard route', async () => {
  const listed = await api().get('/api/v1/models').set(bearer).expect(200);
  expect(listed.body.models.map((m: { key: string }) => m.key)).toContain(MODEL);
  // Without a harness key the dashboard owns the path, where nothing is served.
  const anonymous = await api().get('/api/v1/models');
  expect(anonymous.status).toBeGreaterThanOrEqual(400);
  expect((await api().get('/api/v1/models').set('X-API-Key', TEST_API_KEY)).status).toBe(404);
  await api().get('/api/v1/agents').set('X-API-Key', TEST_API_KEY).expect(200);
});

it('Cohere, Bedrock and Vertex: one call each through the same pipeline', async () => {
  const cohere = await api().post('/v2/chat').set(bearer).send({ model: MODEL, messages });
  expect(cohere.body).toMatchObject({
    message: { content: [{ type: 'text', text: 'pong' }] },
    finish_reason: 'COMPLETE',
  });

  const id = encodeURIComponent(MODEL);
  const converse = await api()
    .post(`/model/${id}/converse-stream`)
    .set(bearer)
    .send({ messages: [{ role: 'user', content: [{ text: 'ping' }] }] })
    .buffer(true)
    .parse(binary as never)
    .expect(200);
  expect(converse.headers['content-type']).toContain('application/vnd.amazon.eventstream');
  expect((converse.body as Buffer).toString('latin1')).toContain('"stopReason":"end_turn"');

  const claude = { max_tokens: 10, messages };
  const invoke = await api().post(`/model/${id}/invoke`).set(bearer).send(claude).expect(200);
  expect(invoke.body).toMatchObject({ type: 'message', content: [{ type: 'text', text: 'pong' }] });

  const vertex = await api()
    .post(`/v1/projects/p/locations/l/publishers/anthropic/models/${id}:streamRawPredict`)
    .set(bearer)
    .send(claude)
    .expect(200);
  expect(vertex.text).toContain('event: message_stop');
  expect(calls).toHaveLength(4);
});

it('ElevenLabs: transcribes a multipart upload sent with xi-api-key', async () => {
  const res = await api()
    .post('/v1/speech-to-text')
    .set('xi-api-key', TEST_OTLP_KEY)
    .field('model_id', MODEL)
    .field('language_code', 'pt')
    .attach('file', Buffer.from('audio'), 'a.mp3')
    .expect(200);
  expect(res.body).toMatchObject({ text: 'bom dia', language_code: 'pt' });
  expect(calls[0]!.raw).toContain('mock-chat');
  expect(calls[0]!.raw).not.toContain('model_id');
});

it('answers malformed JSON and unknown models in the protocol envelope', async () => {
  const broken = await api()
    .post(`/v1beta/models/${MODEL}:generateContent`)
    .set(bearer)
    .set('Content-Type', 'application/json')
    .send('{"contents":')
    .expect(400);
  expect(broken.body.error.status).toBe('INVALID_ARGUMENT');
  const missing = await api()
    .post('/v1beta/models/protolocal/none:generateContent')
    .set(bearer)
    .send({ contents });
  expect(missing.status).toBe(404);
  expect(missing.body.error).toMatchObject({ code: 404, status: 'NOT_FOUND' });
});
