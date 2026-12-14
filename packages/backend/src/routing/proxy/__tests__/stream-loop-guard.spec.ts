import { RepetitionDetector } from '../stream-loop-guard';
import { handleStreamResponse } from '../proxy-response-handler';
import type { RoutingMeta } from '../proxy.service';
import type { ProviderAttemptRef } from '../proxy-types';

const LOOP = 'The quick brown fox jumps over the lazy dog, again and again. ';

/** Deterministic pseudo-random prose that never repeats a 16-gram. */
function prose(chars: number, seed = 7): string {
  const words = [
    'gateway',
    'routes',
    'every',
    'request',
    'to',
    'a',
    'provider',
    'and',
    'records',
    'tokens',
    'cost',
    'latency',
    'for',
    'the',
    'dashboard',
    'while',
    'agents',
    'stream',
    'answers',
    'quickly',
  ];
  let x = seed;
  let out = '';
  while (out.length < chars) {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0;
    out += `${words[x % words.length]}${x % 7 === 0 ? '. ' : ' '}`;
  }
  return out.slice(0, chars);
}

describe('RepetitionDetector (#766)', () => {
  it('trips on a passage repeated back to back', () => {
    const detector = new RepetitionDetector();
    const text = prose(3_000) + LOOP.repeat(200);
    let hit = null;
    for (let i = 0; i < text.length && !hit; i += 7) hit = detector.push(text.slice(i, i + 7));
    expect(hit).toEqual({ period: LOOP.length, repeats: expect.any(Number) });
    expect(hit!.repeats).toBeGreaterThanOrEqual(10);
    // 4000 repeated characters are needed: it trips around the 66th copy, not later.
    expect(hit!.repeats * LOOP.length).toBeLessThan(4_000 + LOOP.length * 2);
  });

  it('does not trip on long varied prose', () => {
    const detector = new RepetitionDetector();
    expect(detector.push(prose(200_000))).toBeNull();
  });

  it('does not trip on a long markdown table or zero-filled code', () => {
    const table =
      '| id | name | value |\n|----|------|-------|\n' + '| 0 | - | 0 |\n'.repeat(2_000);
    const zeros =
      'static const uint8_t buf[4096] = {\n' +
      '    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,\n'.repeat(1_000) +
      '};\n';
    const separators = '-'.repeat(10_000) + '\n'.repeat(10_000) + '=\n'.repeat(5_000);
    for (const text of [table, zeros, separators]) {
      expect(new RepetitionDetector().push(text)).toBeNull();
    }
  });

  it('does not trip on a short legitimate repetition', () => {
    // Ten identical bullet lines are a list, not a loop.
    const text =
      prose(2_000) + '- check the connection and retry later\n'.repeat(10) + prose(2_000);
    expect(new RepetitionDetector().push(text)).toBeNull();
  });

  it('gives the same answer however the text is chunked', () => {
    const text = prose(5_000) + LOOP.repeat(120);
    const whole = new RepetitionDetector().push(text);
    const chunked = new RepetitionDetector();
    let hit = null;
    for (let i = 0; i < text.length && !hit; i += 3) hit = chunked.push(text.slice(i, i + 3));
    expect(hit).toEqual(whole);
  });

  it('costs O(chunk), not O(text so far)', () => {
    const detector = new RepetitionDetector();
    const text = prose(2_000_000);
    const chunk = 16;
    const batch = 5_000; // 80k characters per measured batch
    const timeBatch = (from: number): number => {
      const start = process.hrtime.bigint();
      for (let i = 0; i < batch; i++) {
        const at = from + i * chunk;
        detector.push(text.slice(at, at + chunk));
      }
      return Number(process.hrtime.bigint() - start);
    };
    timeBatch(0); // warm up the JIT
    const early = timeBatch(batch * chunk);
    // Skip ahead: feed ~1.6M characters, then time a batch of the same size.
    for (let at = 2 * batch * chunk; at < text.length - batch * chunk; at += 65_536) {
      detector.push(text.slice(at, Math.min(at + 65_536, text.length - batch * chunk)));
    }
    const late = timeBatch(text.length - batch * chunk);
    expect(detector.detected).toBeNull();
    // Linear in the text would make the late batch ~20x slower; allow noise.
    expect(late).toBeLessThan(early * 5 + 5_000_000);
  });
});

// ── Clean close per client protocol ──

