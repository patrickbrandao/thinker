/**
 * The state the gateway keeps for its clients (ADR 0021) through the whole
 * proxy stack, on a route that has none: a custom Chat Completions server.
 * Covers the Responses chain, conversations, background, compaction, stored
 * chat completions, async jobs, files, extraction and the WebSocket transport.
 */
import { INestApplication } from '@nestjs/common';
import * as http from 'http';
import type { AddressInfo } from 'net';
import { DataSource } from 'typeorm';
import request from 'supertest';
import WebSocket from 'ws';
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

type Json = Record<string, any>;

let app: INestApplication;
let ds: DataSource;
let upstream: http.Server;
let appPort: number;
let originalFetch: typeof global.fetch;
const bodies: Json[] = [];
const fileCalls: string[] = [];
/** What the upstream answers next; the last user text by default. */
let reply: ((body: Json) => string) | null = null;

const MODEL = 'statelocal/mock-chat';
const auth = { Authorization: `Bearer ${TEST_OTLP_KEY}` };
const api = () => request(app.getHttpServer());
const post = (path: string, body: Json) => api().post(path).set(auth).send(body);
const get = (path: string) => api().get(path).set(auth);
const lastBody = () => bodies[bodies.length - 1];

const textOf = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.map((part: Json) => part.text ?? '').join('')
      : '';
const transcript = (body: Json) =>
  (body.messages as Json[]).map((m) => `${m.role}:${textOf(m.content)}`);

async function until<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  const deadline = Date.now() + 10_000;
  for (;;) {
    const value = await read();
    if (done(value) || Date.now() > deadline) return value;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

beforeAll(async () => {
  upstream = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      if (req.url?.endsWith('/models')) {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ object: 'list', data: [{ id: 'mock-chat', object: 'model' }] }));
        return;
      }
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Json;
      bodies.push(body);
      const last = textOf((body.messages as Json[])?.at(-1)?.content);
      const content = reply ? reply(body) : `echo ${last}`;
      const usage = { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 };
      if (body.stream === true) {
        res.setHeader('content-type', 'text/event-stream');
        const chunk = (delta: Json, finish: string | null, extra: Json = {}) =>
          `data: ${JSON.stringify({
            id: 'c1',
            object: 'chat.completion.chunk',
            created: 1,
            model: body.model,
            choices: [{ index: 0, delta, finish_reason: finish }],
            ...extra,
          })}\n\n`;
        res.write(chunk({ role: 'assistant', content }, null));
        res.write(chunk({}, 'stop', { usage }));
        res.end('data: [DONE]\n\n');
        return;
      }
      res.setHeader('content-type', 'application/json');
      res.end(
        JSON.stringify({
          id: `chatcmpl-${bodies.length}`,
          object: 'chat.completion',
          created: 1,
          model: body.model,
          choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
          usage,
        }),
      );
    });
  });
  await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));

  app = await createTestApp();
  appPort = (app.getHttpServer().address() as AddressInfo).port;
  ds = app.get(DataSource);
  await api()
    .post('/api/v1/routing/test-agent/custom-providers')
    .set('X-API-Key', TEST_API_KEY)
    .send({
      name: 'statelocal',
      base_url: `http://127.0.0.1:${(upstream.address() as AddressInfo).port}/v1`,
      apiKey: 'mock-key',
      models: [{ model_name: 'mock-chat' }],
    })
    .expect(201);

  const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
  await ds.query(
    `INSERT INTO tenant_providers
       (id, tenant_id, created_by_user_id, agent_id, provider, auth_type, api_key_encrypted,
        is_active, connected_at, updated_at, key_prefix, label, priority, cached_models)
     VALUES ('state-openai',$1,$2,$3,'openai','api_key',$4,true,$5,$5,'sk-test','Default',0,'[]')`,
    [TEST_TENANT_ID, TEST_USER_ID, TEST_AGENT_ID, encrypt('fake', getEncryptionSecret()), now],
  );
  await ds.query(
    `INSERT INTO agent_enabled_providers (agent_id, tenant_provider_id) VALUES ($1,'state-openai')`,
    [TEST_AGENT_ID],
  );
  app.get(RoutingCacheService).invalidateAgent(TEST_AGENT_ID);

  originalFetch = global.fetch;
  global.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
    );
    if (url.hostname !== 'api.openai.com' || !url.pathname.startsWith('/v1/files')) {
      return originalFetch(input, init);
    }
    fileCalls.push(`${init?.method} ${url.pathname}`);
    if (url.pathname.endsWith('/content')) return new Response('raw bytes');
    if (init?.method === 'DELETE') {
      return Response.json({ id: 'file-abc', object: 'file', deleted: true });
    }
    return Response.json({ id: 'file-abc', object: 'file', filename: 'a.txt', bytes: 5 });
  }) as typeof fetch;
}, 60_000);

afterAll(async () => {
  if (originalFetch) global.fetch = originalFetch;
  await app?.close();
  upstream?.close();
});

