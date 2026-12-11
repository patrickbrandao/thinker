/**
 * Global virtual models (ADR 0019): one chain per organization, used by
 * harnesses through links. Covers the admin API, the link's own alias, the
 * read-only chain on the harness, the provider grant (a global chain runs on
 * a harness that did not enable its provider), cache invalidation on global
 * edits, "all harnesses", promote and detach.
 *
 * Upstream hosts are answered by a `global.fetch` stub.
 */
import { INestApplication } from '@nestjs/common';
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

process.env.THINKER_UPSTREAM_RETRY_MODE = 'off';

let app: INestApplication;
let ds: DataSource;
let originalFetch: typeof global.fetch;

const AGENT = 'test-agent';
const SECOND = 'gvm-second';
const upstream: Array<{ host: string; model: string }> = [];

const api = () => request(app.getHttpServer());
const admin = (r: request.Test) => r.set('x-api-key', TEST_API_KEY);
const chat = (model: string) =>
  api()
    .post('/v1/chat/completions')
    .set('Authorization', `Bearer ${TEST_OTLP_KEY}`)
    .send({ model, messages: [{ role: 'user', content: 'hello' }] });

function connection(id: string, provider: string, models: string[]) {
  const now = new Date().toISOString().replace('T', ' ').replace('Z', '').slice(0, 19);
  return ds.query(
    `INSERT INTO tenant_providers
       (id, tenant_id, created_by_user_id, agent_id, provider, auth_type, api_key_encrypted,
        is_active, connected_at, updated_at, key_prefix, label, priority, cached_models)
     VALUES ($1,$2,$3,$4,$5,'api_key',$6,true,$7,$7,'sk-test','Default',0,$8)`,
    [
      id,
      TEST_TENANT_ID,
      TEST_USER_ID,
      TEST_AGENT_ID,
      provider,
      encrypt(`fake-${id}`, getEncryptionSecret()),
      now,
      JSON.stringify(
        models.map((m) => ({
          id: m,
          displayName: m,
          provider,
          authType: 'api_key',
          contextWindow: 128000,
          inputPricePerToken: 0.000001,
          outputPricePerToken: 0.000002,
          qualityScore: 3,
        })),
      ),
    ],
  );
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

beforeAll(async () => {
  app = await createTestApp();
  ds = app.get(DataSource);

  await connection('gvm-openai', 'openai', ['gpt-4o', 'gpt-4o-mini']);
  await connection('gvm-anthropic', 'anthropic', ['claude-sonnet-4-5']);
  // Only OpenAI is enabled on the harness: Anthropic is reached through a global chain.
  await ds.query(`DELETE FROM agent_enabled_providers WHERE agent_id = $1`, [TEST_AGENT_ID]);
  await ds.query(
    `INSERT INTO agent_enabled_providers (agent_id, tenant_provider_id) VALUES ($1,$2)`,
    [TEST_AGENT_ID, 'gvm-openai'],
  );
  await admin(api().post('/api/v1/agents')).send({ name: SECOND }).expect(201);

  originalFetch = global.fetch;
  global.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    let parsed: URL | null = null;
    try {
      parsed = new URL(url);
    } catch {
      parsed = null;
    }
    if (!parsed || !['api.openai.com', 'api.anthropic.com'].includes(parsed.hostname)) {
      return originalFetch(input, init);
    }
    const raw = typeof init?.body === 'string' ? init.body : '';
    const model = String((raw ? JSON.parse(raw) : {}).model);
    upstream.push({ host: parsed.hostname, model });
    if (parsed.pathname.endsWith('/messages')) {
      return json({
        id: 'msg-up',
        type: 'message',
        role: 'assistant',
        model,
        content: [{ type: 'text', text: 'pong' }],
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 3, output_tokens: 1 },
      });
    }
    return json({
      id: 'chatcmpl-up',
      object: 'chat.completion',
      created: 1,
      model,
      choices: [
        { index: 0, message: { role: 'assistant', content: 'pong' }, finish_reason: 'stop' },
      ],
      usage: { prompt_tokens: 3, completion_tokens: 1, total_tokens: 4 },
    });
  }) as typeof fetch;
}, 60000);

afterAll(async () => {
  if (originalFetch) global.fetch = originalFetch;
  if (app) await app.close();
});

beforeEach(() => {
  upstream.length = 0;
});

