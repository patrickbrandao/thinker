import type { RepairHints } from '../completion-repair';
import { createCompletionRepairStream, peekFirstSseJson } from '../completion-repair-stream';

const tools: RepairHints = {
  tools: new Map([['get_weather', { type: 'object', properties: { city: { type: 'string' } } }]]),
  wantsJson: false,
};

function chunk(delta: Record<string, unknown>, finish: string | null = null): string {
  return `data: ${JSON.stringify({
    id: 'c1',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'm',
    choices: [{ index: 0, delta, finish_reason: finish }],
  })}\n\n`;
}

async function run(parts: string[], hints?: RepairHints, maxEventSize?: number): Promise<string> {
  const encoder = new TextEncoder();
  const source = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const p of parts) controller.enqueue(encoder.encode(p));
      controller.close();
    },
  });
  const out = source.pipeThrough(createCompletionRepairStream(hints, maxEventSize));
  return new Response(out).text();
}

function events(text: string): Array<Record<string, any>> {
  return text
    .split('\n\n')
    .filter((e) => e.startsWith('data: ') && !e.includes('[DONE]'))
    .map((e) => JSON.parse(e.slice(6)));
}

function collect(text: string) {
  let content = '';
  let reasoning = '';
  const toolCalls: any[] = [];
  let finish: string | null = null;
  for (const e of events(text)) {
    for (const c of e.choices) {
      if (typeof c.delta?.content === 'string') content += c.delta.content;
      if (typeof c.delta?.reasoning_content === 'string') reasoning += c.delta.reasoning_content;
      if (Array.isArray(c.delta?.tool_calls)) toolCalls.push(...c.delta.tool_calls);
      if (c.finish_reason) finish = c.finish_reason;
    }
  }
  return { content, reasoning, toolCalls, finish };
}

