import express from 'express';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { crc32 } from 'node:zlib';
import { UNKNOWN_FACTS } from '../proxy/model-list-facts';
import { ollamaCapabilities, showModel } from './ollama';
import type { Json, ListedModel } from './protocol';
import {
  createProtocolRequestMiddleware,
  createProtocolRouteMiddleware,
  nativeModelListing,
  resolveProtocol,
} from './protocol-middleware';

/** What the `/v1` route behind the translation received, and how it answers. */
let seen: { path: string; url: string; body: Json; headers: Json };
let answer: (res: express.Response) => void;

const MODELS: ListedModel[] = [
  {
    entry: { id: 'auto', owned_by: 'thinker', context_length: 100_000 },
    displayName: 'auto',
    facts: { ...UNKNOWN_FACTS },
  },
  {
    entry: { id: 'openai/gpt-x', owned_by: 'openai', context_length: 200_000 },
    displayName: 'GPT X',
    facts: {
      ...UNKNOWN_FACTS,
      imageInput: true,
      tools: true,
      reasoning: true,
      efforts: ['low', 'high'],
    },
  },
  {
    entry: {
      id: 'embed-1',
      owned_by: 'cohere',
      architecture: { output_modalities: ['embeddings'] },
    },
    displayName: 'Embed',
    facts: { ...UNKNOWN_FACTS, tools: false },
    notChat: true,
  },
];

let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.use(createProtocolRouteMiddleware());
  app.use('/v1', express.json());
  app.use(createProtocolRequestMiddleware());
  app.use((req, res) => {
    seen = {
      path: req.path,
      url: req.originalUrl,
      body: req.body as Json,
      headers: { ...req.headers },
    };
    const listing = nativeModelListing(req);
    if (listing && req.method === 'GET') {
      try {
        res.json(listing(MODELS));
      } catch (err) {
        res.status(404).json({ error: { message: (err as Error).message } });
      }
      return;
    }
    answer(res);
  });
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise((resolve) => server.close(resolve)));

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(`${base}${path}`, { method: 'POST', body: JSON.stringify(body), headers });

const completion =
  (message: Json, finish = 'stop') =>
  (res: express.Response) =>
    void res.json({
      id: 'c1',
      model: 'served',
      choices: [{ index: 0, message: { role: 'assistant', ...message }, finish_reason: finish }],
      usage: {
        prompt_tokens: 10,
        completion_tokens: 7,
        prompt_tokens_details: { cached_tokens: 4 },
        completion_tokens_details: { reasoning_tokens: 3 },
      },
    });

/** Chunks cut at odd places, as a socket would. */
const stream = (events: unknown[]) => (res: express.Response) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.flushHeaders();
  const wire = `: ping\n\n${events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('')}data: [DONE]\n\n`;
  const bytes = Buffer.from(wire);
  for (let i = 0; i < bytes.length; i += 17) res.write(bytes.subarray(i, i + 17));
  res.end();
};
const chunk = (delta: Json, finish: string | null = null) => ({
  id: 'c1',
  model: 'served',
  choices: [{ index: 0, delta, finish_reason: finish }],
});
const USAGE = { id: 'c1', choices: [], usage: { prompt_tokens: 10, completion_tokens: 7 } };

/** Thinking, text in two pieces (one multi-byte), then a call with split arguments. */
const TOOL_STREAM = [
  chunk({ role: 'assistant', reasoning_content: 'hmm' }),
  chunk({ content: 'Olá' }),
  chunk({ content: ' você' }),
  chunk({
    tool_calls: [
      {
        index: 0,
        id: 'call_9',
        thought_signature: 'sig',
        function: { name: 'ls', arguments: '{"dir":' },
      },
    ],
  }),
  chunk({ tool_calls: [{ index: 0, function: { arguments: '"/tmp"}' } }] }),
  chunk({}, 'tool_calls'),
  USAGE,
];
const FAILED_STREAM = [chunk({ content: 'par' }), { error: { message: 'upstream died' } }];

const sseEvents = (wire: string): Json[] =>
  wire
    .split('\n\n')
    .map((event) => event.split('\n').find((line) => line.startsWith('data: ')))
    .filter((line): line is string => !!line && line !== 'data: [DONE]')
    .map((line) => JSON.parse(line.slice(6)) as Json);
