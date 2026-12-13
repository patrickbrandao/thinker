/** `/passthrough/{provider}/...` through the real guard, credentials and database. */
import { INestApplication } from '@nestjs/common';
import * as http from 'http';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestApp, TEST_API_KEY } from './helpers';

let upstream: http.Server;
let app: INestApplication;
let agentKey: string;
const calls: Array<{ method?: string; url?: string; auth?: string; body: string }> = [];

const api = () => request(app.getHttpServer());
const dashboard = (r: request.Test) => r.set('x-api-key', TEST_API_KEY);
const harness = (r: request.Test) => r.set('Authorization', `Bearer ${agentKey}`);

beforeAll(async () => {
  upstream = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk: Buffer) => (body += chunk.toString()));
    req.on('end', () => {
      calls.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
      res.setHeader('content-type', 'application/json');
      res.end(
        JSON.stringify({
          model: 'mock-model',
          usage: { prompt_tokens: 1_000_000, completion_tokens: 0 },
        }),
      );
    });
  });
  await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const { port } = upstream.address() as { port: number };
  app = await createTestApp();

  const created = await dashboard(api().post('/api/v1/agents')).send({ name: 'raw' }).expect(201);
  agentKey = created.body.apiKey;
  await dashboard(api().post(`/api/v1/routing/${created.body.agent.name}/custom-providers`))
    .send({
      name: 'mockprov',
      base_url: `http://127.0.0.1:${port}/v1`,
      apiKey: 'mock-key',
      models: [
        {
          model_name: 'mock-model',
          input_price_per_million_tokens: 2,
          output_price_per_million_tokens: 4,
        },
      ],
    })
    .expect(201);
}, 60_000);

afterAll(async () => {
  await app?.close();
  upstream?.close();
});

it('needs a harness key', async () => {
  await api().get('/passthrough/mockprov/v1/models').expect(401);
  expect(calls).toHaveLength(0);
});

it('forwards with the connection key and records the request and its cost', async () => {
  // Nest's own parsers run in tests and take JSON bodies; main.ts skips them here.
  const res = await harness(api().post('/passthrough/mockprov/v1/anything?x=1'))
    .set('Content-Type', 'text/plain')
    .send('raw body')
    .expect(200);
  expect(res.body.model).toBe('mock-model');
  expect(calls).toEqual([
    { method: 'POST', url: '/v1/anything?x=1', auth: 'Bearer mock-key', body: 'raw body' },
  ]);

  // The row is closed right after the answer ends.
  const read = () =>
    app.get(DataSource).query(
      `SELECT r.api_mode, r.status, r.request_params, m.service_type, m.model, m.input_tokens, m.cost_usd
       FROM requests r JOIN agent_messages m ON m.request_id = r.id WHERE r.id = $1`,
      [res.headers['x-thinker-request-id']],
    );
  let [row] = await read();
  for (let i = 0; i < 50 && row.status === 'pending'; i++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    [row] = await read();
  }
  expect(row).toMatchObject({
    api_mode: 'passthrough',
    status: 'success',
    request_params: { method: 'POST', path: '/v1/anything' },
    service_type: 'passthrough',
    model: 'mock-model',
    input_tokens: 1_000_000,
  });
  expect(Number(row.cost_usd)).toBe(2);
});

it('refuses administration paths, traversal and providers without a key', async () => {
  calls.length = 0;
  await harness(api().get('/passthrough/mockprov/v1/organization/users')).expect(403);
  await harness(api().get('/passthrough/mockprov/v1/%252e%252e/secret')).expect(400);
  await harness(api().get('/passthrough/openai/v1/models')).expect(401);
  expect(calls).toHaveLength(0);
});