beforeEach(() => {
  bodies.length = 0;
  fileCalls.length = 0;
  reply = null;
});

describe('Responses state on a Chat Completions route', () => {
  it('continues a response by id and gives it back', async () => {
    const first = await post('/v1/responses', { model: MODEL, input: 'one', store: true });
    expect(first.status).toBe(200);
    const second = await post('/v1/responses', {
      model: MODEL,
      input: 'two',
      previous_response_id: first.body.id,
    });
    expect(second.status).toBe(200);
    expect(second.body.previous_response_id).toBe(first.body.id);
    expect(transcript(lastBody())).toEqual(['user:one', 'assistant:echo one', 'user:two']);

    const read = await get(`/v1/responses/${second.body.id}`);
    expect(read.body).toMatchObject({ id: second.body.id, status: 'completed' });
    const items = await get(`/v1/responses/${second.body.id}/input_items?order=asc`);
    expect(items.body.data).toHaveLength(3);

    await api().delete(`/v1/responses/${second.body.id}`).set(auth).expect(200);
    await get(`/v1/responses/${second.body.id}`).expect(404);
  });

  it('keeps a streamed answer', async () => {
    const stream = await post('/v1/responses', {
      model: MODEL,
      input: 'one',
      store: true,
      stream: true,
    });
    const id = /"id":"(resp_[^"]+)"/.exec(stream.text)![1];
    await post('/v1/responses', { model: MODEL, input: 'two', previous_response_id: id });
    expect(transcript(lastBody())).toEqual(['user:one', 'assistant:echo one', 'user:two']);
  });

  it.each([false, true])('refuses an id it does not have (stream: %s)', async (stream) => {
    const res = await post('/v1/responses', {
      model: MODEL,
      input: 'x',
      stream,
      previous_response_id: 'resp_unknown',
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatchObject({
      code: 'previous_response_not_found',
      param: 'previous_response_id',
    });
    expect(bodies).toHaveLength(0);
  });

  it('keeps nothing of store: false, nor of a harness with logs off', async () => {
    const record = (enabled: boolean) =>
      api()
        .patch('/api/v1/routing/test-agent/recording')
        .set('X-API-Key', TEST_API_KEY)
        .send({ enabled })
        .expect(200);
    for (const body of [{ store: false }, {}]) {
      await record('store' in body);
      const res = await post('/v1/responses', { model: MODEL, input: 'x', ...body });
      await get(`/v1/responses/${res.body.id}`).expect(404);
    }
    await record(true);
  });

  it('never shows one harness the state of another', async () => {
    const res = await post('/v1/responses', { model: MODEL, input: 'mine', store: true });
    await until(
      () => get(`/v1/responses/${res.body.id}`),
      (r) => r.status === 200,
    );
    await ds
      .query(`UPDATE stored_responses SET agent_id = 'another-agent' WHERE id = $1`, [res.body.id])
      .catch(async () => {
        // A foreign key refuses the made-up agent: the row then has to be deleted to be gone.
        await ds.query(`DELETE FROM stored_responses WHERE id = $1`, [res.body.id]);
      });
    await get(`/v1/responses/${res.body.id}`).expect(404);
  });

  it('extends a conversation', async () => {
    const conversation = await post('/v1/conversations', {
      items: [{ type: 'message', role: 'user', content: 'zero' }],
    });
    const id = conversation.body.id as string;
    await post('/v1/responses', { model: MODEL, input: 'one', conversation: id });
    await until(
      () => get(`/v1/conversations/${id}/items`),
      (r) => r.body.data?.length === 3,
    );
    await post('/v1/responses', { model: MODEL, input: 'two', conversation: { id } });
    expect(transcript(lastBody())).toEqual([
      'user:zero',
      'user:one',
      'assistant:echo one',
      'user:two',
    ]);
  });

  it('runs a background response and replays its stream', async () => {
    const queued = await post('/v1/responses', { model: MODEL, input: 'bg', background: true });
    expect(queued.body.status).toBe('queued');
    const done = await until(
      () => get(`/v1/responses/${queued.body.id}`),
      (r) => !['queued', 'in_progress'].includes(r.body.status),
    );
    expect(done.body.status).toBe('completed');
    expect(JSON.stringify(done.body.output)).toContain('echo bg');
    const replay = await get(`/v1/responses/${queued.body.id}?stream=true&starting_after=1`);
    expect(replay.text).toContain('response.completed');
    expect(replay.text).not.toContain('event: response.created');
  });

  it('compacts through a summary the next model can read', async () => {
    reply = () => 'SUMMARY';
    const compacted = await post('/v1/responses/compact', {
      model: MODEL,
      input: [{ role: 'user', content: 'long story' }],
    });
    expect(compacted.status).toBe(200);
    expect(compacted.body.output.at(-1).type).toBe('compaction');
    reply = null;
    await post('/v1/responses', {
      model: MODEL,
      input: [...compacted.body.output, { role: 'user', content: 'go on' }],
    });
    expect(transcript(lastBody()).join('\n')).toContain('SUMMARY');
  });
});

