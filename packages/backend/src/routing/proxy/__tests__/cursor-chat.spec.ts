import { createCustomToolStreamTransformer, restoreCustomToolCalls } from '../chat-custom-tools';
import { normalizeCursorChat, rawCustomTools } from '../cursor-chat';

const schema = { type: 'object', properties: { path: { type: 'string' } } };
const patchTool = {
  type: 'custom',
  name: 'ApplyPatch',
  description: 'Edits',
  format: { type: 'text' },
};

describe('normalizeCursorChat', () => {
  it('leaves a body that follows the spec untouched', () => {
    const body = {
      model: 'auto',
      messages: [{ role: 'user', content: 'hi' }],
      tools: [{ type: 'function', function: { name: 'read', parameters: schema } }],
      tool_choice: { type: 'function', function: { name: 'read' } },
      reasoning: { effort: 'low' },
    };
    expect(normalizeCursorChat(body)).toBe(body);
  });

  it('reads a Responses body sent to the chat route', () => {
    const out = normalizeCursorChat({
      model: 'auto',
      stream: true,
      messages: [],
      instructions: 'Be brief',
      input: [
        { role: 'user', content: [{ type: 'input_text', text: 'hi' }] },
        { type: 'function_call', call_id: 'c1', name: 'read', arguments: '{"path":"a"}' },
        { type: 'function_call_output', call_id: 'c1', output: 'ok' },
      ],
      tools: [{ type: 'function', name: 'read', description: 'Reads', parameters: schema }],
      tool_choice: { type: 'function', name: 'read' },
      reasoning: { effort: 'high' },
      max_output_tokens: 50,
      include: ['reasoning.encrypted_content'],
    });
    expect(out).toMatchObject({
      model: 'auto',
      stream: true,
      tools: [
        { type: 'function', function: { name: 'read', description: 'Reads', parameters: schema } },
      ],
      tool_choice: { type: 'function', function: { name: 'read' } },
      reasoning_effort: 'high',
      max_completion_tokens: 50,
    });
    const messages = out.messages as Array<Record<string, unknown>>;
    expect(messages.map((message) => message.role)).toEqual([
      'system',
      'user',
      'assistant',
      'tool',
    ]);
    expect(messages[3]).toMatchObject({ tool_call_id: 'c1', content: 'ok' });
    for (const key of ['input', 'instructions', 'include', 'reasoning', 'max_output_tokens']) {
      expect(out).not.toHaveProperty(key);
    }
  });

  it('turns Anthropic tool blocks into calls and tool messages', () => {
    const out = normalizeCursorChat({
      messages: [
        { role: 'user', content: 'go' },
        {
          role: 'assistant',
          content: [
            { type: 'text', text: 'Reading' },
            { type: 'tool_use', id: 't1', name: 'read', input: { path: 'a' } },
          ],
        },
        {
          role: 'user',
          content: [
            { type: 'tool_result', tool_use_id: 't1', content: [{ type: 'text', text: 'body' }] },
            { type: 'text', text: 'next' },
          ],
        },
      ],
      tools: [{ name: 'read', input_schema: schema }],
      tool_choice: { type: 'any' },
    });
    expect(out.messages).toEqual([
      { role: 'user', content: 'go' },
      {
        role: 'assistant',
        content: [{ type: 'text', text: 'Reading' }],
        tool_calls: [
          { id: 't1', type: 'function', function: { name: 'read', arguments: '{"path":"a"}' } },
        ],
      },
      { role: 'tool', tool_call_id: 't1', content: 'body' },
      { role: 'user', content: [{ type: 'text', text: 'next' }] },
    ]);
    expect(out.tool_choice).toBe('required');
    expect(out.tools).toEqual([
      { type: 'function', function: { name: 'read', parameters: schema } },
    ]);
  });

  it('sends a flat custom tool as a function and wraps its past calls', () => {
    const call = (args: string) => ({
      role: 'assistant',
      content: null,
      tool_calls: [
        { id: 'c', type: 'function', function: { name: 'ApplyPatch', arguments: args } },
      ],
    });
    const out = normalizeCursorChat({ messages: [call('*** Begin Patch')], tools: [patchTool] });
    expect([...rawCustomTools(out)!]).toEqual(['ApplyPatch']);
    expect(out.messages).toEqual([call('{"input":"*** Begin Patch"}')]);
    expect(out.tools).toMatchObject([
      { type: 'function', function: { name: 'ApplyPatch', parameters: { required: ['input'] } } },
    ]);
  });
});

describe('raw custom tool calls', () => {
  const names = new Set(['ApplyPatch']);

  it('come back as functions holding the bare input', () => {
    const body = {
      choices: [
        {
          message: {
            tool_calls: [
              {
                id: 'c',
                type: 'function',
                function: { name: 'ApplyPatch', arguments: '{"input":"p"}' },
              },
            ],
          },
        },
      ],
    };
    restoreCustomToolCalls(body, names, true);
    expect(body.choices[0].message.tool_calls).toEqual([
      { id: 'c', type: 'function', function: { name: 'ApplyPatch', arguments: 'p' } },
    ]);
  });

  it('stream as functions holding the bare input', () => {
    const { transform, finalize } = createCustomToolStreamTransformer(names, true);
    const chunk = (delta: unknown, finish_reason: string | null = null) =>
      transform(
        `data: ${JSON.stringify({ id: 'x', choices: [{ index: 0, delta, finish_reason }] })}`,
      );
    const out = [
      chunk({
        tool_calls: [{ index: 0, id: 'c', function: { name: 'ApplyPatch', arguments: '' } }],
      }),
      chunk({ tool_calls: [{ index: 0, function: { arguments: '{"input":' } }] }),
      chunk({ tool_calls: [{ index: 0, function: { arguments: '"a\\nb"}' } }] }),
      chunk({}, 'tool_calls'),
      finalize(),
    ].join('');
    const calls = out
      .split('\n\n')
      .filter((line) => line.startsWith('data: {'))
      .flatMap((line) => JSON.parse(line.slice(6)).choices[0].delta.tool_calls ?? []);
    expect(calls[0]).toMatchObject({ type: 'function', function: { name: 'ApplyPatch' } });
    expect(calls.map((call) => call.function?.arguments ?? '').join('')).toBe('a\nb');
  });

  it('keep their order when the whole call comes with the end of the turn', () => {
    const { transform } = createCustomToolStreamTransformer(names, true);
    const call = {
      index: 0,
      id: 'c',
      function: { name: 'ApplyPatch', arguments: '{"input":"p"}' },
    };
    const out = transform(
      `data: ${JSON.stringify({
        id: 'x',
        choices: [{ index: 0, delta: { tool_calls: [call] }, finish_reason: 'tool_calls' }],
        usage: { total_tokens: 1 },
      })}`,
    )!;
    const chunks = out
      .split('\n\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line.slice(6)));
    const fn = (chunk: any) => chunk.choices[0].delta.tool_calls?.[0].function;
    expect(chunks.map(fn)).toEqual([
      { name: 'ApplyPatch', arguments: '' },
      { arguments: 'p' },
      undefined,
    ]);
    expect(chunks.map((chunk) => chunk.choices[0].finish_reason)).toEqual([
      null,
      null,
      'tool_calls',
    ]);
    expect(chunks.map((chunk) => chunk.usage?.total_tokens)).toEqual([undefined, undefined, 1]);
  });
});