const lines = (wire: string): Json[] =>
  wire
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Json);

/** Decodes AWS frames, checking both checksums. */
function frames(wire: Buffer): { headers: Record<string, string>; payload: Json }[] {
  const out = [];
  for (let at = 0; at < wire.length;) {
    const total = wire.readUInt32BE(at);
    const headersLength = wire.readUInt32BE(at + 4);
    const message = wire.subarray(at, at + total);
    expect(message.readUInt32BE(8)).toBe(crc32(message.subarray(0, 8)));
    expect(message.readUInt32BE(total - 4)).toBe(crc32(message.subarray(0, total - 4)));
    const headers: Record<string, string> = {};
    for (let h = 12; h < 12 + headersLength;) {
      const nameEnd = h + 1 + message[h]!;
      const valueEnd = nameEnd + 3 + message.readUInt16BE(nameEnd + 1);
      headers[message.toString('utf8', h + 1, nameEnd)] = message.toString(
        'utf8',
        nameEnd + 3,
        valueEnd,
      );
      h = valueEnd;
    }
    out.push({
      headers,
      payload: JSON.parse(message.toString('utf8', 12 + headersLength, total - 4)) as Json,
    });
    at += total;
  }
  return out;
}

describe('route matching', () => {
  const resolve = (method: string, pathname: string, headers = {}) => {
    const { call, pathname: path } = resolveProtocol({ method, pathname, headers });
    return call?.path ?? path;
  };

  it('reaches the routes of every protocol, bare or under a client prefix', () => {
    expect(resolve('POST', '/v1beta/models/qwen3:8b:generateContent')).toBe('/v1/chat/completions');
    expect(resolve('POST', '/v1/models/a/b:embedContent')).toBe('/v1/embeddings');
    expect(resolve('POST', '/gemini/v1beta/models/x:countTokens')).toBe(
      '/v1/messages/count_tokens',
    );
    expect(resolve('POST', '/ollama/api/chat')).toBe('/v1/chat/completions');
    expect(resolve('POST', '/model/a%2Fb/converse')).toBe('/v1/chat/completions');
    expect(
      resolve(
        'POST',
        '/v1/projects/p/locations/l/publishers/anthropic/models/c@1:streamRawPredict',
      ),
    ).toBe('/v1/messages');
    expect(resolve('POST', '/anthropic/v1/messages')).toBe('/v1/messages');
    expect(resolve('POST', '/cohere/v2/rerank')).toBe('/v2/rerank');
  });

  it('answers the telemetry of Antigravity without running a request', async () => {
    const res = await post('/v1beta:reportMetrics', { anything: 1 });
    expect([res.status, await res.json()]).toEqual([200, {}]);
  });

  it('leaves the /v1 routes and the dashboard alone', () => {
    expect(resolveProtocol({ method: 'GET', pathname: '/v1/models', headers: {} }).call).toBeNull();
    expect(resolve('GET', '/v1/models/gpt:x')).toBe('/v1/models/gpt:x');
    expect(resolve('GET', '/ollama/api/auth/session')).toBe('/ollama/api/auth/session');
    expect(resolve('GET', '/api/v1/models')).toBe('/api/v1/models');
    expect(resolve('GET', '/api/v1/models', { authorization: 'Bearer session' })).toBe(
      '/api/v1/models',
    );
    const key = { authorization: 'Bearer thk_abc' };
    expect(resolve('GET', '/api/v1/models', key)).toBe('/v1/models');
    expect(resolve('GET', '/api/v1/models', { ...key, 'user-agent': 'nod' })).toBe(
      '/api/v1/models',
    );
    expect(resolve('POST', '/api/v1/models', key)).toBe('/api/v1/models');
    expect(resolve('GET', '/api/v1/agents', key)).toBe('/api/v1/agents');
  });

  it('takes ?key= out of the URLs on Google paths only', async () => {
    answer = completion({ content: 'ok' });
    await post('/v1beta/models/m:generateContent?key=thk_secret&alt=json', { contents: [] });
    expect(seen.url).toBe('/v1beta/models/m:generateContent?alt=json');
    expect(seen.headers['x-goog-api-key']).toBe('thk_secret');

    await post(
      '/v1beta/models/m:generateContent?key=thk_one',
      { contents: [] },
      { 'x-goog-api-key': 'thk_two' },
    );
    expect(seen.headers).toMatchObject({ 'x-goog-api-key': 'thk_two', 'x-api-key': 'thk_one' });

    await post('/v1/chat/completions?key=kept', {});
    expect(seen.url).toBe('/v1/chat/completions?key=kept');
  });
});

