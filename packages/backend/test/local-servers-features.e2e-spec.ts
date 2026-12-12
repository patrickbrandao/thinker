/**
 * Registered local servers have the features of the usage-based providers:
 * reasoning effort, model params, refresh and facts on /v1/models. The mock
 * server is strict: it answers 400 where the real runtime does
 * (docs/externos/local/local-{lmstudio,ollama,llamacpp}.md).
 */
import { INestApplication } from '@nestjs/common';
import type { IncomingMessage, Server, ServerResponse } from 'http';
import type { AddressInfo } from 'net';
import request from 'supertest';
import { createTestApp, TEST_API_KEY } from './helpers';
import { closeServer, serveOnLoopback } from './loopback';

type Json = Record<string, any>;
type Runtime = 'lmstudio' | 'ollama' | 'llamacpp';
const RUNTIMES: Runtime[] = ['lmstudio', 'ollama', 'llamacpp'];
const MODEL = 'thinker-test';
/** The field each runtime answers the reasoning in. */
const REASONING_FIELD = {
  lmstudio: 'reasoning_content',
  ollama: 'reasoning',
  llamacpp: 'reasoning_content',
};
const LEVELS: Record<Runtime, string[]> = {
  lmstudio: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh'],
  ollama: ['none', 'low', 'medium', 'high', 'max'],
  llamacpp: ['none', 'low', 'high'],
};

const state = { context: 8192 };
const sent: Record<Runtime, Json[]> = { lmstudio: [], ollama: [], llamacpp: [] };

const METADATA: Record<Runtime, Partial<Record<string, () => Json>>> = {
  lmstudio: {
    '/api/v1/models': () => ({
      models: [
        {
          type: 'llm',
          key: MODEL,
          max_context_length: 262144,
          loaded_instances: [{ config: { context_length: state.context } }],
          capabilities: {
            vision: true,
            trained_for_tool_use: true,
            reasoning: { allowed_options: ['off', 'on'], default: 'on' },
          },
        },
      ],
    }),
  },
  ollama: {
    '/api/version': () => ({ version: '0.34.3' }),
    '/api/tags': () => ({ models: [{ name: MODEL }] }),
    '/api/ps': () => ({ models: [{ name: MODEL, context_length: state.context }] }),
    '/api/show': () => ({
      capabilities: ['completion', 'tools', 'thinking'],
      thinking: { values: [false, 'low', 'medium', 'high'], default: 'medium' },
      model_info: { 'x.context_length': 131072 },
      parameters: 'temperature 0.6',
    }),
  },
  llamacpp: {
    '/health': () => ({ status: 'ok' }),
    '/v1/models': () => ({ data: [{ id: MODEL, meta: { n_ctx_train: 131072 } }] }),
    '/props': () => ({
      build_info: 'b1-test',
      chat_template: '{% if enable_thinking %}<think>{% endif %}{{ messages }}',
      chat_template_caps: {
        supports_tools: true,
        supports_tool_calls: true,
        supports_reasoning_effort: true,
        reasoning_effort_levels: ['low', 'high'],
      },
      modalities: { vision: false },
      default_generation_settings: { n_ctx: state.context, params: { temperature: 0.8 } },
    }),
  },
};

function answer(type: Runtime, body: Json, res: ServerResponse) {
  const effort = body.reasoning_effort;
  if (effort !== undefined && !LEVELS[type].includes(effort)) {
    res.writeHead(400, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ error: { message: `bad reasoning_effort: ${effort}` } }));
  }
  const field = REASONING_FIELD[type];
  const usage = { prompt_tokens: 7, completion_tokens: 4, total_tokens: 11 };
  const base = { id: 'c1', created: 1, model: body.model };
  if (!body.stream) {
    res.writeHead(200, { 'content-type': 'application/json' });
    const message = { role: 'assistant', content: 'pong', [field]: 'let me think' };
    return res.end(
      JSON.stringify({
        ...base,
        object: 'chat.completion',
        choices: [{ index: 0, message, finish_reason: 'stop' }],
        usage,
      }),
    );
  }
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const chunk = (delta: Json, finish_reason: string | null = null) =>
    res.write(
      `data: ${JSON.stringify({ ...base, object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason }] })}\n\n`,
    );
  chunk({ role: 'assistant', [field]: 'let me ' });
  chunk({ [field]: 'think' });
  chunk({ content: 'pong' });
  chunk({}, 'stop');
  res.write(
    `data: ${JSON.stringify({ ...base, object: 'chat.completion.chunk', choices: [], usage })}\n\n`,
  );
  return res.end('data: [DONE]\n\n');
}

function startRuntime(type: Runtime): Promise<Server> {
  return serveOnLoopback(async (req: IncomingMessage, res: ServerResponse) => {
    let raw = '';
    for await (const part of req) raw += part;
    const path = (req.url ?? '').split('?')[0]!;
    if (path === '/v1/chat/completions') {
      const body = JSON.parse(raw) as Json;
      sent[type].push(body);
      return void answer(type, body, res);
    }
    const metadata = METADATA[type][path];
    res.writeHead(metadata ? 200 : 404, { 'content-type': 'application/json' });
    res.end(JSON.stringify(metadata ? metadata() : { error: 'not found' }));
  });
}

