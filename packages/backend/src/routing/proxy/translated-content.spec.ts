/**
 * Tools, files, audio and generated images through the whole translated path:
 * the real ProviderClient and response handler around a mocked provider.
 */
import type { Response as ExpressResponse } from 'express';

import { messagesToChatCompletionsRequest } from './anthropic-messages-adapter';
import { droppedToolsHeader } from './translated-request';
import { ProviderClient } from './provider-client';
import { handleNonStreamResponse, handleStreamResponse } from './proxy-response-handler';
import type { ProviderAttemptRef, ProxyApiMode } from './proxy-types';
import { toChatCompletionsRequest } from './responses-adapter';
import { markToolError } from './tool-error-marker';

type Json = Record<string, any>;

const mockFetch = jest.fn();
(globalThis as unknown as { fetch: typeof fetch }).fetch = mockFetch;

const PNG = 'iVBORw0KGgo=';
const PDF = 'JVBERi0xLjQ=';
const MODELS: Record<string, string> = {
  openai: 'gpt-4o',
  openrouter: 'google/gemini-nano-banana-2.1',
  deepseek: 'deepseek-chat',
  anthropic: 'claude-haiku-4-5',
  gemini: 'gemini-3.5-flash',
};

function sse(chunks: unknown[]): string {
  return chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('');
}

/** Responses API events carry their type on the `event:` line. */
function events(chunks: Json[]): string {
  return chunks.map((c) => `event: ${c.type}\ndata: ${JSON.stringify(c)}\n\n`).join('');
}

async function run(
  apiMode: ProxyApiMode,
  provider: string,
  body: Json,
  upstream: unknown = {},
  model = MODELS[provider],
) {
  const stream = body.stream === true;
  mockFetch.mockReset();
  mockFetch.mockImplementation(async () =>
    stream
      ? new Response(upstream as string, { headers: { 'content-type': 'text/event-stream' } })
      : new Response(JSON.stringify(upstream), {
          headers: { 'content-type': 'application/json' },
        }),
  );
  const client = new ProviderClient();
  const attempt = { id: 'attempt-1' } as ProviderAttemptRef;
  const before = JSON.stringify(body);
  const forward = await client.forward({
    provider,
    apiKey: 'test-key',
    model,
    body,
    stream,
    apiMode,
    attempt,
    resolveChatBody: async () =>
      apiMode === 'responses'
        ? toChatCompletionsRequest(body)
        : apiMode === 'messages'
          ? messagesToChatCompletionsRequest(body)
          : body,
  });
  // A fallback reuses the caller's body, so no step may change it.
  expect(JSON.stringify(body)).toBe(before);

  let written = '';
  let json: Json = {};
  const res = {
    setHeader: jest.fn(),
    flushHeaders: jest.fn(),
    status: jest.fn().mockReturnThis(),
    json: jest.fn((value: Json) => {
      json = value;
    }),
    write: jest.fn((chunk: string) => {
      written += chunk;
      return true;
    }),
    end: jest.fn(),
    on: jest.fn(),
    once: jest.fn(),
    off: jest.fn(),
    removeListener: jest.fn(),
    writableEnded: false,
  } as unknown as ExpressResponse;
  const meta = {
    tier: 'direct',
    model,
    provider,
    confidence: 1,
    reason: 'direct',
  } as Parameters<typeof handleStreamResponse>[2];
  const handle = stream ? handleStreamResponse : handleNonStreamResponse;
  await handle(res, forward, meta, {}, client, undefined, undefined, undefined, apiMode);
  const chunks = written
    .split('\n')
    .filter((line) => line.startsWith('data: {'))
    .map((line) => JSON.parse(line.slice(6)) as Json);
  const sent = JSON.parse(mockFetch.mock.calls[0][1].body) as Json;
  return { sent, json, chunks, attempt, written };
}