describe('Gemini', () => {
  const request = {
    systemInstruction: { parts: [{ text: 'sys' }] },
    contents: [
      {
        role: 'user',
        parts: [{ text: 'look' }, { inlineData: { mimeType: 'image/png', data: 'AA' } }],
      },
      {
        role: 'model',
        parts: [
          { text: 'plan', thought: true },
          { functionCall: { name: 'ls', args: { dir: '/' } }, thoughtSignature: 'sig' },
          { functionCall: { name: 'ls', args: { dir: '/tmp' } } },
        ],
      },
      {
        role: 'user',
        parts: [
          { functionResponse: { name: 'ls', response: { output: 'a' } } },
          { functionResponse: { name: 'ls', response: { error: 'denied' } } },
          { text: 'go on' },
        ],
      },
    ],
    tools: [
      {
        functionDeclarations: [
          {
            name: 'ls',
            parameters: { type: 'OBJECT', properties: { dir: { type: 'STRING', nullable: true } } },
          },
        ],
      },
      { googleSearch: {} },
    ],
    toolConfig: { functionCallingConfig: { mode: 'ANY' } },
    generationConfig: {
      topK: 64,
      topP: 0.9,
      maxOutputTokens: 100,
      responseMimeType: 'application/json',
      responseSchema: { type: 'OBJECT', propertyOrdering: ['a'] },
      thinkingConfig: { thinkingBudget: 1024, includeThoughts: true },
    },
  };

  it('translates a request with tools, results, media and a schema', async () => {
    answer = completion({ content: 'ok' });
    await post('/v1beta/models/m:generateContent', request);
    const { messages, ...params } = seen.body;
    expect(messages).toEqual([
      { role: 'system', content: 'sys' },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'look' },
          { type: 'image_url', image_url: { url: 'data:image/png;base64,AA' } },
        ],
      },
      {
        role: 'assistant',
        content: null,
        reasoning_content: 'plan',
        tool_calls: [
          {
            id: 'call_0',
            type: 'function',
            function: { name: 'ls', arguments: '{"dir":"/"}' },
            thought_signature: 'sig',
          },
          { id: 'call_1', type: 'function', function: { name: 'ls', arguments: '{"dir":"/tmp"}' } },
        ],
      },
      { role: 'tool', tool_call_id: 'call_0', content: 'a' },
      { role: 'tool', tool_call_id: 'call_1', content: '[tool error] denied' },
      { role: 'user', content: 'go on' },
    ]);
    expect(params).toEqual({
      model: 'm',
      top_p: 0.9,
      max_tokens: 100,
      reasoning_effort: 'low',
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'response', schema: { type: 'object' } },
      },
      tools: [
        {
          type: 'function',
          function: {
            name: 'ls',
            parameters: { type: 'object', properties: { dir: { type: ['string', 'null'] } } },
          },
        },
      ],
      tool_choice: 'required',
    });
  });

  it('answers JSON with thoughts, calls and Gemini token counts', async () => {
    answer = completion(
      {
        content: 'hi',
        reasoning_content: 'hmm',
        tool_calls: [
          { id: 'x', thought_signature: 's', function: { name: 'ls', arguments: '{"a":1}' } },
        ],
      },
      'tool_calls',
    );
    const res = await post('/v1beta/models/m:generateContent', request);
    expect(await res.json()).toEqual({
      candidates: [
        {
          content: {
            role: 'model',
            parts: [
              { text: 'hmm', thought: true },
              { text: 'hi' },
              { functionCall: { id: 'x', name: 'ls', args: { a: 1 } }, thoughtSignature: 's' },
            ],
          },
          finishReason: 'STOP',
          index: 0,
        },
      ],
      usageMetadata: {
        promptTokenCount: 10,
        candidatesTokenCount: 4,
        totalTokenCount: 17,
        thoughtsTokenCount: 3,
        cachedContentTokenCount: 4,
      },
      modelVersion: 'served',
      responseId: 'c1',
    });
  });

  it('streams as SSE and as a JSON array', async () => {
    answer = stream(TOOL_STREAM);
    const sse = await post('/v1beta/models/m:streamGenerateContent?alt=sse', { contents: [] });
    expect(sse.headers.get('content-type')).toBe('text/event-stream');
    const events = sseEvents(await sse.text());
    const array = await post('/v1beta/models/m:streamGenerateContent', { contents: [] });
    expect(array.headers.get('content-type')).toContain('application/json');
    const items = (await array.json()) as Json[];
    for (const got of [events, items]) {
      const candidates = got.map((e) => (e.candidates as Json[])[0]!);
      // Thoughts were not asked for.
      expect(candidates.map((c) => (c.content as Json).parts)).toEqual([
        [{ text: 'Olá' }],
        [{ text: ' você' }],
        [
          {
            functionCall: { id: 'call_9', name: 'ls', args: { dir: '/tmp' } },
            thoughtSignature: 'sig',
          },
        ],
      ]);
      expect(candidates.map((c) => c.finishReason)).toEqual([undefined, undefined, 'STOP']);
      expect(got[2]!.usageMetadata).toMatchObject({ promptTokenCount: 10, totalTokenCount: 17 });
    }
    expect(seen.body).toMatchObject({ stream: true, stream_options: { include_usage: true } });
  });

  it('reports errors in the Google envelope, before and inside a stream', async () => {
    answer = (res) => void res.status(429).json({ error: { message: 'slow down' } });
    const res = await post('/v1beta/models/m:streamGenerateContent?alt=sse', { contents: [] });
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({
      error: { code: 429, message: 'slow down', status: 'RESOURCE_EXHAUSTED' },
    });

    answer = stream(FAILED_STREAM);
    const array = await post('/v1beta/models/m:streamGenerateContent', { contents: [] });
    expect((await array.json())[1]).toMatchObject({ error: { message: 'upstream died' } });

    const video = { parts: [{ inlineData: { mimeType: 'video/mp4', data: 'AA' } }] };
    const refused = await post('/v1beta/models/m:generateContent', { contents: [video] });
    expect(refused.status).toBe(400);
    expect((await refused.json()).error.status).toBe('INVALID_ARGUMENT');
  });

  it('counts tokens, embeds and lists models', async () => {
    answer = (res) => void res.json({ input_tokens: 42 });
    const counted = await post('/v1beta/models/m:countTokens', {
      generateContentRequest: { contents: request.contents },
    });
    expect(await counted.json()).toEqual({ totalTokens: 42 });

    answer = (res) => void res.json({ data: [{ embedding: [1] }, { embedding: [2] }] });
    const content = { parts: [{ text: 'a' }] };
    const batch = await post('/v1beta/models/e:batchEmbedContents', {
      requests: [{ content, outputDimensionality: 8, taskType: 'RETRIEVAL_QUERY' }, { content }],
    });
    expect(await batch.json()).toEqual({ embeddings: [{ values: [1] }, { values: [2] }] });
    expect(seen.body).toEqual({
      model: 'e',
      input: ['a', 'a'],
      dimensions: 8,
      task_type: 'RETRIEVAL_QUERY',
    });

    const list = await (await fetch(`${base}/v1beta/models`)).json();
    expect(list.models.map((m: Json) => m.name)).toEqual([
      'models/auto',
      'models/openai/gpt-x',
      'models/embed-1',
    ]);
    const one = await (await fetch(`${base}/v1beta/models/openai/gpt-x`)).json();
    expect(one).toMatchObject({ inputTokenLimit: 200_000, thinking: true });
    const missing = await fetch(`${base}/v1beta/models/nope`);
    expect(missing.status).toBe(404);
    expect((await missing.json()).error.status).toBe('NOT_FOUND');
  });
});