function mockRes() {
  const written: string[] = [];
  const res = {
    statusCode: 200,
    writableEnded: false,
    setHeader: jest.fn(),
    flushHeaders: jest.fn(),
    write: jest.fn((chunk: string | Buffer) => {
      written.push(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
      return true;
    }),
    end: jest.fn(() => {
      res.writableEnded = true;
    }),
  };
  return { res, output: () => written.join('') };
}

/** Upstream SSE split at odd byte boundaries, with a spy on cancellation. */
function upstream(events: string[]) {
  const bytes = new TextEncoder().encode(events.join(''));
  const cancel = jest.fn();
  let offset = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= bytes.length) {
        controller.close();
        return;
      }
      controller.enqueue(bytes.slice(offset, offset + 37));
      offset += 37;
    },
    cancel,
  });
  return { body, cancel };
}

/** `LOOP` split in 6-character deltas, repeated `copies` times. */
function loopDeltas(copies: number): string[] {
  const text = LOOP.repeat(copies);
  const out: string[] = [];
  for (let i = 0; i < text.length; i += 6) out.push(text.slice(i, i + 6));
  return out;
}

const sse = (data: object, event?: string) =>
  `${event ? `event: ${event}\n` : ''}data: ${JSON.stringify(data)}\n\n`;

function chatUpstream(copies = 400): string[] {
  return loopDeltas(copies).map((content) =>
    sse({
      id: 'chatcmpl-1',
      object: 'chat.completion.chunk',
      created: 1,
      model: 'gpt-4o',
      choices: [{ index: 0, delta: { content }, finish_reason: null }],
    }),
  );
}

/** Every SSE event of the client output, parsed; fails on a torn event. */
function events(output: string): Array<{ event?: string; data: unknown }> {
  expect(output.endsWith('\n\n')).toBe(true);
  return output
    .split('\n\n')
    .filter(Boolean)
    .map((block) => {
      const lines = block.split('\n');
      const event = lines.find((l) => l.startsWith('event: '))?.slice(7);
      const data = lines
        .filter((l) => l.startsWith('data: '))
        .map((l) => l.slice(6))
        .join('\n');
      return { event, data: data === '[DONE]' ? '[DONE]' : JSON.parse(data) };
    });
}

function attempt(): ProviderAttemptRef {
  return {
    id: 'att-1',
    attemptNumber: 1,
    startedAtMs: Date.now(),
    startedAt: new Date().toISOString(),
    pendingWrite: Promise.resolve(true),
    timing: { sentAtMs: Date.now(), chunks: 0, bytes: 0 },
  };
}

function meta(ref: ProviderAttemptRef): RoutingMeta {
  return {
    tier: 'standard',
    model: 'gpt-4o',
    provider: 'openai',
    confidence: 1,
    reason: 'test',
    attempt: ref,
  } as unknown as RoutingMeta;
}

const providerClient = {
  createAnthropicStreamTransformer: () => Object.assign(() => null, { partialUsage: () => null }),
} as never;

async function run(
  apiMode: 'chat_completions' | 'messages' | 'responses',
  upstreamEvents: string[],
  flags: { isAnthropic?: boolean; isResponses?: boolean } = {},
  guard = true,
) {
  const { res, output } = mockRes();
  const { body, cancel } = upstream(upstreamEvents);
  const ref = attempt();
  const usage = await handleStreamResponse(
    res as never,
    {
      response: new Response(body, { headers: { 'content-type': 'text/event-stream' } }),
      isGoogle: false,
      isAnthropic: flags.isAnthropic ?? false,
      isChatGpt: false,
      isResponses: flags.isResponses ?? false,
      streamLoopGuard: guard,
    } as never,
    meta(ref),
    {},
    providerClient,
    undefined,
    undefined,
    undefined,
    apiMode,
  );
  return { out: output(), cancel, usage, ref, res };
}