const chatAnswer = (message: Json, finish = 'stop') => ({
  id: 'c1',
  object: 'chat.completion',
  created: 1,
  model: 'm',
  choices: [{ index: 0, message: { role: 'assistant', ...message }, finish_reason: finish }],
  usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
});
const chatCall = (name: string, args: Json, id = 'call_1') => ({
  id,
  type: 'function',
  function: { name, arguments: JSON.stringify(args) },
});
/** A tool call split over three chunks, as providers stream it. */
function chatCallStream(name: string, args: Json, id = 'call_1'): string {
  const text = JSON.stringify(args);
  const half = Math.floor(text.length / 2);
  const chunk = (delta: Json, finish_reason: string | null = null) => ({
    id: 'c1',
    object: 'chat.completion.chunk',
    model: 'm',
    choices: [{ index: 0, delta, finish_reason }],
  });
  return (
    sse([
      chunk({
        role: 'assistant',
        tool_calls: [{ index: 0, id, type: 'function', function: { name, arguments: '' } }],
      }),
      chunk({ tool_calls: [{ index: 0, function: { arguments: text.slice(0, half) } }] }),
      chunk({ tool_calls: [{ index: 0, function: { arguments: text.slice(half) } }] }),
      chunk({}, 'tool_calls'),
    ]) + 'data: [DONE]\n\n'
  );
}
const toolNames = (sent: Json) => sent.tools?.map((tool: Json) => tool.function.name);
const user = (content: unknown) => ({ role: 'user', content });

describe('Anthropic client tools on a translated route', () => {
  const tools = [
    { type: 'bash_20250124', name: 'bash' },
    { type: 'text_editor_20250728', name: 'str_replace_based_edit_tool', max_characters: 9000 },
    { type: 'memory_20250818', name: 'memory' },
    { type: 'computer_20251124', name: 'computer', display_width_px: 800, display_height_px: 600 },
    { type: 'web_search_20250305', name: 'web_search' },
    { type: 'mcp_toolset', mcp_server_name: 'files' },
  ];
  const base = { max_tokens: 100, messages: [user('go')] };

  it('become functions with a schema, and hosted tools are dropped and reported', async () => {
    const { sent, json, attempt } = await run(
      'messages',
      'deepseek',
      { ...base, tools, tool_choice: { type: 'tool', name: 'bash' } },
      chatAnswer(
        { content: null, tool_calls: [chatCall('bash', { command: 'ls' })] },
        'tool_calls',
      ),
    );

    expect(toolNames(sent)).toEqual(['bash', 'str_replace_based_edit_tool', 'memory', 'computer']);
    expect(sent.tool_choice).toEqual({ type: 'function', function: { name: 'bash' } });
    const [bash, editor, memory, computer] = sent.tools.map((t: Json) => t.function);
    expect(Object.keys(bash.parameters.properties)).toEqual(['command', 'restart']);
    expect(editor.parameters.properties.command.enum).not.toContain('undo_edit');
    expect(editor.description).toContain('9000');
    expect(memory.parameters.properties.command.enum).toContain('rename');
    expect(computer.description).toContain('800x600');
    expect(json.content).toEqual([
      { type: 'tool_use', id: 'call_1', name: 'bash', input: { command: 'ls' } },
    ]);
    expect(json.stop_reason).toBe('tool_use');
    expect(attempt.droppedTools).toEqual(['web_search_20250305', 'mcp_toolset']);
    expect(attempt.paramAdjustments).toEqual(
      expect.arrayContaining(['tool web_search_20250305 removed', 'tool mcp_toolset removed']),
    );
    expect(droppedToolsHeader(attempt.droppedTools)).toBe('web_search_20250305,mcp_toolset');
  });

  it('keeps a native route untouched', async () => {
    const { sent, attempt } = await run(
      'messages',
      'anthropic',
      { ...base, tools },
      { id: 'msg_1', type: 'message', role: 'assistant', content: [], usage: {} },
    );
    expect(sent.tools.map((t: Json) => t.type)).toEqual(tools.map((t) => t.type));
    expect(attempt.droppedTools).toBeUndefined();
  });

  it('omits tools and tool_choice when every tool was hosted', async () => {
    const { sent } = await run(
      'messages',
      'openai',
      { ...base, tools: [tools[4]], tool_choice: { type: 'any' } },
      chatAnswer({ content: 'ok' }),
    );
    expect(sent).not.toHaveProperty('tools');
    expect(sent).not.toHaveProperty('tool_choice');
  });

  const toolset = [
    { type: 'computer_toolset_20260801', configs: { wait: { enabled: false } } },
    { name: 'computer_type', input_schema: { type: 'object', properties: {} } },
  ];

  it('expands the computer toolset and restores its members, JSON and stream', async () => {
    const args = { coordinate: [1, 2] };
    const { sent, json } = await run(
      'messages',
      'deepseek',
      { ...base, tools: toolset },
      chatAnswer({ content: null, tool_calls: [chatCall('computer_left_click', args)] }),
    );
    expect(toolNames(sent)).toContain('computer_screenshot');
    expect(toolNames(sent)).not.toContain('computer_wait');
    // The caller's own function keeps its name; the member gives way.
    expect(toolNames(sent).filter((n: string) => n.startsWith('computer_type'))).toEqual([
      'computer_type_',
      'computer_type',
    ]);
    const block = { type: 'tool_use', name: 'left_click', toolset_name: 'computer' };
    expect(json.content[0]).toMatchObject({ ...block, input: args });

    const { chunks } = await run(
      'messages',
      'deepseek',
      { ...base, tools: toolset, stream: true },
      chatCallStream('computer_left_click', args),
    );
    const start = chunks.find((c) => c.type === 'content_block_start');
    expect(start?.content_block).toMatchObject(block);
  });

  it('translates the calls and results of the next turn', async () => {
    const { sent } = await run(
      'messages',
      'openai',
      {
        ...base,
        tools: toolset,
        messages: [
          user('go'),
          {
            role: 'assistant',
            content: [
              {
                type: 'tool_use',
                id: 't1',
                name: 'screenshot',
                toolset_name: 'computer',
                input: {},
              },
            ],
          },
          user([
            {
              type: 'tool_result',
              tool_use_id: 't1',
              content: [
                { type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG } },
              ],
            },
          ]),
        ],
      },
      chatAnswer({ content: 'ok' }),
    );
    expect(sent.messages[1].tool_calls[0].function).toEqual({
      name: 'computer_screenshot',
      arguments: '{}',
    });
    expect(sent.messages[2]).toMatchObject({ role: 'tool', tool_call_id: 't1' });
    expect(sent.messages[3].content[1].image_url.url).toBe(`data:image/png;base64,${PNG}`);
  });
});