describe('Ollama', () => {
  it('translates chat and streams NDJSON by default', async () => {
    answer = stream(TOOL_STREAM);
    const res = await post('/api/chat', {
      model: 'm',
      think: 'high',
      format: { type: 'object' },
      options: { num_predict: 50, num_ctx: 4096, temperature: 0 },
      messages: [
        { role: 'user', content: 'see', images: ['iVBORw0'] },
        {
          role: 'assistant',
          content: '',
          tool_calls: [{ function: { name: 'ls', arguments: { a: 1 } } }],
        },
        { role: 'tool', tool_name: 'ls', content: 'out' },
      ],
    });
    expect(seen.body).toEqual({
      model: 'm',
      stream: true,
      stream_options: { include_usage: true },
      max_tokens: 50,
      temperature: 0,
      reasoning_effort: 'high',
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'response', schema: { type: 'object' } },
      },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'see' },
            { type: 'image_url', image_url: { url: 'data:image/png;base64,iVBORw0' } },
          ],
        },
        {
          role: 'assistant',
          content: null,
          tool_calls: [
            { id: 'call_0', type: 'function', function: { name: 'ls', arguments: '{"a":1}' } },
          ],
        },
        { role: 'tool', tool_call_id: 'call_0', content: 'out' },
      ],
    });
    expect(res.headers.get('content-type')).toBe('application/x-ndjson');
    const got = lines(await res.text());
    expect(got.map((l) => l.message)).toEqual([
      { role: 'assistant', content: '', thinking: 'hmm' },
      { role: 'assistant', content: 'Olá' },
      { role: 'assistant', content: ' você' },
      {
        role: 'assistant',
        content: '',
        tool_calls: [
          { id: 'call_9', function: { index: 0, name: 'ls', arguments: { dir: '/tmp' } } },
        ],
      },
      { role: 'assistant', content: '' },
    ]);
    expect(got.at(-1)).toMatchObject({
      done: true,
      done_reason: 'stop',
      prompt_eval_count: 10,
      eval_count: 7,
    });
  });

  it('answers whole, generates, completes a suffix and embeds', async () => {
    answer = completion({ content: 'hi', reasoning_content: 'hmm' }, 'length');
    const whole = await post('/api/generate', {
      model: 'm',
      prompt: 'p',
      system: 's',
      stream: false,
      think: false,
    });
    const body = await whole.json();
    expect(body).toMatchObject({ response: 'hi', done: true, done_reason: 'length' });
    expect(body.thinking).toBeUndefined();
    expect(seen.body.reasoning_effort).toBe('none');

    answer = (res) => void res.json({ choices: [{ text: 'mid', finish_reason: 'stop' }] });
    const fim = await post('/api/generate', {
      model: 'm',
      prompt: 'a',
      suffix: 'b',
      stream: false,
    });
    expect(seen).toMatchObject({ path: '/v1/completions', body: { prompt: 'a', suffix: 'b' } });
    expect((await fim.json()).response).toBe('mid');

    answer = (res) => void res.json({ data: [{ embedding: [1, 2] }], usage: { prompt_tokens: 3 } });
    const embed = await post('/api/embed', { model: 'e', input: 'x' });
    expect(await embed.json()).toMatchObject({ embeddings: [[1, 2]], prompt_eval_count: 3 });
  });

  it('answers a load request itself and errors as {"error"}', async () => {
    const load = await post('/api/chat', { model: 'm', messages: [] });
    expect(await load.json()).toMatchObject({ done: true, done_reason: 'load' });

    answer = (res) => void res.status(401).json({ error: { message: 'bad key' } });
    const res = await post('/api/chat', { model: 'm', messages: [{ role: 'user', content: 'x' }] });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'bad key' });

    answer = stream(FAILED_STREAM);
    const broken = await post('/api/generate', { model: 'm', prompt: 'x' });
    expect(lines(await broken.text()).at(-1)).toEqual({ error: 'upstream died' });
  });

  it('tells the truth about capabilities', async () => {
    expect(MODELS.map(ollamaCapabilities)).toEqual([
      ['completion', 'tools'],
      ['completion', 'tools', 'vision', 'thinking'],
      ['embedding'],
    ]);
    const shown = await post('/api/show', { model: 'openai/gpt-x:latest' });
    expect(await shown.json()).toMatchObject({
      capabilities: ['completion', 'tools', 'vision', 'thinking'],
      thinking: { values: ['low', 'high'] },
      model_info: { 'thinker.context_length': 200_000 },
    });
    expect(() => showModel('nope')(MODELS)).toThrow("model 'nope' not found");

    const tags = await (await fetch(`${base}/api/tags`)).json();
    expect(tags.models.map((m: Json) => m.name)).toEqual(['auto', 'openai/gpt-x', 'embed-1']);
    expect(await (await fetch(`${base}/api/version`)).json()).toEqual({
      version: expect.stringMatching(/^\d+\.\d+\.\d+$/),
    });
    const lmStudio = await fetch(`${base}/api/v1/models`, {
      headers: { authorization: 'Bearer thk_x' },
    });
    expect((await lmStudio.json()).models[1]).toMatchObject({
      type: 'llm',
      key: 'openai/gpt-x',
      max_context_length: 200_000,
      capabilities: { vision: true, trained_for_tool_use: true },
    });
  });
});

