// Pinned fetch goes through the mocked global fetch here; its own behavior is covered by ssrf-safe-fetch.spec.ts.
jest.mock('../../common/utils/ssrf-safe-fetch', () => ({
  ssrfSafeFetch: jest.fn((url: string, init?: RequestInit) => globalThis.fetch(url, init)),
}));
import {
  chatCompletionsResponseToMessages,
  createMessagesStreamTransformer,
  messagesToChatCompletionsRequest,
} from './anthropic-messages-adapter';
import { createAnthropicStreamTransformer, fromAnthropicResponse } from './anthropic-adapter';
import {
  collectChatGptSseResponse,
  createChatGptStreamTransformer,
  fromResponsesResponse,
  toResponsesRequest,
} from './chatgpt-adapter';
import { convertTools } from './chatgpt-helpers';
import { ProviderClient } from './provider-client';
import { sanitizeOpenAiBody } from './provider-client-converters';
import { handleNonStreamResponse } from './proxy-response-handler';
import { toChatCompletionsRequest, toNativeResponsesRequest } from './responses-adapter';
import { ThinkingBlockCache } from './thinking-block-cache';

type Json = Record<string, unknown>;

const mockFetch = jest.fn();
(globalThis as unknown as { fetch: typeof fetch }).fetch = mockFetch;

function sentBody(): Json {
  return JSON.parse(mockFetch.mock.calls[0][1].body as string) as Json;
}

function sseEvents(text: string | null): Json[] {
  return (text ?? '')
    .split('\n')
    .filter((line) => line.startsWith('data: ') && line !== 'data: [DONE]')
    .map((line) => JSON.parse(line.slice(6)) as Json);
}

function responsesEvent(type: string, data: Json): string {
  return `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}`;
}

describe('Messages to Chat: output_config.effort as reasoning_effort (#592)', () => {
  let client: ProviderClient;
  const messagesBody = (effort: string): Json => ({
    model: 'm',
    max_tokens: 64,
    messages: [{ role: 'user', content: 'hi' }],
    output_config: { effort },
  });

  async function forwardMessages(provider: string, model: string, body: Json, chat?: Json) {
    mockFetch.mockResolvedValue(new Response('{}', { status: 200 }));
    await client.forward({
      provider,
      apiKey: 'key',
      model,
      body,
      resolveChatBody: async () => chat ?? messagesToChatCompletionsRequest(body),
      stream: false,
      apiMode: 'messages',
    });
    return sentBody();
  }

  beforeEach(() => {
    client = new ProviderClient();
    mockFetch.mockReset();
  });

  it.each([
    ['minimax', 'MiniMax-M4'],
    ['xai', 'grok-4.7'],
    ['deepseek', 'deepseek-v4-pro'],
  ])('forwards the effort to %s', async (provider, model) => {
    const sent = await forwardMessages(provider, model, messagesBody('high'));
    expect(sent.reasoning_effort).toBe('high');
    expect(sent.output_config).toBeUndefined();
  });

  it('keeps the effort the resolved request already has', async () => {
    const body = messagesBody('low');
    const sent = await forwardMessages('deepseek', 'deepseek-v4-pro', body, {
      ...messagesToChatCompletionsRequest(body),
      reasoning_effort: 'max',
    });
    expect(sent.reasoning_effort).toBe('max');
  });

  it('leaves the effort out for endpoints off the allow-list and for Chat callers', async () => {
    const groq = await forwardMessages('groq', 'llama-3.3-70b-versatile', messagesBody('high'));
    expect(groq.reasoning_effort).toBeUndefined();

    mockFetch.mockReset();
    const openai = await forwardMessages('openai', 'gpt-4o', messagesBody('max'));
    expect(openai.reasoning_effort).toBeUndefined();

    mockFetch.mockReset();
    mockFetch.mockResolvedValue(new Response('{}', { status: 200 }));
    await client.forward({
      provider: 'deepseek',
      apiKey: 'key',
      model: 'deepseek-v4-pro',
      body: { messages: [{ role: 'user', content: 'hi' }], output_config: { effort: 'high' } },
      stream: false,
    });
    expect(sentBody().reasoning_effort).toBeUndefined();
  });
});

