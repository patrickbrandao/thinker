/**
 * Embedding, rerank and transcription models are listed by `/v1/models`, the
 * id listed is the id their route takes, and no chat surface offers them.
 */
import { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import request from 'supertest';
import { ProviderModelFetcherService } from '../src/model-discovery/provider-model-fetcher.service';
import { createTestApp, TEST_API_KEY, TEST_OTLP_KEY } from './helpers';
import { closeServer, redirectFetchToLoopback, serveOnLoopback } from './loopback';

const entry = (id: string, input: string[], output: string, pricing = {}) => ({
  id,
  name: id,
  context_length: 8192,
  architecture: { input_modalities: input, output_modalities: [output] },
  pricing: { prompt: '0.0000001', completion: '0', ...pricing },
});

const OPENROUTER_MODELS = [
  entry('openai/gpt-6-luna', ['text', 'image'], 'text'),
  entry('cohere/embed-5-fast', ['text'], 'embeddings'),
  entry('cohere/rerank-4-fast', ['text'], 'rerank', { prompt: '0', request: '0.0022' }),
  entry('openai/whisper-large-v3', ['audio'], 'transcription'),
  entry('openai/tts-2', ['text'], 'speech'),
];
const NVIDIA_MODELS = [{ id: 'nvidia/nemotron-3.5-embed-1b' }, { id: 'openai/gpt-oss-20b' }];

describe('embedding, rerank and transcription models (e2e)', () => {
  let app: INestApplication;
  let upstream: Server;
  const restores: (() => void)[] = [];
  const calls: { host: string; path: string; body: string }[] = [];
  let previousCatalogSync: string | undefined;

  const harness = (r: request.Test) => r.set('Authorization', `Bearer ${TEST_OTLP_KEY}`);
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    previousCatalogSync = process.env['THINKER_CATALOG_SYNC'];
    process.env['THINKER_CATALOG_SYNC'] = 'false';
    upstream = await serveOnLoopback(async (req, res) => {
      let body = '';
      for await (const part of req) body += part;
      const path = (req.url ?? '').split('?')[0]!;
      const answer = (json: unknown) => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(json));
      };
      if (path === '/api/v1/models') return answer({ data: OPENROUTER_MODELS });
      if (path === '/v1/models') return answer({ data: NVIDIA_MODELS });
      calls.push({ host: path.startsWith('/api/') ? 'openrouter' : 'nvidia', path, body });
      if (path.endsWith('/rerank')) {
        return answer({ model: 'm', results: [{ index: 0, relevance_score: 0.9 }] });
      }
      if (path.endsWith('/transcriptions')) return answer({ text: 'hello' });
      return answer({ object: 'list', data: [{ index: 0, embedding: [0.1] }] });
    });
    restores.push(redirectFetchToLoopback('https://openrouter.ai', upstream));
    restores.push(redirectFetchToLoopback('https://integrate.api.nvidia.com', upstream));

    app = await createTestApp();
    // The shared app stubs discovery out; these listings come from the loopback.
    const fetcher = new ProviderModelFetcherService();
    app.get(ProviderModelFetcherService).fetch = fetcher.fetch.bind(fetcher);
    for (const [provider, apiKey] of [
      ['openrouter', 'sk-or-v1-0123456789012345678901234567890123456789'],
      ['nvidia', 'nvapi-0123456789012345678901234567890123456789'],
    ]) {
      await http()
        .post('/api/v1/routing/test-agent/providers')
        .set('X-API-Key', TEST_API_KEY)
        .send({ provider, apiKey, authType: 'api_key' })
        .expect(201);
    }
    await http()
      .post('/api/v1/routing/test-agent/refresh-models')
      .set('X-API-Key', TEST_API_KEY)
      .expect(201);
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    restores.reverse().forEach((restore) => restore());
    await closeServer(upstream);
    if (previousCatalogSync === undefined) delete process.env['THINKER_CATALOG_SYNC'];
    else process.env['THINKER_CATALOG_SYNC'] = previousCatalogSync;
  });

  it('lists them typed in /v1/models, and leaves them out of the Anthropic shape', async () => {
    const res = await harness(http().get('/v1/models?capabilities=true')).expect(200);
    const byId = new Map<string, any>(res.body.data.map((m: { id: string }) => [m.id, m]));
    const output = (id: string) => byId.get(id)?.architecture?.output_modalities;
    expect(output('openrouter/cohere/embed-5-fast')).toEqual(['embeddings']);
    expect(output('openrouter/cohere/rerank-4-fast')).toEqual(['rerank']);
    expect(output('openrouter/openai/whisper-large-v3')).toEqual(['transcription']);
    expect(output('nvidia/nemotron-3.5-embed-1b')).toEqual(['embeddings']);
    expect(byId.has('openrouter/openai/tts-2')).toBe(false);
    // Chat models keep their shape; the others claim nothing about chat.
    expect(byId.get('openrouter/openai/gpt-6-luna')).not.toHaveProperty('architecture');
    const embed = byId.get('openrouter/cohere/embed-5-fast');
    expect(embed).not.toHaveProperty('supported_parameters');
    expect(embed.capabilities).not.toHaveProperty('features');

    const anthropic = await harness(http().get('/v1/models'))
      .set('anthropic-version', '2023-06-01')
      .expect(200);
    const ids = anthropic.body.data.map((m: { id: string }) => m.id);
    expect(ids).toContain('openrouter/openai/gpt-6-luna');
    expect(ids.filter((id: string) => /embed|rerank|whisper/.test(id))).toEqual([]);
  });

  it('never prices a per-call reranker as free', async () => {
    const res = await http()
      .get('/api/v1/routing/test-agent/available-models')
      .set('X-API-Key', TEST_API_KEY)
      .expect(200);
    const row = res.body.find(
      (m: { model_name: string }) => m.model_name === 'cohere/rerank-4-fast',
    );
    expect(row).toMatchObject({ output_modalities: ['rerank'], input_price_per_token: null });
  });

  it('calls each one by the id it is listed under', async () => {
    const last = () => calls.at(-1)!;
    for (const [id, host, model] of [
      ['openrouter/cohere/embed-5-fast', 'openrouter', 'cohere/embed-5-fast'],
      ['nvidia/nemotron-3.5-embed-1b', 'nvidia', 'nvidia/nemotron-3.5-embed-1b'],
    ]) {
      await harness(http().post('/v1/embeddings')).send({ model: id, input: 'hi' }).expect(200);
      expect(last().host).toBe(host);
      expect(last().path).toMatch(/\/v1\/embeddings$/);
      expect(JSON.parse(last().body).model).toBe(model);
    }

    await harness(http().post('/v1/rerank'))
      .send({ model: 'openrouter/cohere/rerank-4-fast', query: 'q', documents: ['a'] })
      .expect(200);
    expect(last().path).toBe('/api/v1/rerank');
    expect(JSON.parse(last().body).model).toBe('cohere/rerank-4-fast');

    const speech = await harness(http().post('/v1/audio/transcriptions'))
      .field('model', 'openrouter/openai/whisper-large-v3')
      .attach('file', Buffer.from('RIFF'), 'a.wav')
      .expect(200);
    expect(speech.body.text).toBe('hello');
    expect(last().path).toBe('/api/v1/audio/transcriptions');
    expect(last().body).toContain('openai/whisper-large-v3');
    expect(last().body).not.toContain('openrouter/openai');
  });

  it('refuses them in the chat tiers', async () => {
    await http()
      .put('/api/v1/routing/test-agent/tiers/default')
      .set('X-API-Key', TEST_API_KEY)
      .send({ model: 'cohere/embed-5-fast', provider: 'openrouter', authType: 'api_key' })
      .expect(400);
  });
});