describe('Cohere v2', () => {
  it('round-trips a tool call and grounds the answer on documents', async () => {
    answer = completion(
      {
        content: 'hi',
        reasoning_content: 'hmm',
        tool_calls: [{ id: 'x', type: 'function', function: { name: 'ls', arguments: '{}' } }],
      },
      'tool_calls',
    );
    const res = await post('/v2/chat', {
      model: 'm',
      p: 0.5,
      stop_sequences: ['END'],
      documents: [{ id: 'd1', data: { title: 't' } }],
      thinking: { type: 'disabled' },
      messages: [
        { role: 'user', content: 'q' },
        {
          role: 'assistant',
          tool_plan: 'I will list',
          tool_calls: [{ id: 'x', type: 'function', function: { name: 'ls', arguments: '{}' } }],
        },
        {
          role: 'tool',
          tool_call_id: 'x',
          content: [{ type: 'document', document: { data: { out: 'a' } } }],
        },
      ],
    });
    expect(seen.body).toMatchObject({ top_p: 0.5, stop: ['END'], reasoning_effort: 'none' });
    expect((seen.body.messages as Json[])[0]!.content).toContain('<document id="d1">');
    expect((seen.body.messages as Json[]).slice(2)).toMatchObject([
      { role: 'assistant', content: 'I will list', tool_calls: [{ id: 'x' }] },
      { role: 'tool', tool_call_id: 'x', content: '{"out":"a"}' },
    ]);
    expect(await res.json()).toMatchObject({
      message: {
        content: [
          { type: 'thinking', thinking: 'hmm' },
          { type: 'text', text: 'hi' },
        ],
        tool_calls: [{ id: 'x', function: { name: 'ls' } }],
      },
      finish_reason: 'TOOL_CALL',
      usage: { tokens: { input_tokens: 10, output_tokens: 7 } },
    });
  });

  it('streams typed events', async () => {
    answer = stream(TOOL_STREAM);
    const res = await post('/v2/chat', { model: 'm', stream: true, messages: [] });
    const wire = await res.text();
    const events = sseEvents(wire);
    expect(events.map((e) => [e.type, e.index])).toEqual([
      ['message-start', undefined],
      ['content-start', 0],
      ['content-delta', 0],
      ['content-end', 0],
      ['content-start', 1],
      ['content-delta', 1],
      ['content-delta', 1],
      ['content-end', 1],
      ['tool-call-start', 0],
      ['tool-call-delta', 0],
      ['tool-call-delta', 0],
      ['tool-call-end', 0],
      ['message-end', undefined],
    ]);
    expect(events.at(-1)!.delta).toMatchObject({ finish_reason: 'TOOL_CALL' });
    expect(wire).toContain('event: message-start\n');
    expect(wire.endsWith('data: [DONE]\n\n')).toBe(true);
  });

  it('embeds and refuses encodings it cannot produce', async () => {
    answer = (res) => void res.json({ data: [{ embedding: [0.5] }], usage: { prompt_tokens: 2 } });
    const body = { model: 'e', texts: ['a'], input_type: 'search_query' };
    const res = await post('/v2/embed', { ...body, embedding_types: ['float', 'base64'] });
    expect(await res.json()).toMatchObject({
      embeddings: { float: [[0.5]], base64: ['AAAAPw=='] },
      meta: { billed_units: { input_tokens: 2 } },
    });
    const refused = await post('/v2/embed', { ...body, embedding_types: ['int8'] });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ message: expect.stringContaining('int8') });
  });
});