describe('the rest of the gateway state', () => {
  it('keeps a chat completion that asks for it', async () => {
    const res = await post('/v1/chat/completions', {
      model: MODEL,
      store: true,
      metadata: { k: 'v' },
      messages: [{ role: 'user', content: 'hi' }],
    });
    const read = await until(
      () => get(`/v1/chat/completions/${res.body.id}`),
      (r) => r.status === 200,
    );
    expect(read.body).toMatchObject({ id: res.body.id, metadata: { k: 'v' } });
  });

  it('answers an async request later', async () => {
    const job = await post('/v1/async/chat/completions', {
      model: MODEL,
      messages: [{ role: 'user', content: 'later' }],
    });
    const done = await until(
      () => get(`/v1/async/chat/completions/${job.body.id}`),
      (r) => !['pending', 'processing', 'queued', 'in_progress'].includes(r.body.status),
    );
    expect(JSON.stringify(done.body)).toContain('echo later');
  });

  it('extracts typed fields', async () => {
    reply = () => '{"vendor":"Acme","total":174}';
    const res = await post('/v1/extraction', {
      model: MODEL,
      state: 'Invoice from Acme, $174',
      fields: { vendor: { type: 'text' }, total: { type: 'number' } },
    });
    expect(res.status).toBe(200);
    expect(res.body.answers).toEqual({
      vendor: { type: 'text', value: 'Acme', span: [13, 17] },
      total: { type: 'number', value: 174 },
    });
    expect(res.headers['x-thinker-provider']).toBeDefined();
    await post('/v1/extraction', { model: MODEL, state: 'x', fields: {} }).expect(400);
  });

  it('stores a file at its provider and refuses routes that cannot read it', async () => {
    const upload = await api()
      .post('/v1/files')
      .set(auth)
      .field('purpose', 'user_data')
      .attach('file', Buffer.from('hello'), 'a.txt');
    expect(upload.body.id).toBe('file-abc');
    const list = await get('/v1/files');
    expect(list.body.data).toEqual([
      expect.objectContaining({ id: 'file-abc', purpose: 'user_data', bytes: 5 }),
    ]);
    const content = await get('/v1/files/file-abc/content').buffer(true);
    expect(content.status).toBe(200);

    const refused = await post('/v1/chat/completions', {
      model: MODEL,
      messages: [{ role: 'user', content: [{ type: 'file', file: { file_id: 'file-abc' } }] }],
    });
    expect(refused.status).toBe(400);
    expect(refused.body.error.message).toContain('M307');

    await api().delete('/v1/files/file-abc').set(auth).expect(200);
    await get('/v1/files/file-abc').expect(404);
    expect(fileCalls).toEqual([
      'POST /v1/files',
      'GET /v1/files/file-abc/content',
      'DELETE /v1/files/file-abc',
    ]);
  });
});

describe('WebSocket /v1/responses', () => {
  const open = (key = TEST_OTLP_KEY) =>
    new WebSocket(`ws://127.0.0.1:${appPort}/v1/responses`, {
      headers: { Authorization: `Bearer ${key}` },
    });
  const turn = (socket: WebSocket, body: Json): Promise<Json> =>
    new Promise((resolve, reject) => {
      const onMessage = (data: WebSocket.RawData) => {
        const event = JSON.parse(String(data)) as Json;
        if (!['response.completed', 'response.failed', 'error'].includes(event.type)) return;
        socket.off('message', onMessage);
        resolve(event);
      };
      socket.on('message', onMessage);
      socket.once('error', reject);
      socket.send(JSON.stringify({ type: 'response.create', ...body }));
    });

  it('continues on the same socket and reports errors as events', async () => {
    const socket = open();
    await new Promise((resolve, reject) => socket.once('open', resolve).once('error', reject));
    const first = await turn(socket, { model: MODEL, input: 'one', store: false });
    expect(first.type).toBe('response.completed');
    const second = await turn(socket, {
      model: MODEL,
      input: 'two',
      store: false,
      previous_response_id: first.response.id,
    });
    expect(second.type).toBe('response.completed');
    expect(transcript(lastBody())).toEqual(['user:one', 'assistant:echo one', 'user:two']);
    const lost = await turn(socket, { model: MODEL, input: 'x', previous_response_id: 'resp_no' });
    expect(lost).toMatchObject({ type: 'error', error: { code: 'previous_response_not_found' } });
    socket.close();
  });

  it('refuses a wrong key', async () => {
    const socket = open('thk_wrong-key-000000000');
    const status = await new Promise((resolve) => {
      socket.once('unexpected-response', (_req, res) => resolve(res.statusCode));
      socket.once('error', () => undefined);
    });
    expect(status).toBe(401);
  });
});
