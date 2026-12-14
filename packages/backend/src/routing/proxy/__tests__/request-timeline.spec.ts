import {
  attemptDurationMs,
  attemptTtftMs,
  buildRequestTimeline,
  markProviderSent,
  timeProviderResponse,
} from '../request-timeline';
import { tokensPerSecond } from '../../../analytics/services/query-helpers';
import type { ProviderAttemptRef } from '../proxy-types';

function attemptRef(n: number, startedAtMs: number): ProviderAttemptRef {
  return {
    id: `a${n}`,
    attemptNumber: n,
    startedAtMs,
    startedAt: new Date(startedAtMs).toISOString(),
    pendingWrite: Promise.resolve(true),
  };
}

describe('request timeline', () => {
  it('records header, first and last chunk marks as the body is read', async () => {
    const attempt = attemptRef(1, Date.now());
    markProviderSent(attempt);
    const upstream = new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode('data: {"a":1}\n\n'));
          c.enqueue(new TextEncoder().encode('data: {"b":2}\n\n'));
          c.close();
        },
      }),
      { status: 200, headers: { 'content-type': 'text/event-stream' } },
    );
    const timed = timeProviderResponse(upstream, attempt);
    expect(timed.status).toBe(200);
    expect(timed.headers.get('content-type')).toBe('text/event-stream');
    expect(await timed.text()).toBe('data: {"a":1}\n\ndata: {"b":2}\n\n');
    expect(attempt.timing).toMatchObject({ status: 200, chunks: 2, bytes: 30 });
    expect(attempt.timing!.firstChunkAtMs).toBeGreaterThanOrEqual(attempt.timing!.sentAtMs!);
    expect(attempt.timing!.lastChunkAtMs).toBeGreaterThanOrEqual(attempt.timing!.firstChunkAtMs!);
  });

  it('orders events across attempts and marks a failed fetch', () => {
    const failed = attemptRef(1, 1_010);
    failed.timing = { sentAtMs: 1_012, chunks: 0, bytes: 0 };
    failed.completedAtMs = 1_200;
    const ok = attemptRef(2, 1_210);
    ok.timing = {
      sentAtMs: 1_211,
      responseAtMs: 1_400,
      status: 200,
      firstChunkAtMs: 1_401,
      lastChunkAtMs: 1_900,
      chunks: 12,
      bytes: 3_000,
    };
    const timeline = buildRequestTimeline({
      receivedAtMs: 1_000,
      attempts: [
        { ref: ok, start: { provider: 'anthropic', model: 'claude' } },
        { ref: failed, start: { provider: 'openai', model: 'gpt' } },
      ],
      responseStartedAtMs: 1_402,
      responseCompletedAtMs: 1_905,
    });
    expect(timeline.events.map((e) => [e.type, e.at, e.attempt])).toEqual([
      ['received', 1_000, undefined],
      ['provider_request', 1_012, 1],
      ['provider_error', 1_200, 1],
      ['provider_request', 1_211, 2],
      ['provider_response', 1_400, 2],
      ['first_chunk', 1_401, 2],
      ['response_started', 1_402, undefined],
      ['last_chunk', 1_900, 2],
      ['response_completed', 1_905, undefined],
    ]);
  });

  describe('time to first token (#756)', () => {
    function body(chunks: string[], contentType: string): Response {
      return new Response(
        new ReadableStream({
          start(c) {
            for (const chunk of chunks) c.enqueue(new TextEncoder().encode(chunk));
            c.close();
          },
        }),
        { status: 200, headers: { 'content-type': contentType } },
      );
    }

    it('marks the first SSE data event, not a keep-alive comment', async () => {
      const attempt = attemptRef(1, Date.now());
      markProviderSent(attempt);
      const nowSpy = jest.spyOn(Date, 'now');
      const sent = attempt.timing!.sentAtMs!;
      nowSpy
        .mockReturnValueOnce(sent + 100) // headers
        .mockReturnValueOnce(sent + 150) // ': OPENROUTER PROCESSING'
        .mockReturnValueOnce(sent + 900) // first data event
        .mockReturnValueOnce(sent + 2_900); // last chunk
      try {
        const timed = timeProviderResponse(
          body(
            [': OPENROUTER PROCESSING\n\n', 'data: {"a":1}\n\n', 'data: {"b":2}\n\n'],
            'text/event-stream',
          ),
          attempt,
        );
        await timed.text();
      } finally {
        nowSpy.mockRestore();
      }
      expect(attempt.timing!.firstChunkAtMs).toBe(sent + 150);
      expect(attempt.timing!.firstContentAtMs).toBe(sent + 900);
      expect(attemptTtftMs(attempt)).toBe(900);
      // The attempt lasts until its last chunk, not until headers arrived.
      attempt.completedAtMs = sent + 100;
      expect(attemptDurationMs(attempt)).toBe(sent + 2_900 - attempt.startedAtMs);
    });

    it('also takes an `event:` line as the first event', async () => {
      const attempt = attemptRef(1, Date.now());
      markProviderSent(attempt);
      await timeProviderResponse(
        body(['event: message_start\ndata: {}\n\n'], 'text/event-stream'),
        attempt,
      ).text();
      expect(attempt.timing!.firstContentAtMs).toBeDefined();
      expect(attemptTtftMs(attempt)).toBeGreaterThanOrEqual(0);
    });

    it('leaves the TTFT null for a JSON (non-streamed) answer', async () => {
      const attempt = attemptRef(1, Date.now());
      markProviderSent(attempt);
      await timeProviderResponse(
        body(['{"choices":[{"message":{"content":"data: hi\\nevent: x"}}]}'], 'application/json'),
        attempt,
      ).text();
      expect(attempt.timing!.firstContentAtMs).toBeUndefined();
      expect(attemptTtftMs(attempt)).toBeNull();
    });

    it('derives tokens per second from the time after the first token', () => {
      // 400 tokens over 2000 ms of generation (duration 2500 - ttft 500).
      expect(tokensPerSecond(400, 2_500, 500)).toBe(200);
      expect(tokensPerSecond(100, 3_000, 1_000)).toBe(50);
      expect(tokensPerSecond(400, 2_500, null)).toBeNull();
      expect(tokensPerSecond(1, 2_500, 500)).toBeNull();
      // One burst: generation shorter than 50 ms is not a rate.
      expect(tokensPerSecond(400, 520, 500)).toBeNull();
    });

    it('puts a loop cut on the timeline', () => {
      const ok = attemptRef(1, 1_000);
      ok.timing = {
        sentAtMs: 1_001,
        firstChunkAtMs: 1_100,
        lastChunkAtMs: 1_500,
        loopCut: { atMs: 1_499, period: 60, repeats: 70 },
        chunks: 3,
        bytes: 10,
      };
      const timeline = buildRequestTimeline({
        receivedAtMs: 1_000,
        attempts: [{ ref: ok, start: { provider: 'ollama', model: 'qwen' } }],
      });
      expect(timeline.events.find((e) => e.type === 'loop_cut')).toEqual({
        type: 'loop_cut',
        at: 1_499,
        attempt: 1,
        provider: 'ollama',
        model: 'qwen',
        period: 60,
        repeats: 70,
      });
    });
  });
});
