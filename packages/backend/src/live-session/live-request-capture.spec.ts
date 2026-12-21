import type { Logger } from '@nestjs/common';
import { ConversationTracker } from './live-conversation';
import { LiveRequestCapture } from './live-request-capture';
import type { LiveSessionEntry, LiveSessionHubService } from './live-session-hub.service';

describe('LiveRequestCapture', () => {
  function make(recording = true) {
    const emitted: Array<{ type: string; data: Record<string, unknown> }> = [];
    const hub = {
      emit: jest.fn((_entry: unknown, type: string, data: Record<string, unknown>) => {
        emitted.push({ type, data });
      }),
      customProviderNames: jest.fn(() => new Map<string, string>()),
    };
    const entry = {
      inFlight: 0,
      conversation: new ConversationTracker(),
    } as unknown as LiveSessionEntry;
    const logger = { warn: jest.fn() } as unknown as Logger;
    const capture = new LiveRequestCapture(
      hub as unknown as LiveSessionHubService,
      entry,
      {
        tenantId: 't1',
        agentName: 'bot',
        headers: {},
        requestId: 'req-1',
        apiMode: 'chat_completions',
        body: {},
        recording,
      },
      logger,
    );
    return { capture, hub, entry, logger, emitted };
  }

  it('tracks conversation diff, attempt lifecycle, streaming completion, and inFlight count', async () => {
    const { capture, entry, emitted } = make(true);
    expect(entry.inFlight).toBe(1);

    capture.recordConversation(
      { messages: [{ role: 'user', content: 'Hi there' }] },
      'chat_completions',
    );
    expect(
      emitted.some((e) => e.type === 'message.appended' || e.type === 'conversation.reset'),
    ).toBe(true);

    const ref = {
      id: 'att-1',
      attemptNumber: 1,
      startedAtMs: Date.now(),
      startedAt: new Date().toISOString(),
      pendingWrite: Promise.resolve(true),
    };
    capture.attemptStarted(ref, { provider: 'openai', model: 'gpt-4o', authType: 'api_key' });
    capture.attemptRequest(ref, {
      wireFormat: 'openai_chat_completions',
      requestBody: { model: 'gpt-4o', messages: [{ role: 'user', content: 'Hi there' }] },
      url: 'https://api.openai.com/v1/chat/completions?key=secret',
      headers: { Authorization: 'Bearer sk-secret' },
    });

    const proxyCap = capture.responseCapture(ref, undefined);
    proxyCap?.setJson({
      choices: [{ message: { role: 'assistant', content: 'Hello!' }, finish_reason: 'stop' }],
    });
    capture.completed(ref, { prompt_tokens: 5, completion_tokens: 2 }, null);

    const started = emitted.find((e) => e.type === 'request.started');
    expect(started?.data.endpoint).toBe('https://api.openai.com/v1/chat/completions?key=***');
    expect((started?.data.headers as Record<string, string>).authorization).toBe('Bearer ••••••••');
    expect(emitted.some((e) => e.type === 'request.completed')).toBe(true);

    capture.close();
    expect(entry.inFlight).toBe(0);
  });

  it('emits request.failed on attempt failure and closes cleanly on cancel', () => {
    const { capture, emitted } = make(false);
    const ref1 = {
      id: 'att-1',
      attemptNumber: 1,
      startedAtMs: Date.now(),
      startedAt: new Date().toISOString(),
      pendingWrite: Promise.resolve(true),
    };
    capture.attemptStarted(ref1, { provider: 'openai', model: 'gpt-4o', authType: 'api_key' });
    capture.failed(ref1, 502, '{"error":{"message":"upstream down"}}');
    expect(emitted.find((e) => e.type === 'request.failed')?.data).toMatchObject({
      status: 502,
      message: 'upstream down',
      next: 'give_up',
    });

    const ref2 = {
      id: 'att-2',
      attemptNumber: 2,
      startedAtMs: Date.now(),
      startedAt: new Date().toISOString(),
      pendingWrite: Promise.resolve(true),
    };
    capture.attemptStarted(ref2, { provider: 'anthropic', model: 'claude', authType: 'api_key' });
    capture.cancelled(ref2, { prompt_tokens: 4, completion_tokens: 1 });
    expect(emitted.find((e) => e.type === 'request.cancelled')?.data).toMatchObject({
      reason: 'client_closed',
    });
    capture.close();
  });

  it('disables itself with one warning when an internal error occurs and never throws to the proxy', () => {
    const { capture, hub, logger } = make(true);
    hub.emit.mockImplementationOnce(() => {
      throw new Error('hub boom');
    });
    expect(() =>
      capture.recordConversation(
        { messages: [{ role: 'user', content: 'Hi' }] },
        'chat_completions',
      ),
    ).not.toThrow();
    expect(logger.warn).toHaveBeenCalledTimes(1);
    // Subsequent calls are no-ops once disabled.
    capture.recordConversation(
      { messages: [{ role: 'user', content: 'Hi 2' }] },
      'chat_completions',
    );
    expect(hub.emit).toHaveBeenCalledTimes(1);
    capture.close();
  });

  it('completes with costUsd=null after the cost timeout when pricing hangs', async () => {
    jest.useFakeTimers();
    try {
      const { capture, emitted } = make(true);
      const ref = {
        id: 'att-cost-timeout',
        attemptNumber: 1,
        startedAtMs: Date.now(),
        startedAt: new Date().toISOString(),
        pendingWrite: Promise.resolve(true),
      };
      capture.attemptStarted(ref, { provider: 'openai', model: 'gpt-4o', authType: 'api_key' });
      const neverResolvingCost = new Promise<number | null>(() => undefined);
      capture.completed(ref, { prompt_tokens: 10, completion_tokens: 5 }, neverResolvingCost);

      expect(emitted.some((e) => e.type === 'request.completed')).toBe(false);

      await jest.advanceTimersByTimeAsync(2_100);

      const completed = emitted.find((e) => e.type === 'request.completed');
      expect(completed).toBeDefined();
      expect(completed?.data).toMatchObject({
        attemptId: 'req-1.1',
        costUsd: null,
      });
      capture.close();
    } finally {
      jest.useRealTimers();
    }
  });

  it('clears pending stream/start timers on dispose when capture turns off mid-flight', () => {
    jest.useFakeTimers();
    try {
      const { capture, hub, emitted } = make(true);
      const ref = {
        id: 'att-dispose',
        attemptNumber: 1,
        startedAtMs: Date.now(),
        startedAt: new Date().toISOString(),
        pendingWrite: Promise.resolve(true),
      };
      capture.attemptStarted(ref, { provider: 'openai', model: 'gpt-4o', authType: 'api_key' });
      capture.attemptRequest(ref, {
        wireFormat: 'openai_chat_completions',
        requestBody: { messages: [] },
        url: 'https://api.openai.com/v1/chat/completions',
        headers: {},
      });
      const cap = capture.responseCapture(ref, undefined);
      cap?.appendRaw('data: {"choices":[{"delta":{"content":"hel"}}]}\n\n');

      // Trigger an internal error during emit so guard() disables the capture and disposes taps.
      hub.emit.mockImplementationOnce(() => {
        throw new Error('forced failure');
      });
      capture.recordConversation(
        { messages: [{ role: 'user', content: 'boom' }] },
        'chat_completions',
      );

      const countAfterDisable = emitted.length;
      jest.advanceTimersByTime(5_000);
      expect(emitted.length).toBe(countAfterDisable);
      capture.close();
    } finally {
      jest.useRealTimers();
    }
  });
});