describe('ElevenLabs and Mistral', () => {
  it('maps speech and relays the audio untouched', async () => {
    const audio = Buffer.from([0xff, 0xfb, 0x00, 0x80]);
    answer = (res) => void res.type('audio/mpeg').send(audio);
    const res = await post('/v1/text-to-speech/v%201/stream?output_format=mp3_22050_32', {
      text: 'oi',
      voice_settings: { speed: 1.1, stability: 0.5 },
    });
    expect(Buffer.from(await res.arrayBuffer())).toEqual(audio);
    expect(seen).toMatchObject({ path: '/v1/audio/speech' });
    expect(seen.body).toEqual({
      model: 'eleven_multilingual_v2',
      input: 'oi',
      voice: 'v 1',
      response_format: 'mp3',
      speed: 1.1,
    });
    const refused = await post('/v1/text-to-speech/v?output_format=pcm_16000', { text: 'oi' });
    expect(refused.status).toBe(400);
    expect((await refused.json()).detail.message).toContain('pcm_16000');
  });

  it('gives fill-in-the-middle its chat shape back', async () => {
    answer = (res) => void res.json({ id: 'f', choices: [{ index: 0, text: 'mid' }] });
    const res = await post('/v1/fim/completions', { model: 'm', prompt: 'a', random_seed: 3 });
    expect(seen.body).toEqual({ model: 'm', prompt: 'a', seed: 3 });
    expect((await res.json()).choices[0].message.content).toBe('mid');

    answer = stream([{ id: 'f', choices: [{ index: 0, text: 'mi' }] }]);
    const streamed = await (
      await post('/v1/fim/completions', { model: 'm', prompt: 'a', stream: true })
    ).text();
    expect(sseEvents(streamed)[0]!.choices).toEqual([{ index: 0, delta: { content: 'mi' } }]);
    expect(streamed.endsWith('data: [DONE]\n\n')).toBe(true);
  });
});