describe('OpenAI client tools on a translated route', () => {
  const tools = [
    { type: 'shell', environment: { type: 'local' } },
    { type: 'apply_patch' },
    { type: 'local_shell' },
    { type: 'computer' },
    { type: 'web_search' },
    { type: 'function', name: 'lookup', parameters: { type: 'object', properties: {} } },
  ];
  const base = { input: 'go', tools };

  it('sends functions and reports the hosted ones', async () => {
    const { sent, attempt } = await run(
      'responses',
      'anthropic',
      { ...base, tool_choice: { type: 'shell' } },
      { id: 'm', type: 'message', role: 'assistant', content: [{ type: 'text', text: 'ok' }] },
    );
    expect(sent.tools.map((t: Json) => t.name)).toEqual([
      'shell',
      'apply_patch',
      'local_shell',
      'computer',
      'lookup',
    ]);
    expect(sent.tools[0].input_schema.required).toEqual(['commands']);
    expect(sent.tool_choice).toMatchObject({ type: 'tool', name: 'shell' });
    expect(attempt.droppedTools).toEqual(['web_search']);
  });

  it('treats a shell in a container as hosted', async () => {
    const { sent, attempt } = await run(
      'responses',
      'deepseek',
      { input: 'go', tools: [{ type: 'shell', environment: { type: 'container_auto' } }] },
      chatAnswer({ content: 'ok' }),
    );
    expect(sent).not.toHaveProperty('tools');
    expect(attempt.droppedTools).toEqual(['shell']);
  });

  const cases: [string, Json, Json][] = [
    [
      'shell',
      { commands: ['ls', 'pwd'], timeout_ms: 1000 },
      {
        type: 'shell_call',
        action: { commands: ['ls', 'pwd'], timeout_ms: 1000, max_output_length: null },
      },
    ],
    [
      'apply_patch',
      { type: 'update_file', path: 'a.ts', diff: '@@\n-a\n+b' },
      {
        type: 'apply_patch_call',
        operation: { type: 'update_file', path: 'a.ts', diff: '@@\n-a\n+b' },
      },
    ],
    [
      'local_shell',
      { command: ['bash', '-lc', 'ls'] },
      { type: 'local_shell_call', action: { type: 'exec', command: ['bash', '-lc', 'ls'] } },
    ],
    [
      'computer',
      { actions: [{ type: 'screenshot' }] },
      { type: 'computer_call', actions: [{ type: 'screenshot' }], pending_safety_checks: [] },
    ],
  ];

  it.each(cases)(
    'gives a %s call back in its own shape, JSON and stream',
    async (name, args, item) => {
      const expected = { ...item, call_id: 'call_1', status: 'completed' };
      const { json } = await run(
        'responses',
        'deepseek',
        base,
        chatAnswer({ content: null, tool_calls: [chatCall(name, args)] }, 'tool_calls'),
      );
      expect(json.output).toHaveLength(1);
      expect(json.output[0]).toMatchObject(expected);
      expect(json.output[0].id).toMatch(/^(sh|apc|lsh|cu)_[0-9a-f]{32}$/);

      const { chunks } = await run(
        'responses',
        'deepseek',
        { ...base, stream: true },
        chatCallStream(name, args),
      );
      const done = chunks.filter((c) => c.type === 'response.output_item.done');
      expect(done).toHaveLength(1);
      expect(done[0].item).toMatchObject(expected);
      expect(chunks.some((c) => c.type.startsWith('response.function_call_arguments'))).toBe(false);
      const completed = chunks.find((c) => c.type === 'response.completed');
      expect(completed?.response.output).toEqual([done[0].item]);
    },
  );

  it('translates the calls and results of the next turn', () => {
    const { messages } = toChatCompletionsRequest({
      tools,
      input: [
        { type: 'shell_call', call_id: 's1', action: { commands: ['ls'] } },
        {
          type: 'shell_call_output',
          call_id: 's1',
          output: [{ stdout: 'a.ts', stderr: 'warn', outcome: { type: 'exit', exit_code: 2 } }],
        },
        {
          type: 'apply_patch_call',
          call_id: 'p1',
          operation: { type: 'delete_file', path: 'a.ts' },
        },
        { type: 'apply_patch_call_output', call_id: 'p1', status: 'failed', output: 'no file' },
        { type: 'computer_call', call_id: 'c1', actions: [{ type: 'screenshot' }] },
        {
          type: 'computer_call_output',
          call_id: 'c1',
          output: { type: 'computer_screenshot', image_url: 'https://x.test/a.png' },
        },
      ],
    }) as { messages: Json[] };
    expect(messages[0].tool_calls[0].function).toEqual({
      name: 'shell',
      arguments: '{"commands":["ls"]}',
    });
    expect(messages[1]).toEqual({
      role: 'tool',
      tool_call_id: 's1',
      content: 'exit code: 2\nstdout:\na.ts\nstderr:\nwarn',
    });
    expect(messages[2].tool_calls[0].function.arguments).toBe(
      '{"type":"delete_file","path":"a.ts"}',
    );
    expect(messages[3].content).toBe(markToolError('no file'));
    expect(messages[4].tool_calls[0].function.name).toBe('computer');
    const images = messages.at(-1)!.content.filter((p: Json) => p.type === 'image_url');
    expect(images).toEqual([{ type: 'image_url', image_url: { url: 'https://x.test/a.png' } }]);
  });

  it('does not let a client tool take the name of a function', () => {
    const { tools: sent } = toChatCompletionsRequest({
      input: 'go',
      tools: [{ type: 'shell' }, { type: 'function', name: 'shell', parameters: {} }],
    }) as Json;
    expect(sent.map((t: Json) => t.function.name)).toEqual(['shell_tool', 'shell']);
  });

  it('narrows the tools for allowed_tools and ignores a forced hosted tool', () => {
    const allowed = toChatCompletionsRequest({
      ...base,
      tool_choice: {
        type: 'allowed_tools',
        mode: 'required',
        tools: [{ type: 'function', name: 'lookup' }, { type: 'apply_patch' }],
      },
    });
    expect(toolNames(allowed)).toEqual(['apply_patch', 'lookup']);
    expect(allowed.tool_choice).toBe('required');
    expect(
      toChatCompletionsRequest({ ...base, tool_choice: { type: 'web_search' } }),
    ).not.toHaveProperty('tool_choice');
  });
});