describe('global virtual models', () => {
  let globalId: string;
  let linkId: string;

  it('creates a global model with routes of any connection of the organization', async () => {
    const res = await admin(api().post('/api/v1/global-virtual-models'))
      .send({
        name: 'haiku',
        override_route: { model: 'claude-sonnet-4-5', provider: 'anthropic' },
        fallback_routes: [{ model: 'gpt-4o', provider: 'openai' }],
      })
      .expect(201);
    globalId = res.body.id;
    expect(res.body.override_route).toMatchObject({ provider: 'anthropic' });
    expect(res.body.links).toEqual([]);

    await admin(api().post('/api/v1/global-virtual-models')).send({ name: 'HAIKU' }).expect(409);
  });

  it('links it to a harness under another name, read-only there', async () => {
    const res = await admin(api().post(`/api/v1/routing/${AGENT}/virtual-models/link`))
      .send({ global_id: globalId, name: 'haiku-low-cost' })
      .expect(201);
    linkId = res.body.id;
    expect(res.body).toMatchObject({
      name: 'haiku-low-cost',
      global_id: globalId,
      global_name: 'haiku',
      enabled: true,
    });
    expect(res.body.override_route).toMatchObject({ model: 'claude-sonnet-4-5' });

    await admin(api().put(`/api/v1/routing/${AGENT}/virtual-models/${linkId}/override`))
      .send({ model: 'gpt-4o' })
      .expect(409);
    await admin(api().put(`/api/v1/routing/${AGENT}/virtual-models/${linkId}`))
      .send({ continue_on_default: true })
      .expect(409);
    await admin(api().post(`/api/v1/routing/${AGENT}/virtual-models/link`))
      .send({ global_id: globalId })
      .expect(409);

    const list = await admin(api().get('/api/v1/global-virtual-models')).expect(200);
    expect(list.body[0].links).toEqual([
      expect.objectContaining({ agent_name: AGENT, alias: 'haiku-low-cost', enabled: true }),
    ]);
  });

  it('routes the alias through the global chain, on a provider the harness did not enable', async () => {
    const models = await api()
      .get('/v1/models')
      .set('Authorization', `Bearer ${TEST_OTLP_KEY}`)
      .expect(200);
    expect(models.body.data.map((m: { id: string }) => m.id)).toContain('haiku-low-cost');

    const res = await chat('haiku-low-cost').expect(200);
    expect(res.headers['x-thinker-model']).toBe('claude-sonnet-4-5');
    expect(upstream).toEqual([{ host: 'api.anthropic.com', model: 'claude-sonnet-4-5' }]);
    // The global name itself is not published on the harness.
    await chat('haiku').expect((r) => expect(r.status).not.toBe(200));
  });

  it('applies an edit of the global model to the linked harness at once', async () => {
    await admin(api().put(`/api/v1/global-virtual-models/${globalId}`))
      .send({ override_route: { model: 'gpt-4o-mini', provider: 'openai' }, fallback_routes: [] })
      .expect(200);
    const res = await chat('haiku-low-cost').expect(200);
    expect(res.headers['x-thinker-model']).toBe('gpt-4o-mini');

    await admin(api().put(`/api/v1/global-virtual-models/${globalId}`))
      .send({ enabled: false })
      .expect(200);
    await chat('haiku-low-cost').expect((r) => expect(r.status).not.toBe(200));
    await admin(api().put(`/api/v1/global-virtual-models/${globalId}`))
      .send({ enabled: true })
      .expect(200);
  });

  it('renames and disables the link on the harness', async () => {
    await admin(api().put(`/api/v1/routing/${AGENT}/virtual-models/${linkId}`))
      .send({ name: 'cheap' })
      .expect(200);
    await chat('cheap').expect(200);
    await admin(api().patch(`/api/v1/routing/${AGENT}/virtual-models/${linkId}/toggle`))
      .send({ enabled: false })
      .expect(200);
    await chat('cheap').expect((r) => expect(r.status).not.toBe(200));
    await admin(api().patch(`/api/v1/routing/${AGENT}/virtual-models/${linkId}/toggle`))
      .send({ enabled: true })
      .expect(200);
  });

  it('links every harness when marked for all, and keeps those links', async () => {
    await admin(api().put(`/api/v1/global-virtual-models/${globalId}`))
      .send({ all_harnesses: true })
      .expect(200);
    const second = await admin(api().get(`/api/v1/routing/${SECOND}/virtual-models`)).expect(200);
    expect(second.body).toEqual([
      expect.objectContaining({ name: 'haiku', global_id: globalId, global_all_harnesses: true }),
    ]);
    await admin(
      api().delete(`/api/v1/routing/${SECOND}/virtual-models/${second.body[0].id}`),
    ).expect(409);
    await admin(api().post(`/api/v1/routing/${AGENT}/virtual-models/${linkId}/detach`)).expect(409);

    // A harness created later gets the link on its first read.
    await admin(api().post('/api/v1/agents')).send({ name: 'gvm-third' }).expect(201);
    const third = await admin(api().get('/api/v1/routing/gvm-third/virtual-models')).expect(200);
    expect(third.body.map((v: { name: string }) => v.name)).toEqual(['haiku']);

    await admin(api().put(`/api/v1/global-virtual-models/${globalId}`))
      .send({ all_harnesses: false })
      .expect(200);
  });

  it('detaches a link into a local copy and promotes a local model to global', async () => {
    const detached = await admin(
      api().post(`/api/v1/routing/${AGENT}/virtual-models/${linkId}/detach`),
    ).expect(201);
    expect(detached.body).toMatchObject({ id: linkId, name: 'cheap', global_id: null });
    expect(detached.body.override_route).toMatchObject({ model: 'gpt-4o-mini' });
    await chat('cheap').expect(200);

    const promoted = await admin(
      api().post(`/api/v1/routing/${AGENT}/virtual-models/${linkId}/promote`),
    ).expect(201);
    expect(promoted.body).toMatchObject({ id: linkId, name: 'cheap', global_name: 'cheap' });
    expect(promoted.body.global_id).toBeTruthy();
    const res = await chat('cheap').expect(200);
    expect(res.headers['x-thinker-model']).toBe('gpt-4o-mini');
  });

  it('deletes a global model together with its links', async () => {
    await admin(api().delete(`/api/v1/global-virtual-models/${globalId}`)).expect(200);
    const second = await admin(api().get(`/api/v1/routing/${SECOND}/virtual-models`)).expect(200);
    expect(second.body).toEqual([]);
    const left = await admin(api().get('/api/v1/global-virtual-models')).expect(200);
    expect(left.body.map((g: { name: string }) => g.name)).toEqual(['cheap']);
  });
});