describe('Bedrock', () => {
  it('translates Converse both ways', async () => {
    answer = completion(
      { content: 'hi', tool_calls: [{ id: 'x', function: { name: 'ls', arguments: '{"a":1}' } }] },
      'tool_calls',
    );
    const res = await post('/model/us.anthropic.claude-x%3A0/converse', {
      system: [{ text: 'sys' }, { cachePoint: { type: 'default' } }],
      messages: [
        { role: 'user', content: [{ image: { format: 'png', source: { bytes: 'AA' } } }] },
        {
          role: 'assistant',
          content: [{ toolUse: { toolUseId: 't', name: 'ls', input: { a: 1 } } }],
        },
        {
          role: 'user',
          content: [
            { toolResult: { toolUseId: 't', status: 'error', content: [{ text: 'bad' }] } },
          ],
        },
      ],
      inferenceConfig: { maxTokens: 9 },
      toolConfig: {
        tools: [{ toolSpec: { name: 'ls', inputSchema: { json: { type: 'object' } } } }],
        toolChoice: { tool: { name: 'ls' } },
      },
      additionalModelRequestFields: { thinking: { type: 'enabled', budget_tokens: 8000 } },
    });
    expect(seen.body).toMatchObject({
      model: 'us.anthropic.claude-x:0',
      max_tokens: 9,
      reasoning_effort: 'medium',
      tool_choice: { type: 'function', function: { name: 'ls' } },
      messages: [
        { role: 'system', content: 'sys' },
        { role: 'user' },
        { role: 'assistant', tool_calls: [{ id: 't' }] },
        { role: 'tool', tool_call_id: 't', content: '[tool error] bad' },
      ],
    });
    expect(await res.json()).toMatchObject({
      output: {
        message: {
          role: 'assistant',
          content: [{ text: 'hi' }, { toolUse: { toolUseId: 'x', name: 'ls', input: { a: 1 } } }],
        },
      },
      stopReason: 'tool_use',
      usage: { inputTokens: 6, cacheReadInputTokens: 4, outputTokens: 7, totalTokens: 17 },
    });
  });

  it('frames converse-stream as AWS events', async () => {
    answer = stream(TOOL_STREAM);
    const res = await post('/model/m/converse-stream', { messages: [] });
    expect(res.headers.get('content-type')).toBe('application/vnd.amazon.eventstream');
    const got = frames(Buffer.from(await res.arrayBuffer()));
    expect(got.map((f) => [f.headers[':event-type'], f.payload.contentBlockIndex])).toEqual([
      ['messageStart', undefined],
      ['contentBlockDelta', 0],
      ['contentBlockStop', 0],
      ['contentBlockDelta', 1],
      ['contentBlockDelta', 1],
      ['contentBlockStop', 1],
      ['contentBlockStart', 2],
      ['contentBlockDelta', 2],
      ['contentBlockDelta', 2],
      ['contentBlockStop', 2],
      ['messageStop', undefined],
      ['metadata', undefined],
    ]);
    expect(got.at(-2)!.payload).toEqual({ stopReason: 'tool_use' });

    answer = stream(FAILED_STREAM);
    const broken = await post('/model/m/converse-stream', { messages: [] });
    expect(frames(Buffer.from(await broken.arrayBuffer())).at(-1)).toEqual({
      headers: {
        ':message-type': 'exception',
        ':exception-type': 'modelStreamErrorException',
        ':content-type': 'application/json',
      },
      payload: { message: 'upstream died' },
    });
  });

  it('invokes Claude bodies, streams them in chunks and refuses others', async () => {
    const events = [
      { type: 'message_start', message: { id: 'm' } },
      { type: 'ping' },
      { type: 'message_stop' },
    ];
    answer = stream(events);
    const body = {
      anthropic_version: 'bedrock-2023-05-31',
      anthropic_beta: ['a', 'b'],
      max_tokens: 5,
      messages: [{ role: 'user', content: 'x' }],
    };
    const res = await post('/model/claude/invoke-with-response-stream', body);
    expect(seen).toMatchObject({ path: '/v1/messages', headers: { 'anthropic-beta': 'a,b' } });
    expect(seen.body).toEqual({
      model: 'claude',
      max_tokens: 5,
      stream: true,
      messages: body.messages,
    });
    const got = frames(Buffer.from(await res.arrayBuffer())).map(
      (f) => JSON.parse(Buffer.from(f.payload.bytes as string, 'base64').toString()) as Json,
    );
    expect(got).toEqual([events[0], events[2]]);

    const titan = await post('/model/titan/invoke', { inputText: 'x' });
    expect(titan.status).toBe(400);
    expect(titan.headers.get('x-amzn-errortype')).toBe('ValidationException');
  });
});