describe('Chat custom tools', () => {
  const tools = [
    {
      type: 'custom',
      custom: {
        name: 'patch',
        description: 'Edit files.',
        format: { type: 'grammar', grammar: { syntax: 'lark', definition: 'start: "x"' } },
      },
    },
  ];
  const custom = { id: 'call_1', type: 'custom', custom: { name: 'patch', input: 'a "b"\nc' } };
  const body = {
    messages: [
      user('go'),
      { role: 'assistant', content: null, tool_calls: [custom] },
      { role: 'tool', tool_call_id: 'call_1', content: 'done' },
    ],
    tools,
    tool_choice: { type: 'custom', custom: { name: 'patch' } },
  };

  it('become functions and come back as custom calls, JSON and stream', async () => {
    const args = { input: 'a "b"\nc' };
    const { sent, json } = await run(
      'chat_completions',
      'deepseek',
      body,
      chatAnswer({ content: null, tool_calls: [chatCall('patch', args)] }, 'tool_calls'),
    );
    expect(sent.tools[0].function.description).toContain('start: "x"');
    expect(sent.tool_choice).toEqual({ type: 'function', function: { name: 'patch' } });
    expect(sent.messages[1].tool_calls[0]).toEqual({
      id: 'call_1',
      type: 'function',
      function: { name: 'patch', arguments: JSON.stringify(args) },
    });
    expect(json.choices[0].message.tool_calls).toEqual([custom]);

    const { chunks, written } = await run(
      'chat_completions',
      'deepseek',
      { ...body, stream: true },
      chatCallStream('patch', args),
    );
    expect(written.match(/\[DONE\]/g)).toHaveLength(1);
    const calls = chunks.flatMap((c) => c.choices[0]?.delta?.tool_calls ?? []);
    expect(calls).toEqual([
      { index: 0, id: 'call_1', type: 'custom', custom: { name: 'patch', input: '' } },
      { index: 0, custom: { input: args.input } },
    ]);
    expect(chunks.at(-1)?.choices[0].finish_reason).toBe('tool_calls');
  });

  it('pass untouched to OpenAI', async () => {
    const { sent } = await run('chat_completions', 'openai', body, chatAnswer({ content: 'ok' }));
    expect(sent.tools).toEqual(tools);
    expect(sent.messages).toEqual(body.messages);
  });

  it('use the Responses shape on a Responses-only OpenAI model', async () => {
    const { sent, json } = await run(
      'chat_completions',
      'openai',
      body,
      {
        id: 'r',
        status: 'completed',
        output: [{ type: 'custom_tool_call', call_id: 'call_1', name: 'patch', input: 'a "b"\nc' }],
      },
      'gpt-5.3-codex',
    );
    expect(sent.tools[0]).toEqual({
      type: 'custom',
      name: 'patch',
      description: 'Edit files.',
      format: { type: 'grammar', syntax: 'lark', definition: 'start: "x"' },
    });
    expect(sent.tool_choice).toEqual({ type: 'custom', name: 'patch' });
    expect(sent.input.slice(1)).toEqual([
      { type: 'custom_tool_call', call_id: 'call_1', name: 'patch', input: 'a "b"\nc' },
      { type: 'custom_tool_call_output', call_id: 'call_1', output: 'done' },
    ]);
    expect(json.choices[0].message.tool_calls).toEqual([custom]);
  });

  it('streams a Responses custom call as Chat deltas', async () => {
    const item = { type: 'custom_tool_call', id: 'ct', call_id: 'call_1', name: 'patch' };
    const delta = 'response.custom_tool_call_input.delta';
    const { chunks } = await run(
      'chat_completions',
      'openai',
      { ...body, stream: true },
      events([
        { type: 'response.output_item.added', output_index: 0, item: { ...item, input: '' } },
        { type: delta, output_index: 0, item_id: 'ct', delta: 'a "b"' },
        { type: delta, output_index: 0, item_id: 'ct', delta: '\nc' },
        {
          type: 'response.custom_tool_call_input.done',
          output_index: 0,
          item_id: 'ct',
          input: 'a "b"\nc',
        },
        { type: 'response.completed', response: { id: 'r', status: 'completed', output: [] } },
      ]),
      'gpt-5.3-codex',
    );
    const calls = chunks.flatMap((c) => c.choices[0]?.delta?.tool_calls ?? []);
    expect(calls[0]).toMatchObject({ id: 'call_1', type: 'custom', custom: { name: 'patch' } });
    expect(calls.map((c: Json) => c.custom.input).join('')).toBe('a "b"\nc');
    expect(chunks.at(-1)?.choices[0].finish_reason).toBe('tool_calls');
  });
});