describe('loop guard clean close (#766)', () => {
  it('chat: ends with a length finish and [DONE], whole events only', async () => {
    const { out, cancel, usage, ref, res } = await run('chat_completions', chatUpstream());
    const parsed = events(out);
    expect(parsed[parsed.length - 1].data).toBe('[DONE]');
    expect(parsed[parsed.length - 2].data).toMatchObject({
      id: 'chatcmpl-1',
      choices: [{ index: 0, delta: {}, finish_reason: 'length' }],
    });
    expect(cancel).toHaveBeenCalled();
    expect(res.end).toHaveBeenCalled();
    // Cut well before the 400 copies the provider would have sent.
    expect(out.length).toBeLessThan(chatUpstream().join('').length / 2);
    expect(usage?.completion_tokens).toBeGreaterThan(0);
    expect(ref.timing?.loopCut).toMatchObject({ period: LOOP.length });
  });

  it('chat: leaves a stream alone when the guard is off', async () => {
    const all = [
      ...chatUpstream(80),
      sse({
        id: 'chatcmpl-1',
        object: 'chat.completion.chunk',
        choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
      }),
      'data: [DONE]\n\n',
    ];
    const { out, cancel, ref } = await run('chat_completions', all, {}, false);
    expect(out).toBe(all.join(''));
    expect(cancel).not.toHaveBeenCalled();
    expect(ref.timing?.loopCut).toBeUndefined();
  });

  it('messages (Anthropic passthrough): closes the open block with max_tokens', async () => {
    const upstreamEvents = [
      sse(
        {
          type: 'message_start',
          message: {
            id: 'msg_1',
            type: 'message',
            role: 'assistant',
            model: 'claude',
            content: [],
            usage: { input_tokens: 10, output_tokens: 1 },
          },
        },
        'message_start',
      ),
      sse(
        { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
        'content_block_start',
      ),
      ...loopDeltas(400).map((text) =>
        sse(
          { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
          'content_block_delta',
        ),
      ),
    ];
    const { out, cancel } = await run('messages', upstreamEvents, { isAnthropic: true });
    const parsed = events(out);
    expect(parsed.slice(-3)).toEqual([
      { event: 'content_block_stop', data: { type: 'content_block_stop', index: 0 } },
      {
        event: 'message_delta',
        data: {
          type: 'message_delta',
          delta: { stop_reason: 'max_tokens', stop_sequence: null },
          usage: { output_tokens: expect.any(Number) },
        },
      },
      { event: 'message_stop', data: { type: 'message_stop' } },
    ]);
    expect(cancel).toHaveBeenCalled();
  });

  it('messages (translated from chat): the converter closes with max_tokens', async () => {
    const { out } = await run('messages', chatUpstream());
    const parsed = events(out);
    const delta = parsed.find((e) => e.event === 'message_delta');
    expect(delta?.data).toMatchObject({ delta: { stop_reason: 'max_tokens' } });
    expect(parsed[parsed.length - 1].event).toBe('message_stop');
  });

  it('responses (native passthrough): closes the item and ends with response.incomplete', async () => {
    let seq = 0;
    const ev = (type: string, body: object) => sse({ type, sequence_number: seq++, ...body }, type);
    const upstreamEvents = [
      ev('response.created', {
        response: { id: 'resp_1', object: 'response', status: 'in_progress', output: [] },
      }),
      ev('response.output_item.added', {
        output_index: 0,
        item: {
          id: 'msg_1',
          type: 'message',
          role: 'assistant',
          status: 'in_progress',
          content: [],
        },
      }),
      ev('response.content_part.added', {
        item_id: 'msg_1',
        output_index: 0,
        content_index: 0,
        part: { type: 'output_text', text: '', annotations: [] },
      }),
      ...loopDeltas(400).map((delta) =>
        ev('response.output_text.delta', {
          item_id: 'msg_1',
          output_index: 0,
          content_index: 0,
          delta,
        }),
      ),
    ];
    const { out, cancel } = await run('responses', upstreamEvents, { isResponses: true });
    const parsed = events(out);
    const tail = parsed.slice(-4).map((e) => e.event);
    expect(tail).toEqual([
      'response.output_text.done',
      'response.content_part.done',
      'response.output_item.done',
      'response.incomplete',
    ]);
    const sequence = parsed.map((e) => (e.data as { sequence_number: number }).sequence_number);
    expect(sequence).toEqual(sequence.map((_, i) => i));
    const done = parsed[parsed.length - 2].data as { item: { content: Array<{ text: string }> } };
    const streamed = parsed
      .filter((e) => e.event === 'response.output_text.delta')
      .map((e) => (e.data as { delta: string }).delta)
      .join('');
    expect(done.item.content[0].text).toBe(streamed);
    expect(parsed[parsed.length - 1].data).toMatchObject({
      response: {
        id: 'resp_1',
        status: 'incomplete',
        incomplete_details: { reason: 'max_output_tokens' },
        output: [{ id: 'msg_1', status: 'incomplete' }],
      },
    });
    expect(cancel).toHaveBeenCalled();
  });

  it('responses (translated from chat): the converter ends with response.incomplete', async () => {
    const { out } = await run('responses', chatUpstream());
    const parsed = events(out.replace(/data: \[DONE\]\n\n$/, ''));
    expect(parsed[parsed.length - 1]).toMatchObject({
      event: 'response.incomplete',
      data: { response: { incomplete_details: { reason: 'max_output_tokens' } } },
    });
  });
});