describe('registered local servers (e2e)', () => {
  const servers = {} as Record<Runtime, Server>;
  const ids = {} as Record<Runtime, string>;
  let app: INestApplication;
  let agentKey: string;
  let agentName: string;
  let previousCatalogSync: string | undefined;

  const api = () => request(app.getHttpServer());
  const dashboard = (r: request.Test) => r.set('x-api-key', TEST_API_KEY);
  const harness = (path: string) => api().post(path).set('Authorization', `Bearer ${agentKey}`);
  const routing = (path: string) => `/api/v1/routing/${agentName}${path}`;
  const last = (type: Runtime) => sent[type].at(-1)!;
  const modelId = (type: Runtime) => `custom:${ids[type]}/${MODEL}`;

  beforeAll(async () => {
    previousCatalogSync = process.env['THINKER_CATALOG_SYNC'];
    process.env['THINKER_CATALOG_SYNC'] = 'false';
    app = await createTestApp();
    const created = await dashboard(api().post('/api/v1/agents'))
      .send({ name: 'local-features' })
      .expect(201);
    agentName = created.body.agent.name;
    agentKey = created.body.apiKey;

    for (const type of RUNTIMES) {
      servers[type] = await startRuntime(type);
      const local_config = {
        scheme: 'http',
        host: '127.0.0.1',
        port: (servers[type].address() as AddressInfo).port,
        path_prefix: '',
      };
      const probe = await dashboard(api().post(routing('/custom-providers/probe'))).send({
        local_type: type,
        local_config,
      });
      expect(probe.body.models).toHaveLength(1);
      const { loaded: _loaded, ...model } = probe.body.models[0];
      const saved = await dashboard(api().post(routing('/custom-providers')))
        .send({
          name: `${type}-box`,
          local_type: type,
          local_config,
          models: [{ ...model, manual: [] }],
        })
        .expect(201);
      ids[type] = saved.body.id;
    }
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await Promise.all(Object.values(servers).map((s) => closeServer(s)));
    if (previousCatalogSync === undefined) delete process.env['THINKER_CATALOG_SYNC'];
    else process.env['THINKER_CATALOG_SYNC'] = previousCatalogSync;
  });

  it.each([
    ['lmstudio', 'medium'],
    ['ollama', 'high'],
    ['llamacpp', 'high'],
  ] as const)('%s: an effort the model lacks becomes %s', async (type, expected) => {
    const res = await harness('/v1/chat/completions')
      .send({
        model: modelId(type),
        reasoning_effort: 'xhigh',
        messages: [{ role: 'user', content: 'ping' }],
      })
      .expect(200);
    expect(last(type)).toMatchObject({ model: MODEL, reasoning_effort: expected });
    expect(res.body.choices[0].message).toMatchObject({
      content: 'pong',
      reasoning_content: 'let me think',
    });
  });

  it.each(RUNTIMES)('%s: the reasoning reaches every protocol, streaming or not', async (type) => {
    const model = modelId(type);
    const messages = [{ role: 'user', content: 'ping' }];
    const chat = await harness('/v1/chat/completions').send({ model, stream: true, messages });
    expect(chat.text.match(/"reasoning_content":"let me /g)).toHaveLength(1);

    for (const stream of [false, true]) {
      const anthropic = await harness('/v1/messages')
        .send({
          model,
          stream,
          max_tokens: 4000,
          messages,
          thinking: { type: 'adaptive' },
          output_config: { effort: 'low' },
        })
        .expect(200);
      expect(last(type).reasoning_effort).toBe(type === 'lmstudio' ? 'medium' : 'low');
      expect(last(type)).not.toHaveProperty('thinking');
      expect(anthropic.text).toContain('let me');
      expect(anthropic.text).toContain('"thinking"');

      const responses = await harness('/v1/responses')
        .send({ model, stream, input: 'ping', reasoning: { effort: 'high', summary: 'auto' } })
        .expect(200);
      expect(last(type).reasoning_effort).toBe(type === 'lmstudio' ? 'medium' : 'high');
      expect(last(type)).not.toHaveProperty('reasoning');
      // The chat -> Responses adapter carries no reasoning item, for any provider.
      expect(responses.text).toContain('pong');
    }
  });

  it.each(RUNTIMES)('%s: lists params, saves them and applies them', async (type) => {
    const route = { provider: `custom:${ids[type]}`, authType: 'local', model: modelId(type) };
    const specs = await dashboard(api().get(routing('/model-param-specs/by-model')))
      .query(route)
      .expect(200);
    const paths = specs.body.map((s: Json) => s.path);
    expect(paths).toEqual(expect.arrayContaining(['reasoning_effort', 'temperature', 'top_p']));

    await dashboard(api().put(routing('/model-params')))
      .send({
        ...route,
        scope: 'tier:default',
        params: { temperature: 0.3, reasoning_effort: 'none' },
      })
      .expect(200);
    await dashboard(api().put(routing('/tiers/default')))
      .send({ model: modelId(type), provider: route.provider, authType: 'local' })
      .expect(200);
    await harness('/v1/chat/completions')
      .send({ model: 'auto', messages: [{ role: 'user', content: 'ping' }] })
      .expect(200);
    expect(last(type)).toMatchObject({ temperature: 0.3, reasoning_effort: 'none' });
  });

  it('publishes what the server reports and follows it after a refresh', async () => {
    const facts = async () => {
      const list = await api().get('/v1/models').set('Authorization', `Bearer ${agentKey}`);
      return JSON.stringify(
        (list.body.data as Json[]).filter((m) => JSON.stringify(m).includes(MODEL)),
      );
    };
    expect(await facts()).toContain('8192');
    state.context = 16384;
    for (const type of RUNTIMES) {
      const refreshed = await dashboard(
        api().post(
          routing(`/providers/${encodeURIComponent(`custom:${ids[type]}`)}/refresh-models`),
        ),
      ).query({ authType: 'local' });
      expect(refreshed.body).toMatchObject({ ok: true, model_count: 1, error: null });
    }
    const after = await facts();
    expect(after).toContain('16384');
    expect(after).not.toContain('8192');
  });
});