describe('PDF files', () => {
  const dataUrl = `data:application/pdf;base64,${PDF}`;
  const chatFile = { type: 'file', file: { filename: 'a.pdf', file_data: dataUrl } };
  const inputFile = { type: 'input_file', filename: 'a.pdf', file_data: dataUrl };
  const document = {
    type: 'document',
    title: 'a.pdf',
    source: { type: 'base64', media_type: 'application/pdf', data: PDF },
  };
  const anthropicAnswer = {
    id: 'm',
    type: 'message',
    role: 'assistant',
    content: [{ type: 'text', text: 'ok' }],
  };
  const clients: [ProxyApiMode, Json][] = [
    ['chat_completions', { messages: [user([{ type: 'text', text: 'read' }, chatFile])] }],
    ['responses', { input: [user([{ type: 'input_text', text: 'read' }, inputFile])] }],
    ['messages', { max_tokens: 9, messages: [user([{ type: 'text', text: 'read' }, document])] }],
  ];

  it.each(clients)('from %s reach every protocol', async (apiMode, body) => {
    if (apiMode !== 'messages') {
      const { sent } = await run(apiMode, 'anthropic', body, anthropicAnswer);
      expect(sent.messages[0].content[1]).toMatchObject(document);
    }
    const gemini = await run(apiMode, 'gemini', body, {
      candidates: [{ content: { parts: [{ text: 'ok' }] }, finishReason: 'STOP' }],
    });
    expect(gemini.sent.contents[0].parts[1]).toEqual({
      inlineData: { mimeType: 'application/pdf', data: PDF },
    });
    if (apiMode !== 'chat_completions') {
      const chat = await run(apiMode, 'openrouter', body, chatAnswer({ content: 'ok' }));
      expect(chat.sent.messages[0].content[1]).toMatchObject(chatFile);
    }
    if (apiMode !== 'responses') {
      const { sent } = await run(
        apiMode,
        'openai',
        body,
        { id: 'r', status: 'completed', output: [] },
        'gpt-5.3-codex',
      );
      expect(sent.input[0].content[1]).toEqual(inputFile);
    }
  });

  it('leave a tool result for the next user message', () => {
    const { messages } = messagesToChatCompletionsRequest({
      messages: [
        { role: 'assistant', content: [{ type: 'tool_use', id: 't', name: 'read', input: {} }] },
        user([{ type: 'tool_result', tool_use_id: 't', content: [document] }]),
      ],
    }) as { messages: Json[] };
    expect(JSON.stringify(messages[1].content)).not.toContain(PDF);
    expect(messages[2].content.at(-1)).toMatchObject(chatFile);
  });

  it('that Anthropic cannot take leave a note', async () => {
    const part = { type: 'file', file: { file_id: 'file-1' } };
    const { sent } = await run(
      'chat_completions',
      'anthropic',
      { messages: [user([part])] },
      anthropicAnswer,
    );
    expect(sent.messages[0].content[0].text).toContain('omitted');
  });
});