describe('Messages to Chat: output_config.format as response_format (#593)', () => {
  const schema = { type: 'object', properties: { title: { type: 'string' } } };
  const convert = (outputConfig: unknown) =>
    messagesToChatCompletionsRequest({
      messages: [{ role: 'user', content: 'hi' }],
      output_config: outputConfig,
    }).response_format;

  it('translates a json_schema format, naming it `response` by default', () => {
    expect(convert({ format: { type: 'json_schema', schema } })).toEqual({
      type: 'json_schema',
      json_schema: { name: 'response', schema },
    });
  });

  it('keeps name, strict and description when present', () => {
    expect(
      convert({
        effort: 'high',
        format: { type: 'json_schema', schema, name: 'summary', strict: true, description: 'd' },
      }),
    ).toEqual({
      type: 'json_schema',
      json_schema: { name: 'summary', schema, strict: true, description: 'd' },
    });
  });

  it('adds no response_format without a json_schema format', () => {
    expect(convert(undefined)).toBeUndefined();
    expect(convert({ effort: 'high' })).toBeUndefined();
    expect(convert({ format: { type: 'json_schema' } })).toBeUndefined();
    expect(convert({ format: { type: 'text' } })).toBeUndefined();
  });
});

describe('Chat to Messages: `reasoning` as thinking blocks (#594)', () => {
  const response = (message: Json): Json => ({
    choices: [{ message: { role: 'assistant', ...message }, finish_reason: 'stop' }],
  });

  it('reads message.reasoning when reasoning_content is absent', () => {
    const out = chatCompletionsResponseToMessages(
      response({ content: 'answer', reasoning: 'thought' }),
      'm',
    );
    expect(out.content).toEqual([
      { type: 'thinking', thinking: 'thought' },
      { type: 'text', text: 'answer' },
    ]);
  });

  it('prefers reasoning_content and ignores a non-string reasoning', () => {
    const both = chatCompletionsResponseToMessages(
      response({ content: 'a', reasoning_content: 'first', reasoning: 'second' }),
      'm',
    );
    expect(both.content).toEqual([
      { type: 'thinking', thinking: 'first' },
      { type: 'text', text: 'a' },
    ]);
    const object = chatCompletionsResponseToMessages(
      response({ content: 'a', reasoning: { effort: 'high' } }),
      'm',
    );
    expect(object.content).toEqual([{ type: 'text', text: 'a' }]);
  });

  it('streams delta.reasoning as one thinking block ahead of the text', () => {
    const transformer = createMessagesStreamTransformer('m');
    const chunk = (delta: Json, finish: string | null = null) =>
      `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
    const out = [
      transformer.transform(chunk({ role: 'assistant', reasoning: 'thinking ' })),
      transformer.transform(chunk({ reasoning: 'hard' })),
      transformer.transform(chunk({ content: 'answer' })),
      transformer.transform(chunk({}, 'stop')),
      transformer.finalize(),
    ].join('');
    const events = sseEvents(out);

    expect(events.filter((e) => e.type === 'content_block_start')).toEqual([
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
      { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
    ]);
    expect(
      events
        .filter((e) => (e.delta as Json | undefined)?.type === 'thinking_delta')
        .map((e) => (e.delta as Json).thinking),
    ).toEqual(['thinking ', 'hard']);
    expect(events[events.length - 1]).toEqual({ type: 'message_stop' });
  });
});

describe('Saved Chat-named params on a native Responses route (#558)', () => {
  it('moves reasoning_effort into reasoning.effort, with the summary where it is taken', () => {
    const request = toNativeResponsesRequest({ input: 'hi', reasoning_effort: 'high' }, 'gpt-6', {
      mapReasoningSummary: true,
    });
    expect(request.reasoning).toEqual({ summary: 'auto', effort: 'high' });
    expect(request).not.toHaveProperty('reasoning_effort');
  });

  it('gives the saved effort precedence and keeps the rest of the caller reasoning', () => {
    const request = toNativeResponsesRequest(
      { input: 'hi', reasoning: { effort: 'low', summary: 'detailed' }, reasoning_effort: 'high' },
      'gpt-6',
      { mapReasoningSummary: true },
    );
    expect(request.reasoning).toEqual({ summary: 'detailed', effort: 'high' });

    const plain = toNativeResponsesRequest({ input: 'hi', reasoning_effort: 'low' }, 'm');
    expect(plain.reasoning).toEqual({ effort: 'low' });
  });

  it('moves max_completion_tokens into max_output_tokens only where it is accepted', () => {
    const mapped = toNativeResponsesRequest(
      { input: 'hi', max_output_tokens: 100, max_completion_tokens: 4000 },
      'gpt-6',
      { mapMaxOutputTokens: true },
    );
    expect(mapped.max_output_tokens).toBe(4000);
    expect(mapped).not.toHaveProperty('max_completion_tokens');

    const dropped = toNativeResponsesRequest({ input: 'hi', max_completion_tokens: 4000 }, 'm');
    expect(dropped).not.toHaveProperty('max_completion_tokens');
    expect(dropped).not.toHaveProperty('max_output_tokens');
  });

  it('leaves a request without Chat-named params as it was', () => {
    const request = toNativeResponsesRequest(
      { input: 'hi', reasoning: { effort: 'low' }, max_output_tokens: 100 },
      'gpt-6',
      { mapReasoningSummary: true, mapMaxOutputTokens: true },
    );
    expect(request.reasoning).toEqual({ effort: 'low' });
    expect(request.max_output_tokens).toBe(100);
  });

  it('translates them on the OpenAI route and drops the cap on the ChatGPT subscription', async () => {
    const client = new ProviderClient();
    const body = { input: 'hi', reasoning_effort: 'high', max_completion_tokens: 4000 };

    mockFetch.mockReset();
    mockFetch.mockResolvedValue(new Response('{}', { status: 200 }));
    await client.forward({
      provider: 'openai',
      apiKey: 'sk-test',
      model: 'gpt-5.2-codex',
      body,
      stream: false,
      apiMode: 'responses',
    });
    const api = sentBody();
    expect(mockFetch.mock.calls[0][0]).toBe('https://api.openai.com/v1/responses');
    expect(api.reasoning).toEqual({ summary: 'auto', effort: 'high' });
    expect(api.max_output_tokens).toBe(4000);
    expect(api).not.toHaveProperty('reasoning_effort');
    expect(api).not.toHaveProperty('max_completion_tokens');

    mockFetch.mockReset();
    mockFetch.mockResolvedValue(new Response('{}', { status: 200 }));
    await client.forward({
      provider: 'openai',
      apiKey: 'token',
      model: 'gpt-5.2-codex',
      body,
      stream: false,
      apiMode: 'responses',
      authType: 'subscription',
    });
    const subscription = sentBody();
    expect(subscription.reasoning).toEqual({ summary: 'auto', effort: 'high' });
    expect(subscription).not.toHaveProperty('max_output_tokens');
    expect(subscription).not.toHaveProperty('max_completion_tokens');
  });
});

describe('Responses and Chat tools, effort and tool output images (#687)', () => {
  it('sends Chat tools without `strict` as non-strict on Responses', () => {
    const [omitted, nulled, strict] = convertTools([
      { type: 'function', function: { name: 'a', parameters: { type: 'object' } } },
      { type: 'function', function: { name: 'b', strict: null } },
      { type: 'function', function: { name: 'c', strict: true } },
    ]);
    expect(omitted).toEqual({
      type: 'function',
      name: 'a',
      parameters: { type: 'object' },
      strict: false,
    });
    expect(nulled.strict).toBe(false);
    expect(strict.strict).toBe(true);
  });

  it('copies reasoning.effort to reasoning_effort (already in place)', () => {
    const chat = toChatCompletionsRequest({ input: 'hi', reasoning: { effort: 'high' } });
    expect(chat.reasoning_effort).toBe('high');
  });

  it('sends a tool output image as an image after the tool result (already in place)', () => {
    const chat = toChatCompletionsRequest({
      input: [
        { type: 'function_call', call_id: 'c1', name: 'shot', arguments: '{}' },
        {
          type: 'function_call_output',
          call_id: 'c1',
          output: [
            { type: 'input_text', text: 'done' },
            { type: 'input_image', image_url: 'data:image/png;base64,AAAA' },
          ],
        },
      ],
    });
    const messages = chat.messages as Json[];
    expect(messages[1]).toEqual({
      role: 'tool',
      tool_call_id: 'c1',
      content: 'done\n[image attached below]',
    });
    expect(messages[2]).toEqual({
      role: 'user',
      content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }],
    });
  });
});

describe('Prompt cache retention, options and breakpoints (#718)', () => {
  const breakpoint = { mode: 'explicit', ttl: '12h' };
  const responsesBody: Json = {
    model: 'm',
    prompt_cache_retention: '24h',
    prompt_cache_options: { mode: 'explicit', ttl: '12h' },
    input: [
      {
        role: 'user',
        content: [
          { type: 'input_text', text: 'long prefix', prompt_cache_breakpoint: breakpoint },
          {
            type: 'input_image',
            image_url: 'https://example.com/a.png',
            prompt_cache_breakpoint: breakpoint,
          },
        ],
      },
      { role: 'user', content: [{ type: 'input_text', text: 'tail' }] },
    ],
  };

  it('keeps them on a native Responses route, minus what the ChatGPT backend rejects', () => {
    const native = toNativeResponsesRequest(responsesBody, 'gpt-6');
    expect(native.prompt_cache_retention).toBe('24h');
    expect(native.prompt_cache_options).toEqual({ mode: 'explicit', ttl: '12h' });
    expect((native.input as Json[])[0].content).toEqual((responsesBody.input as Json[])[0].content);

    const codex = toNativeResponsesRequest(responsesBody, 'gpt-6', {
      stripCodexUnsupported: true,
    });
    expect(codex).not.toHaveProperty('prompt_cache_retention');
    expect(codex.prompt_cache_options).toEqual({ mode: 'explicit', ttl: '12h' });
  });

  it('carries them into the Chat Completions view', () => {
    const chat = toChatCompletionsRequest(responsesBody);
    expect(chat.prompt_cache_retention).toBe('24h');
    expect(chat.prompt_cache_options).toEqual({ mode: 'explicit', ttl: '12h' });
    const messages = chat.messages as Json[];
    expect(messages[0].content).toEqual([
      { type: 'text', text: 'long prefix', prompt_cache_breakpoint: breakpoint },
      {
        type: 'image_url',
        image_url: { url: 'https://example.com/a.png' },
        prompt_cache_breakpoint: breakpoint,
      },
    ]);
    // A lone text part still collapses to a string when it has no breakpoint.
    expect(messages[1].content).toBe('tail');
  });

  it('keeps a lone text part as a part when it carries a breakpoint', () => {
    const chat = toChatCompletionsRequest({
      input: [
        {
          role: 'user',
          content: [{ type: 'input_text', text: 'hi', prompt_cache_breakpoint: breakpoint }],
        },
      ],
    });
    expect((chat.messages as Json[])[0].content).toEqual([
      { type: 'text', text: 'hi', prompt_cache_breakpoint: breakpoint },
    ]);
  });

  it('passes them to OpenAI and OpenRouter and removes them for other hosts', () => {
    const chat = toChatCompletionsRequest(responsesBody);
    for (const endpoint of ['openai', 'openrouter']) {
      const sent = sanitizeOpenAiBody(chat, endpoint, 'gpt-4o');
      expect(sent.prompt_cache_retention).toBe('24h');
      expect(sent.prompt_cache_options).toEqual({ mode: 'explicit', ttl: '12h' });
      expect(((sent.messages as Json[])[0].content as Json[])[0].prompt_cache_breakpoint).toEqual(
        breakpoint,
      );
    }

    const other = sanitizeOpenAiBody(chat, 'groq', 'llama-3.3-70b-versatile');
    expect(other).not.toHaveProperty('prompt_cache_retention');
    expect(other).not.toHaveProperty('prompt_cache_options');
    expect((other.messages as Json[])[0].content).toEqual([
      { type: 'text', text: 'long prefix' },
      { type: 'image_url', image_url: { url: 'https://example.com/a.png' } },
    ]);
    // The caller's view is not mutated.
    expect(((chat.messages as Json[])[0].content as Json[])[0].prompt_cache_breakpoint).toEqual(
      breakpoint,
    );
  });
});

describe('Chat to Responses: reasoning items round trip (#516)', () => {
  const reasoning = {
    type: 'reasoning',
    id: 'rs_1',
    summary: [{ type: 'summary_text', text: 'plan' }],
    encrypted_content: 'gAAAA-sealed',
  };
  const second = { type: 'reasoning', id: 'rs_2', summary: [], encrypted_content: 'gAAAA-two' };
  const bare = { type: 'reasoning', id: 'rs_bare', summary: [] };
  const call = (callId: string, name = 'lookup') => ({
    type: 'function_call',
    id: `fc_${callId}`,
    call_id: callId,
    name,
    arguments: '{}',
  });
  const text = {
    type: 'message',
    role: 'assistant',
    content: [{ type: 'output_text', text: 'checking' }],
  };

  it('extracts the reasoning items that precede each function call (non-stream)', () => {
    const chat = fromResponsesResponse(
      { output: [reasoning, text, call('call_a'), call('call_b'), second, call('call_c')] },
      'gpt-6',
    );
    expect(chat._extractedReasoningItems).toEqual([
      { callId: 'call_a', items: [reasoning] },
      { callId: 'call_c', items: [second] },
    ]);
  });

  it('skips reasoning without encrypted_content and turns without a function call', () => {
    expect(fromResponsesResponse({ output: [bare, call('call_a')] }, 'gpt-6')).not.toHaveProperty(
      '_extractedReasoningItems',
    );
    expect(fromResponsesResponse({ output: [reasoning, text] }, 'gpt-6')).not.toHaveProperty(
      '_extractedReasoningItems',
    );
  });

  function streamed(events: string[]): Array<[string, Json[]]> {
    const seen: Array<[string, Json[]]> = [];
    const transform = createChatGptStreamTransformer('gpt-6', (callId, items) =>
      seen.push([callId, items]),
    );
    for (const event of events) transform(event);
    return seen;
  }

  it('reports from the terminal event of a stream', () => {
    const seen = streamed([
      responsesEvent('response.output_item.added', { output_index: 0, item: bare }),
      responsesEvent('response.output_item.done', { output_index: 0, item: bare }),
      responsesEvent('response.completed', {
        response: { output: [reasoning, call('call_a')], usage: {} },
      }),
    ]);
    expect(seen).toEqual([['call_a', [reasoning]]]);
  });

  it('falls back to output_item.done items when the terminal event lists no output', () => {
    const seen = streamed([
      // The `added` copy may be incomplete; only the `done` one counts.
      responsesEvent('response.output_item.added', {
        output_index: 0,
        item: { ...reasoning, encrypted_content: 'partial' },
      }),
      responsesEvent('response.output_item.done', { output_index: 0, item: reasoning }),
      responsesEvent('response.output_item.added', { output_index: 1, item: call('call_a') }),
      responsesEvent('response.output_item.done', { output_index: 1, item: call('call_a') }),
      responsesEvent('response.completed', { response: { usage: {} } }),
    ]);
    expect(seen).toEqual([['call_a', [reasoning]]]);
  });

  it('extracts from a collected SSE body (ChatGPT subscription, non-stream caller)', () => {
    const sse = [
      responsesEvent('response.output_item.done', { output_index: 0, item: reasoning }),
      responsesEvent('response.output_item.added', { output_index: 1, item: call('call_a') }),
      responsesEvent('response.output_item.done', { output_index: 1, item: call('call_a') }),
      responsesEvent('response.completed', { response: { output: [], usage: {} } }),
    ].join('\n\n');
    expect(collectChatGptSseResponse(sse, 'gpt-6')._extractedReasoningItems).toEqual([
      { callId: 'call_a', items: [reasoning] },
    ]);
  });

  const toolLoop = [
    { role: 'user', content: 'go' },
    {
      role: 'assistant',
      content: 'checking',
      tool_calls: [
        { id: 'call_a', type: 'function', function: { name: 'lookup', arguments: '{}' } },
        { id: 'call_b', type: 'function', function: { name: 'lookup', arguments: '{}' } },
      ],
    },
    { role: 'tool', tool_call_id: 'call_a', content: '1' },
    { role: 'tool', tool_call_id: 'call_b', content: '2' },
  ];

  it('puts the cached items back ahead of their function calls', () => {
    const cached: Record<string, Json[]> = { call_a: [reasoning], call_b: [second] };
    const request = toResponsesRequest({ messages: toolLoop }, 'gpt-6', {
      reasoningLookup: (callId) => cached[callId] ?? null,
    });
    const input = request.input as Json[];
    expect(input.map((item) => item.type ?? item.role)).toEqual([
      'user',
      'reasoning',
      'assistant',
      'function_call',
      'reasoning',
      'function_call',
      'function_call_output',
      'function_call_output',
    ]);
    expect(input[1]).toEqual(reasoning);
    expect(input[4]).toEqual(second);
  });

  it('replays nothing without a lookup, on a miss, or for an item it cannot replay', () => {
    const plain = toResponsesRequest({ messages: toolLoop }, 'gpt-6').input as Json[];
    const miss = toResponsesRequest({ messages: toolLoop }, 'gpt-6', {
      reasoningLookup: () => null,
    }).input as Json[];
    const foreign = toResponsesRequest({ messages: toolLoop }, 'gpt-6', {
      reasoningLookup: () => [bare, { type: 'thinking', thinking: 't', signature: 's' }],
    }).input as Json[];
    for (const input of [plain, miss, foreign]) {
      expect(input.map((item) => item.type ?? item.role)).toEqual([
        'user',
        'assistant',
        'function_call',
        'function_call',
        'function_call_output',
        'function_call_output',
      ]);
    }
  });

  it('caches on the response and replays to the same route only', async () => {
    const cache = new ThinkingBlockCache();
    const client = new ProviderClient();
    const meta = { provider: 'openai', auth_type: 'api_key', model: 'gpt-5.2-codex' };
    const json = jest.fn();
    await handleNonStreamResponse(
      { status: () => ({ json }), setHeader: jest.fn(), json } as never,
      {
        response: new Response(JSON.stringify({ output: [reasoning, call('call_a')] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
        isGoogle: false,
        isAnthropic: false,
        isChatGpt: true,
      } as never,
      meta as never,
      {},
      client,
      undefined,
      'session-1',
      cache,
    );
    expect(cache.retrieve('session-1', 'call_a', { ...meta, authType: 'api_key' })).toEqual([
      reasoning,
    ]);
    // The side-channel never reaches the client.
    expect(json.mock.calls[0][0]).not.toHaveProperty('_extractedReasoningItems');
    expect(json.mock.calls[0][0].choices[0].message.tool_calls[0].id).toBe('call_a');

    const forward = async (provider: string, model: string) => {
      mockFetch.mockReset();
      mockFetch.mockResolvedValue(new Response('{}', { status: 200 }));
      await client.forward({
        provider,
        apiKey: 'key',
        model,
        body: { messages: toolLoop.slice(0, 3) },
        stream: false,
        authType: 'api_key',
        thinkingLookup: (id, route) => cache.retrieve('session-1', id, route),
      });
      return (sentBody().input as Json[]).map((item) => item.type ?? item.role);
    };

    expect(await forward('openai', 'gpt-5.2-codex')).toEqual([
      'user',
      'reasoning',
      'assistant',
      'function_call',
      'function_call',
      'function_call_output',
    ]);
    // Another model of the provider, or another provider, did not seal these items.
    expect(await forward('openai', 'gpt-5.3-codex')).not.toContain('reasoning');
    expect(await forward('xai', 'grok-4.20-multi-agent-0309')).not.toContain('reasoning');
  });
});

describe('xai-responses keeps the reasoning effort (#638)', () => {
  let client: ProviderClient;

  beforeEach(() => {
    client = new ProviderClient();
    mockFetch.mockReset();
    mockFetch.mockResolvedValue(new Response('{}', { status: 200 }));
  });

  it('maps a Chat reasoning_effort to reasoning.effort and leaves verbosity out', async () => {
    await client.forward({
      provider: 'xai',
      apiKey: 'xai-key',
      model: 'grok-4.20-multi-agent-0309',
      body: {
        messages: [{ role: 'user', content: 'hi' }],
        reasoning_effort: 'xhigh',
        verbosity: 'low',
      },
      stream: false,
    });
    const sent = sentBody();
    expect(mockFetch.mock.calls[0][0]).toBe('https://api.x.ai/v1/responses');
    expect(sent.reasoning).toEqual({ effort: 'xhigh', summary: 'auto' });
    expect(sent).not.toHaveProperty('reasoning_effort');
    expect(sent).not.toHaveProperty('text');
  });

  it('keeps the reasoning of a native Responses caller', async () => {
    await client.forward({
      provider: 'xai',
      apiKey: 'xai-key',
      model: 'grok-4.7',
      body: { input: 'hi', reasoning: { effort: 'low' } },
      stream: false,
      apiMode: 'responses',
    });
    const sent = sentBody();
    expect(mockFetch.mock.calls[0][0]).toBe('https://api.x.ai/v1/responses');
    expect(sent.reasoning).toEqual({ effort: 'low' });
  });

  it('still sends verbosity to OpenAI', async () => {
    await client.forward({
      provider: 'openai',
      apiKey: 'sk-test',
      model: 'gpt-5.2-codex',
      body: {
        messages: [{ role: 'user', content: 'hi' }],
        reasoning_effort: 'high',
        verbosity: 'low',
      },
      stream: false,
    });
    const sent = sentBody();
    expect(sent.reasoning).toEqual({ effort: 'high', summary: 'auto' });
    expect(sent.text).toEqual({ verbosity: 'low' });
  });
});

describe('Chat usage carries prompt_tokens_details.cache_write_tokens (#742)', () => {
  const anthropicUsage = {
    input_tokens: 10,
    output_tokens: 5,
    cache_read_input_tokens: 100,
    cache_creation_input_tokens: 40,
  };

  it('on a translated Anthropic response', () => {
    const chat = fromAnthropicResponse(
      { content: [{ type: 'text', text: 'hi' }], stop_reason: 'end_turn', usage: anthropicUsage },
      'claude-sonnet-4-5',
    );
    expect(chat.usage).toMatchObject({
      prompt_tokens: 150,
      prompt_tokens_details: { cached_tokens: 100, cache_write_tokens: 40 },
      cache_read_tokens: 100,
      cache_creation_tokens: 40,
    });
  });

  it('on the final chunk of a translated Anthropic stream', () => {
    const transform = createAnthropicStreamTransformer('claude-sonnet-4-5');
    // The relay hands the transformer each event with its `data:` prefix removed.
    const event = (type: string, data: Json) =>
      `event: ${type}\n${JSON.stringify({ type, ...data })}`;
    transform(
      event('message_start', { message: { usage: { ...anthropicUsage, output_tokens: 0 } } }),
    );
    const out = transform(
      event('message_delta', { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } }),
    );
    const usage = sseEvents(out).find((chunk) => chunk.usage)?.usage;
    expect(usage).toMatchObject({
      prompt_tokens: 150,
      completion_tokens: 5,
      prompt_tokens_details: { cached_tokens: 100, cache_write_tokens: 40 },
      cache_creation_tokens: 40,
    });
  });

  it('on a translated Responses response', () => {
    const chat = fromResponsesResponse(
      {
        output: [],
        usage: {
          input_tokens: 150,
          output_tokens: 5,
          total_tokens: 155,
          input_tokens_details: { cached_tokens: 100, cache_write_tokens: 40 },
        },
      },
      'gpt-6',
    );
    expect(chat.usage).toMatchObject({
      prompt_tokens: 150,
      prompt_tokens_details: { cached_tokens: 100, cache_write_tokens: 40 },
      cache_read_tokens: 100,
      cache_creation_tokens: 40,
    });
  });
});