describe('Vertex', () => {
  const root = '/v1/projects/p/locations/l/publishers';

  it('serves Claude and Gemini bodies from their publisher paths', async () => {
    const message = { type: 'message', content: [{ type: 'text', text: 'hi' }] };
    answer = (res) => void res.json(message);
    const claude = await post(`${root}/anthropic/models/claude-x@20260101:rawPredict`, {
      anthropic_version: 'vertex-2023-10-16',
      messages: [],
    });
    expect(seen).toMatchObject({ path: '/v1/messages', body: { model: 'claude-x-20260101' } });
    expect(await claude.json()).toEqual(message);

    answer = completion({ content: 'ok' });
    const gemini = await post(`${root}/google/models/g:generateContent`, { contents: [] });
    expect((await gemini.json()).candidates[0].finishReason).toBe('STOP');
  });

  it("turns Thinker's chat-shaped notices into Messages", async () => {
    answer = stream([chunk({ content: 'no route' }, 'stop')]);
    const res = await post(`${root}/anthropic/models/c:streamRawPredict`, { messages: [] });
    expect(sseEvents(await res.text()).map((e) => e.type)).toEqual([
      'message_start',
      'content_block_start',
      'content_block_delta',
      'content_block_stop',
      'message_delta',
      'message_stop',
    ]);
    answer = (res) => void res.status(404).json({ error: { message: 'gone' } });
    const missing = await post(`${root}/anthropic/models/c:rawPredict`, { messages: [] });
    expect(await missing.json()).toEqual({
      type: 'error',
      error: { type: 'not_found_error', message: 'gone' },
    });
  });
});