describe('audio input', () => {
  const part = { type: 'input_audio', input_audio: { data: 'UklGRg==', format: 'wav' } };
  const gemini = { candidates: [{ content: { parts: [{ text: 'ok' }] }, finishReason: 'STOP' }] };

  it('goes to Gemini as inlineData and to the Responses API as a data URL', async () => {
    const body = { messages: [user([{ type: 'text', text: 'hear' }, part])] };
    const { sent } = await run('chat_completions', 'gemini', body, gemini);
    expect(sent.contents[0].parts[1]).toEqual({
      inlineData: { mimeType: 'audio/wav', data: 'UklGRg==' },
    });
    const responses = await run(
      'chat_completions',
      'openai',
      body,
      { id: 'r', status: 'completed', output: [] },
      'gpt-5.3-codex',
    );
    expect(responses.sent.input[0].content[1]).toEqual({
      type: 'input_audio',
      audio_url: 'data:audio/wav;base64,UklGRg==',
    });
  });

  it.each([part, { type: 'input_audio', audio_url: 'data:audio/wav;base64,UklGRg==' }])(
    'from a Responses client becomes a Chat part',
    async (input) => {
      const { sent } = await run(
        'responses',
        'openrouter',
        { input: [user([input])] },
        chatAnswer({ content: 'ok' }),
      );
      expect(sent.messages[0].content).toEqual([expect.objectContaining(part)]);
    },
  );
});

