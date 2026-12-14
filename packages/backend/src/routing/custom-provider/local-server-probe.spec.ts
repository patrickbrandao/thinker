import { LocalProbeError, ollamaModelName, probeLocalServer } from './local-server-probe';
import type { LocalServerConfig } from '../../common/constants/local-servers';

const config = (port: number): LocalServerConfig => ({
  scheme: 'http',
  host: '192.168.1.20',
  port,
  path_prefix: '',
  request_timeout_ms: 600_000,
  probe_timeout_ms: 2_000,
});

type Routes = Record<
  string,
  { status?: number; body?: unknown } | ((init: RequestInit) => unknown)
>;

function fakeFetch(routes: Routes) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = jest.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const path = new URL(url).pathname.replace(/^\/llama/, '');
    const route = routes[`${init.method ?? 'GET'} ${path}`];
    if (!route) return new Response('not found', { status: 404 });
    const r = typeof route === 'function' ? { body: route(init) } : route;
    return new Response(JSON.stringify(r.body ?? {}), {
      status: r.status ?? 200,
      headers: { 'content-type': 'application/json' },
    });
  });
  return { fn, calls };
}

describe('probeLocalServer', () => {
  it('strips the implicit :latest tag of Ollama names', () => {
    expect(ollamaModelName('llama3.2:latest')).toBe('llama3.2');
    expect(ollamaModelName('qwen3:8b')).toBe('qwen3:8b');
  });

  it('reads Ollama version, tags, ps and show, dropping embedding models', async () => {
    const { fn, calls } = fakeFetch({
      'GET /api/version': { body: { version: '0.12.3' } },
      'GET /api/tags': {
        body: {
          models: [
            { name: 'llama3.2:latest' },
            { name: 'nomic-embed-text:latest' },
            { name: 'qwen3:8b' },
          ],
        },
      },
      'GET /api/ps': { body: { models: [{ name: 'qwen3:8b' }] } },
      'POST /api/show': (init) => {
        const model = JSON.parse(String(init.body)).model as string;
        if (model.startsWith('nomic')) return { capabilities: ['embedding'] };
        if (model.startsWith('qwen3'))
          return {
            capabilities: ['completion', 'tools', 'thinking'],
            model_info: { 'qwen3.context_length': 40960 },
          };
        return {
          capabilities: ['completion', 'vision'],
          model_info: { 'llama.context_length': 131072 },
        };
      },
    });
    const result = await probeLocalServer('ollama', config(11434), undefined, fn);
    expect(result).toEqual({
      version: '0.12.3',
      models: [
        {
          model_name: 'llama3.2',
          context_window: 131072,
          context_source: 'max',
          capabilities: ['vision'],
          unsupported: ['tools', 'reasoning'],
          loaded: false,
        },
        {
          model_name: 'qwen3:8b',
          context_window: 40960,
          context_source: 'max',
          capabilities: ['tools', 'reasoning'],
          unsupported: ['vision'],
          reasoning: { efforts: ['none', 'medium'] },
          loaded: true,
        },
      ],
    });
    expect(calls[0].url).toBe('http://192.168.1.20:11434/api/version');
    expect(calls.every((c) => c.init.redirect === 'error')).toBe(true);
    expect(calls[0].init.headers).toEqual({ 'Content-Type': 'application/json' });
  });

  it('sends the API key as a bearer token', async () => {
    const { fn, calls } = fakeFetch({ 'GET /api/tags': { body: { models: [] } } });
    await probeLocalServer('ollama', config(11434), 'tok-123', fn);
    expect(calls[0].init.headers).toMatchObject({ Authorization: 'Bearer tok-123' });
  });

  it('reads LM Studio /api/v1/models, keeping LLMs only', async () => {
    const { fn } = fakeFetch({
      'GET /api/v1/models': {
        body: {
          models: [
            {
              type: 'llm',
              key: 'google/gemma-4-26b-a4b',
              max_context_length: 262144,
              loaded_instances: [{ id: 'x', config: { context_length: 4096 } }],
              capabilities: {
                vision: true,
                trained_for_tool_use: true,
                reasoning: { allowed_options: ['off', 'on'], default: 'on' },
              },
            },
            { type: 'llm', key: 'deepseek-r1', max_context_length: 131072, loaded_instances: [] },
            { type: 'embedding', key: 'nomic', loaded_instances: [] },
            { type: 'llm', key: 'stable-diffusion-3.5-large', architecture: 'sd3' },
            { type: 'llm', key: 'laya-multilingual', architecture: 'modern-bert' },
          ],
        },
      },
    });
    const { models } = await probeLocalServer('lmstudio', config(1234), undefined, fn);
    expect(models).toEqual([
      {
        model_name: 'google/gemma-4-26b-a4b',
        aliases: ['x'],
        context_window: 4096,
        context_source: 'loaded',
        capabilities: ['tools', 'vision', 'reasoning'],
        reasoning: { efforts: ['none', 'medium'], default: 'medium' },
        loaded: true,
      },
      { model_name: 'deepseek-r1', context_window: 131072, context_source: 'max', loaded: false },
    ]);
  });

  it('lists the decision models of each runtime', async () => {
    const outputs = async (type: 'ollama' | 'lmstudio' | 'llamacpp', routes: Routes) => {
      const { models } = await probeLocalServer(type, config(1), undefined, fakeFetch(routes).fn);
      return models.map((m) => [m.model_name, m.output_modalities]);
    };
    expect(
      await outputs('lmstudio', {
        'GET /api/v1/models': {
          body: {
            models: [
              { type: 'decision', key: 'clef' },
              { type: 'embedding', key: 'nomic' },
            ],
          },
        },
      }),
    ).toEqual([['clef', ['decisions']]]);
    expect(
      await outputs('ollama', {
        'GET /api/tags': {
          body: {
            models: [
              { name: 'clef:27b', capabilities: ['decision'] },
              { name: 'granite', capabilities: ['completion', 'decision'] },
              { name: 'nomic', capabilities: ['embedding'] },
            ],
          },
        },
      }),
    ).toEqual([
      ['clef:27b', ['decisions']],
      ['granite', ['text', 'decisions']],
    ]);
    expect(
      await outputs('llamacpp', {
        'GET /v1/models': {
          body: {
            data: [
              { id: 'kev', architecture: { output_modalities: ['decisions'] } },
              { id: 'voice', architecture: { output_modalities: ['audio'] } },
            ],
          },
        },
      }),
    ).toEqual([['kev', ['decisions']]]);
  });

  it('falls back to LM Studio /api/v0/models, then to /v1/models', async () => {
    const v0 = fakeFetch({
      'GET /api/v0/models': {
        body: {
          data: [
            { id: 'qwen2-vl', type: 'vlm', state: 'loaded', max_context_length: 32768 },
            { id: 'nomic', type: 'embeddings', state: 'not-loaded' },
          ],
        },
      },
    });
    expect((await probeLocalServer('lmstudio', config(1234), undefined, v0.fn)).models).toEqual([
      {
        model_name: 'qwen2-vl',
        context_window: 32768,
        context_source: 'max',
        capabilities: ['vision'],
        loaded: true,
      },
    ]);
    const plain = fakeFetch({ 'GET /v1/models': { body: { data: [{ id: 'm1' }] } } });
    expect((await probeLocalServer('lmstudio', config(1234), undefined, plain.fn)).models).toEqual([
      { model_name: 'm1' },
    ]);
  });

  it('reads llama-server /health, /v1/models and /props for a single model', async () => {
    const { fn, calls } = fakeFetch({
      'GET /health': { body: { status: 'ok' } },
      'GET /v1/models': { body: { data: [{ id: 'gemma-3-4b', meta: { n_ctx_train: 131072 } }] } },
      'GET /props': {
        body: {
          build_info: 'b7000-abc',
          default_generation_settings: { n_ctx: 8192 },
          modalities: { vision: true },
        },
      },
    });
    const prefixed = { ...config(9931), path_prefix: '/llama' };
    expect(await probeLocalServer('llamacpp', prefixed, undefined, fn)).toEqual({
      version: 'b7000-abc',
      models: [
        {
          model_name: 'gemma-3-4b',
          context_window: 8192,
          context_source: 'loaded',
          capabilities: ['vision'],
          loaded: true,
        },
      ],
    });
    expect(calls.map((c) => c.url)).toEqual([
      'http://192.168.1.20:9931/llama/health',
      'http://192.168.1.20:9931/llama/v1/models',
      'http://192.168.1.20:9931/llama/props',
    ]);
  });

  it('reports router-mode load state per model', async () => {
    const { fn } = fakeFetch({
      'GET /v1/models': {
        body: {
          data: [
            { id: 'a', status: { value: 'loaded' } },
            {
              id: 'b',
              status: { value: 'unloaded' },
              architecture: { input_modalities: ['text', 'image'] },
            },
          ],
        },
      },
    });
    const { models } = await probeLocalServer('llamacpp', config(9931), undefined, fn);
    expect(models).toEqual([
      { model_name: 'a', context_window: undefined, capabilities: undefined, loaded: true },
      { model_name: 'b', context_window: undefined, capabilities: ['vision'], loaded: false },
    ]);
  });

  it('asks a router about running models only, never loading one', async () => {
    const { fn, calls } = fakeFetch({
      'GET /v1/models': {
        body: {
          data: [
            {
              id: 'org/a b',
              status: { value: 'loaded' },
              context_length: 262144,
              meta: { n_ctx: 8192 },
              architecture: { input_modalities: ['text'] },
            },
            { id: 'c', status: { value: 'unloaded' }, context_length: 131072 },
          ],
        },
      },
      'GET /props': {
        body: {
          chat_template: '{% if enable_thinking %}<think>{% endif %}',
          chat_template_caps: {
            supports_tools: true,
            supports_tool_calls: true,
            reasoning_effort_levels: ['low', 'high', 'xhigh'],
            reasoning_effort_rejected: ['medium'],
          },
          default_generation_settings: { params: { temperature: 0.800000011920929, top_k: 40 } },
        },
      },
    });
    const { models } = await probeLocalServer('llamacpp', config(9931), undefined, fn);
    expect(models).toEqual([
      {
        model_name: 'org/a b',
        context_window: 8192,
        context_source: 'loaded',
        capabilities: ['tools', 'reasoning'],
        unsupported: ['vision'],
        reasoning: { efforts: ['none', 'low', 'high', 'xhigh'] },
        params: { temperature: 0.8, top_k: 40 },
        loaded: true,
      },
      { model_name: 'c', context_window: 131072, context_source: 'max', loaded: false },
    ]);
    const props = calls.filter((c) => c.url.includes('/props'));
    expect(props.map((c) => c.url)).toEqual([
      'http://192.168.1.20:9931/props?model=org%2Fa%20b&autoload=false',
    ]);
  });

  describe('vLLM', () => {
    const models = (extra: object[] = []) => ({
      'GET /version': { body: { version: '0.35.0' } },
      'GET /v1/models': {
        body: {
          data: [{ id: 'Qwen/Qwen3-8B', parent: null, max_model_len: 40960 }, ...extra],
        },
      },
    });
    const openapi = (...paths: string[]) => ({
      'GET /openapi.json': { body: { paths: Object.fromEntries(paths.map((p) => [p, {}])) } },
    });
    const probe = (routes: Routes) =>
      probeLocalServer('vllm', config(8000), undefined, fakeFetch(routes).fn);

    it('lists the chat model with its window, shared by its LoRA adapters', async () => {
      const result = await probe({
        ...models([{ id: 'sql-lora', parent: 'Qwen/Qwen3-8B', max_model_len: null }]),
        ...openapi('/v1/chat/completions', '/v1/embeddings', '/v1/audio/transcriptions'),
      });
      const window = { context_window: 40960, context_source: 'loaded', loaded: true };
      expect(result).toEqual({
        version: '0.35.0',
        models: [
          { model_name: 'Qwen/Qwen3-8B', ...window },
          { model_name: 'sql-lora', ...window },
        ],
      });
    });

    it('reads the task from the registered routes', async () => {
      const output = async (...paths: string[]) =>
        (await probe({ ...models(), ...openapi(...paths) })).models.map((m) => m.output_modalities);
      expect(await output('/v1/embeddings', '/v1/rerank')).toEqual([['embeddings']]);
      expect(await output('/v1/rerank', '/classify')).toEqual([['rerank']]);
      expect(await output('/v1/audio/transcriptions')).toEqual([['transcription']]);
      // A classifier: no Thinker route reaches it.
      expect(await output('/classify')).toEqual([]);
    });

    it('falls back on the name when the API docs are off', async () => {
      const result = await probe(models([{ id: 'BAAI/bge-reranker-v2-m3' }]));
      expect(result.models.map((m) => m.output_modalities)).toEqual([undefined, ['rerank']]);
    });
  });

  describe('SearXNG', () => {
    const probe = (status: number, config_: object = { version: '2026.12.12', engines: [] }) => {
      const { fn } = fakeFetch({
        'GET /config': { body: config_ },
        'GET /search': { status, body: { error: 'No query' } },
      });
      return probeLocalServer('searxng', config(8080), undefined, fn);
    };

    it('lists the instance as one search model', async () => {
      expect(await probe(400)).toEqual({
        version: '2026.12.12',
        models: [{ model_name: 'searxng', output_modalities: ['search'], loaded: true }],
      });
    });

    it('says what to change when JSON is off, and refuses another server', async () => {
      await expect(probe(403)).rejects.toThrow('search.formats');
      await expect(probe(429)).rejects.toThrow('limiter');
      await expect(probe(400, { name: 'other' })).rejects.toThrow('not a SearXNG');
    });
  });

  describe('SGLang', () => {
    const probe = async (id: string, info?: object) => {
      const { fn, calls } = fakeFetch({
        'GET /v1/models': { body: { data: [{ id, parent: null, max_model_len: 32768 }] } },
        'GET /server_info': { body: { version: '1.0.0' } },
        ...(info ? { 'GET /model_info': { body: info } } : {}),
      });
      const result = await probeLocalServer('sglang', config(30000), 'k', fn);
      return { result, calls };
    };

    it('reads window, vision, parsers and sampling defaults of a chat model', async () => {
      const { result, calls } = await probe('Qwen/Qwen3-8B', {
        is_generation: true,
        has_image_understanding: false,
        reasoning_parser: 'qwen3',
        tool_call_parser: null,
        preferred_sampling_params: { temperature: 0.6, repetition_penalty: 1.05 },
      });
      expect(result).toEqual({
        version: '1.0.0',
        models: [
          {
            model_name: 'Qwen/Qwen3-8B',
            context_window: 32768,
            context_source: 'loaded',
            capabilities: ['reasoning'],
            unsupported: ['vision'],
            params: { temperature: 0.6, repetition_penalty: 1.05 },
            loaded: true,
          },
        ],
      });
      // `/health` runs a generation by default.
      expect(calls.some((c) => c.url.endsWith('/health'))).toBe(false);
    });

    it('tells embeddings, rerankers, speech and reward models apart', async () => {
      const output = async (id: string, info?: object) =>
        (await probe(id, info)).result.models.map((m) => m.output_modalities);
      const encoder = (arch: string) => ({ is_generation: false, architectures: [arch] });
      expect(await output('e5', encoder('MistralModel'))).toEqual([['embeddings']]);
      expect(await output('bge', encoder('XLMRobertaForSequenceClassification'))).toEqual([
        ['rerank'],
      ]);
      expect(await output('rm', encoder('LlamaForRewardModel'))).toEqual([]);
      expect(await output('Qwen/Qwen3-Reranker-4B', { is_generation: true })).toEqual([['rerank']]);
      expect(
        await output('w', {
          is_generation: true,
          architectures: ['WhisperForConditionalGeneration'],
        }),
      ).toEqual([['transcription']]);
      expect(await output('nomic-embed-text')).toEqual([['embeddings']]);
    });
  });

  it('lists a generic server with the window under any of its usual names', async () => {
    const { fn } = fakeFetch({
      'GET /v1/models': {
        body: {
          data: [
            { id: 'a', context_length: 8192 },
            { id: 'b', meta: { n_ctx: 4096 } },
            { id: 'c' },
            { id: 'bge-embed' },
            { id: '' },
          ],
        },
      },
    });
    const { models } = await probeLocalServer('generic', config(8080), undefined, fn);
    expect(models).toEqual([
      { model_name: 'a', context_window: 8192, context_source: 'loaded' },
      { model_name: 'b', context_window: 4096, context_source: 'loaded' },
      { model_name: 'c' },
      { model_name: 'bge-embed', output_modalities: ['embeddings'] },
    ]);
  });

  it('turns an auth failure into a readable error without the key', async () => {
    const { fn } = fakeFetch({ 'GET /v1/models': { status: 401, body: {} } });
    const err = await probeLocalServer('llamacpp', config(9931), 'secret-key', fn).catch((e) => e);
    expect(err).toBeInstanceOf(LocalProbeError);
    expect(err.message).toContain('HTTP 401');
    expect(err.message).not.toContain('secret-key');
  });

  it('reports a refused connection', async () => {
    const fn = jest.fn(async () => {
      throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    });
    await expect(probeLocalServer('ollama', config(11434), undefined, fn)).rejects.toThrow(
      'No server is listening on http://192.168.1.20:11434/api/tags.\nStart it with `ollama serve`',
    );
    await expect(probeLocalServer('lmstudio', config(1235), undefined, fn)).rejects.toThrow(
      'Start it with `lms server start --port 1235`',
    );
  });
});