describe('completion-repair-stream', () => {
  it('splits a <think> block cut across chunks', async () => {
    const text = await run([
      chunk({ role: 'assistant', content: '<thi' }),
      chunk({ content: 'nk>step one' }),
      chunk({ content: ' and two</th' }),
      chunk({ content: 'ink>\n\nAnswer' }),
      chunk({ content: ' here' }),
      chunk({}, 'stop'),
      'data: [DONE]\n\n',
    ]);
    expect(collect(text)).toMatchObject({
      content: 'Answer here',
      reasoning: 'step one and two',
      finish: 'stop',
    });
    expect(text.trimEnd().endsWith('data: [DONE]')).toBe(true);
  });

  it('passes plain text through unchanged', async () => {
    const parts = [chunk({ content: 'Hello' }), chunk({ content: ' world' }), chunk({}, 'stop')];
    expect(collect(await run(parts, tools))).toMatchObject({
      content: 'Hello world',
      toolCalls: [],
    });
  });

  it('rescues a text tool call into tool_calls and finish_reason tool_calls', async () => {
    const text = await run(
      [
        chunk({ content: 'Checking.<tool' }),
        chunk({ content: '_call>{"name":"get_weather",' }),
        chunk({ content: '"arguments":{"city":"Recife"}}</tool_call>' }),
        chunk({}, 'stop'),
        'data: [DONE]\n\n',
      ],
      tools,
    );
    const r = collect(text);
    expect(r.content).toBe('Checking.');
    expect(r.finish).toBe('tool_calls');
    expect(r.toolCalls).toHaveLength(1);
    expect(r.toolCalls[0].function).toEqual({
      name: 'get_weather',
      arguments: '{"city":"Recife"}',
    });
    // Chunks whose text was held are dropped, not sent with an empty delta.
    expect(
      events(text).some((e) =>
        e.choices.every((c: any) => Object.keys(c.delta).length === 0 && !c.finish_reason),
      ),
    ).toBe(false);
  });

  it('rescues a bare JSON call and keeps a non-call JSON answer', async () => {
    const call = collect(
      await run(
        [chunk({ content: '{"name":"get_weather","arguments":{"city":"X"}}' }), chunk({}, 'stop')],
        tools,
      ),
    );
    expect(call.toolCalls[0].function.name).toBe('get_weather');
    const plain = collect(
      await run([chunk({ content: '{"answer":42}' }), chunk({}, 'stop')], tools),
    );
    expect(plain).toMatchObject({ content: '{"answer":42}', toolCalls: [], finish: 'stop' });
  });

  it('leaves marker-like text alone without tools', async () => {
    const parts = [
      chunk({ content: '<tool_call>{"name":"get_weather"}</tool_call>' }),
      chunk({}, 'stop'),
    ];
    expect(collect(await run(parts)).content).toBe('<tool_call>{"name":"get_weather"}</tool_call>');
  });

  it('stops scanning once real tool calls arrive', async () => {
    const r = collect(
      await run(
        [
          chunk({ content: '<tool' }),
          chunk({
            tool_calls: [
              {
                index: 0,
                id: 't',
                type: 'function',
                function: { name: 'get_weather', arguments: '{}' },
              },
            ],
          }),
          chunk({}, 'tool_calls'),
        ],
        tools,
      ),
    );
    expect(r.content).toBe('<tool');
    expect(r.toolCalls).toHaveLength(1);
    expect(r.finish).toBe('tool_calls');
  });

  it('flushes held text when the stream ends without a finish chunk', async () => {
    expect(collect(await run([chunk({ content: 'ends <fun' })], tools)).content).toBe('ends <fun');
  });

  it('peekFirstSseJson finds the first event and replays every byte', async () => {
    const encoder = new TextEncoder();
    const raw = [': ping\n\n', chunk({ content: 'a' }), chunk({ content: 'b' })];
    const source = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const p of raw) controller.enqueue(encoder.encode(p));
        controller.close();
      },
    });
    const peek = await peekFirstSseJson(source, { timeoutMs: 1000 });
    expect(peek.first?.model).toBe('m');
    expect(await new Response(peek.stream).text()).toBe(raw.join(''));
  });

  it('splits an event that arrives in many pieces without re-splitting each one', async () => {
    const whole = chunk({ content: 'y'.repeat(100_000) });
    const parts: string[] = [];
    for (let i = 0; i < whole.length; i += 1000) parts.push(whole.slice(i, i + 1000));
    const split = jest.spyOn(String.prototype, 'split');
    const out = await run(parts);
    const bufferSplits = split.mock.calls.filter(
      ([sep]) => sep instanceof RegExp && sep.source === '\\r?\\n\\r?\\n',
    ).length;
    split.mockRestore();
    expect(collect(out).content).toBe('y'.repeat(100_000));
    expect(bufferSplits).toBeLessThanOrEqual(2);
  });

  it('fails the stream instead of holding an event without a boundary forever', async () => {
    const piece = 'x'.repeat(64 * 1024);
    const parts = ['data: {"choices":[{"delta":{"content":"'];
    for (let i = 0; i < 20; i++) parts.push(piece);
    await expect(run(parts)).rejects.toThrow('SSE buffer overflow');
  });

  it('lets an event that holds a generated image through when the route may send one', async () => {
    const url = `data:image/png;base64,${'A'.repeat(2 * 1024 * 1024)}`;
    const text = chunk({ images: [{ type: 'image_url', image_url: { url } }] });
    const parts = text.match(/[^]{1,65536}/g)!;
    const [event] = events(await run(parts, undefined, 4 * 1024 * 1024));
    expect(event.choices[0].delta.images[0].image_url.url).toHaveLength(url.length);
  });

  it('flushes buffered content incrementally once the tool buffer cap is exceeded', async () => {
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    const stream = createCompletionRepairStream(tools, undefined, 1024);
    const writer = stream.writable.getWriter();
    const reader = stream.readable.getReader();

    const received: string[] = [];
    const pump = (async () => {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        received.push(decoder.decode(value, { stream: true }));
      }
    })();

    await writer.write(encoder.encode(chunk({ content: '```json\n' })));
    await writer.write(encoder.encode(chunk({ content: 'a'.repeat(500) })));
    // Still under 1024-byte cap: held in buffer
    expect(received.join('')).toBe('');

    // Crosses 1024-byte cap: must flush immediately while stream is still open
    await writer.write(encoder.encode(chunk({ content: 'b'.repeat(600) })));
    await writer.write(encoder.encode(chunk({ content: 'c'.repeat(100) })));
    await writer.write(encoder.encode(chunk({}, 'stop')));
    await writer.close();
    await pump;

    const parsed = collect(received.join(''));
    expect(parsed.toolCalls).toEqual([]);
    expect(parsed.content).toBe('```json\n' + 'a'.repeat(500) + 'b'.repeat(600) + 'c'.repeat(100));
    expect(events(received.join('')).length).toBeGreaterThanOrEqual(3);
  });

  it('bails out of buffering immediately on non-JSON code fences and caps leading whitespace', async () => {
    // Non-JSON fence (```python\n) flushes right away without waiting for stream end
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    const stream = createCompletionRepairStream(tools);
    const writer = stream.writable.getWriter();
    const reader = stream.readable.getReader();

    const received: string[] = [];
    const pump = (async () => {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        received.push(decoder.decode(value, { stream: true }));
      }
    })();

    await writer.write(encoder.encode(chunk({ content: '```python\nprint(1)\n' })));
    await writer.write(encoder.encode(chunk({ content: 'print(2)\n```' })));
    await writer.write(encoder.encode(chunk({}, 'stop')));
    await writer.close();
    await pump;

    const out = events(received.join(''));
    expect(out[0].choices[0].delta.content).toBe('```python\nprint(1)\n');
    expect(collect(received.join('')).content).toBe('```python\nprint(1)\nprint(2)\n```');

    // Leading whitespace exceeding 256 bytes flushes without unbounded state.lead growth
    const spaces = ' '.repeat(600);
    const wsOut = collect(
      await run([chunk({ content: spaces }), chunk({ content: 'hi' }), chunk({}, 'stop')], tools),
    );
    expect(wsOut.content).toBe(spaces + 'hi');
  });

  it('still rescues explicit <tool_call> markers after a leading non-JSON code fence', async () => {
    const out = collect(
      await run(
        [
          chunk({ content: '```python\nprint(1)\n```' }),
          chunk({
            content:
              '\n<tool_call>{"name":"get_weather","arguments":{"city":"Recife"}}</tool_call>',
          }),
          chunk({}, 'stop'),
        ],
        tools,
      ),
    );
    expect(out.content).toBe('```python\nprint(1)\n```\n');
    expect(out.toolCalls).toHaveLength(1);
    expect(out.toolCalls[0].function.name).toBe('get_weather');
    expect(out.finish).toBe('tool_calls');
  });

  it('enforces aggregate buffer cap across multiple choices and bounds tracked choice indices', async () => {
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    const stream = createCompletionRepairStream(tools, undefined, 1024);
    const writer = stream.writable.getWriter();
    const reader = stream.readable.getReader();

    const received: string[] = [];
    const pump = (async () => {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        received.push(decoder.decode(value, { stream: true }));
      }
    })();

    // Choice 0 buffers 600 chars, choice 1 adds 600 chars -> aggregate exceeds 1024 -> choice 1 flushes immediately
    const c0 = `data: ${JSON.stringify({ id: '1', choices: [{ index: 0, delta: { content: '```json\n' + 'a'.repeat(592) }, finish_reason: null }] })}\n\n`;
    const c1 = `data: ${JSON.stringify({ id: '1', choices: [{ index: 1, delta: { content: '```json\n' + 'b'.repeat(592) }, finish_reason: null }] })}\n\n`;
    await writer.write(encoder.encode(c0));
    expect(received.join('')).toBe('');
    await writer.write(encoder.encode(c1));
    await writer.close();
    await pump;

    const allEvents = events(received.join(''));
    expect(
      allEvents.some(
        (e) => e.choices[0].index === 1 && e.choices[0].delta.content?.includes('b'.repeat(592)),
      ),
    ).toBe(true);
  });
});