describe('generated images', () => {
  const url = `data:image/png;base64,${PNG}`;
  const image = { type: 'image_url', image_url: { url } };
  const geminiParts = [
    { text: 'draft', thought: true },
    { inlineData: { mimeType: 'image/png', data: 'draft' }, thought: true },
    { text: 'Here.' },
    { inlineData: { mimeType: 'image/png', data: PNG } },
  ];
  const geminiAnswer = {
    candidates: [{ content: { role: 'model', parts: geminiParts }, finishReason: 'STOP' }],
    usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 2, totalTokenCount: 3 },
  };
  const ask = { modalities: ['text', 'image'], image_config: { aspect_ratio: '16:9' } };
  const bodies: Record<string, Json> = {
    chat_completions: { ...ask, messages: [user('draw')] },
    responses: { ...ask, input: 'draw' },
    messages: { max_tokens: 9, messages: [user('draw')] },
  };

  it('are asked from Gemini and OpenRouter, and only there', async () => {
    const gemini = await run('chat_completions', 'gemini', bodies.chat_completions, geminiAnswer);
    expect(gemini.sent.generationConfig).toMatchObject({
      responseModalities: ['TEXT', 'IMAGE'],
      imageConfig: { aspectRatio: '16:9' },
    });
    for (const mode of ['chat_completions', 'responses'] as const) {
      const { sent } = await run(mode, 'openrouter', bodies[mode], chatAnswer({ content: 'ok' }));
      expect(sent).toMatchObject(ask);
    }
    const { sent } = await run(
      'chat_completions',
      'deepseek',
      bodies.chat_completions,
      chatAnswer({ content: 'ok' }),
    );
    expect(sent).not.toHaveProperty('modalities');
  });

  const upstreams: [string, unknown, string][] = [
    ['gemini', geminiAnswer, sse([geminiAnswer])],
    [
      'openrouter',
      chatAnswer({ content: 'Here.', images: [image] }),
      sse([
        { id: 'c', model: 'm', choices: [{ index: 0, delta: { content: 'Here.' } }] },
        { id: 'c', model: 'm', choices: [{ index: 0, delta: { images: [image] } }] },
        { id: 'c', model: 'm', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
      ]) + 'data: [DONE]\n\n',
    ],
  ];

  it.each(upstreams)('from %s reach a Chat client', async (provider, answer, stream) => {
    const body = bodies.chat_completions;
    const { json } = await run('chat_completions', provider, body, answer);
    expect(json.choices[0].message.images).toEqual([image]);
    const { chunks } = await run('chat_completions', provider, { ...body, stream: true }, stream);
    expect(chunks.flatMap((c) => c.choices[0]?.delta?.images ?? [])).toEqual([image]);
  });

  it.each(upstreams)('from %s reach a Responses client', async (provider, answer, stream) => {
    const item = { type: 'image_generation_call', status: 'completed', result: PNG };
    const { json } = await run('responses', provider, bodies.responses, answer);
    expect(json.output.find((o: Json) => o.type === item.type)).toMatchObject(item);

    const { chunks } = await run(
      'responses',
      provider,
      { ...bodies.responses, stream: true },
      stream,
    );
    const types = chunks.map((c) => c.type);
    expect(types).toContain('response.image_generation_call.completed');
    const done = chunks.find(
      (c) => c.type === 'response.output_item.done' && c.item.type === item.type,
    );
    expect(done?.item).toMatchObject(item);
    const output = chunks.find((c) => c.type === 'response.completed')?.response.output;
    expect(output.map((o: Json) => o.type)).toEqual(
      expect.arrayContaining(['message', 'image_generation_call']),
    );
    expect(output[done?.output_index]).toEqual(done?.item);
  });

  it.each(upstreams)('from %s reach a Messages client', async (provider, answer, stream) => {
    const block = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG } };
    const { json } = await run('messages', provider, bodies.messages, answer);
    expect(json.content).toContainEqual(block);

    const { chunks } = await run(
      'messages',
      provider,
      { ...bodies.messages, stream: true },
      stream,
    );
    const start = chunks.findIndex((c) => c.content_block?.type === 'image');
    expect(chunks[start].content_block).toEqual(block);
    expect(chunks[start + 1]).toEqual({ type: 'content_block_stop', index: chunks[start].index });
  });

  it('reach a Chat client from the Responses image tool', async () => {
    const item = { type: 'image_generation_call', id: 'ig', status: 'completed', result: PNG };
    const body = {
      messages: [user('draw')],
      tools: [{ type: 'image_generation' }],
    };
    const { sent, json, attempt } = await run(
      'chat_completions',
      'openai',
      body,
      { id: 'r', status: 'completed', output: [item] },
      'gpt-5.3-codex',
    );
    expect(sent.tools).toEqual([{ type: 'image_generation' }]);
    expect(attempt.droppedTools).toBeUndefined();
    expect(json.choices[0].message.images).toEqual([image]);
    const { chunks } = await run(
      'chat_completions',
      'openai',
      { ...body, stream: true },
      events([
        { type: 'response.output_item.done', output_index: 0, item },
        { type: 'response.completed', response: { id: 'r', status: 'completed', output: [item] } },
      ]),
      'gpt-5.3-codex',
    );
    expect(chunks.flatMap((c) => c.choices[0]?.delta?.images ?? [])).toEqual([image]);
  });

  it('survive an SSE event larger than the 1 MB text limit', async () => {
    const data = 'A'.repeat(3 * 1024 * 1024);
    const event = {
      candidates: [
        {
          content: { parts: [{ inlineData: { mimeType: 'image/png', data } }] },
          finishReason: 'STOP',
        },
      ],
    };
    const { chunks } = await run(
      'responses',
      'gemini',
      { ...bodies.responses, stream: true },
      sse([event]),
    );
    const done = chunks.find((c) => c.type === 'response.output_item.done');
    expect(done?.item.result).toHaveLength(data.length);
  });

  describe('sent back as history', () => {
    const source = { type: 'base64', media_type: 'image/png', data: PNG };
    const histories: [ProxyApiMode, Json][] = [
      [
        'chat_completions',
        {
          messages: [
            user('draw'),
            { role: 'assistant', content: 'Here.', images: [image] },
            user('make it blue'),
          ],
        },
      ],
      [
        'responses',
        {
          input: [
            user('draw'),
            { type: 'image_generation_call', id: 'ig', result: PNG, status: 'completed' },
            user('make it blue'),
          ],
        },
      ],
      [
        'messages',
        {
          max_tokens: 9,
          messages: [
            user('draw'),
            { role: 'assistant', content: [{ type: 'image', source }] },
            user('make it blue'),
          ],
        },
      ],
    ];

    it.each(histories)('from %s go in the next user turn', async (apiMode, body) => {
      const gemini = await run(apiMode, 'gemini', body, geminiAnswer);
      const turns = gemini.sent.contents;
      expect(turns.map((t: Json) => t.role)).toEqual(['user', 'model', 'user']);
      expect(turns[2].parts).toContainEqual({
        inlineData: { mimeType: 'image/png', data: PNG },
      });
      expect(turns[2].parts.at(-1)).toEqual({ text: 'make it blue' });
      expect(JSON.stringify(turns[1])).not.toContain(PNG);

      const { sent } = await run(apiMode, 'anthropic', body, {
        id: 'm',
        type: 'message',
        role: 'assistant',
        content: [{ type: 'text', text: 'ok' }],
      });
      expect(sent.messages.map((m: Json) => m.role)).toEqual(['user', 'assistant', 'user']);
      expect(sent.messages[2].content).toContainEqual(
        expect.objectContaining({ type: 'image', source }),
      );
      expect(JSON.stringify(sent.messages[1])).not.toContain(PNG);
    });

    it('stay on the assistant message for OpenRouter Chat', async () => {
      const [, body] = histories[0];
      const { sent } = await run(
        'chat_completions',
        'openrouter',
        body,
        chatAnswer({ content: 'ok' }),
      );
      expect(sent.messages[1]).toEqual(body.messages[1]);
    });
  });
});
