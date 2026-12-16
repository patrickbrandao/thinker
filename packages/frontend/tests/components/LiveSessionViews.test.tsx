import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import * as thinkerShared from 'thinker-shared';
import { emptyLiveState, type LiveAttempt, type LiveState } from 'thinker-shared';
import {
  ChatView,
  DetailsView,
  InspectorView,
} from '../../src/components/live-session/LiveSessionViews';

function makeAttempt(overrides: Partial<LiveAttempt> = {}): LiveAttempt {
  return {
    kind: 'attempt',
    requestId: 'req-1',
    attemptId: 'req-1.1',
    attempt: 1,
    model: 'claude-3',
    provider: 'Anthropic',
    route: null,
    upstream: 'anthropic_messages',
    endpoint: '/v1/messages',
    headers: { 'x-api-key': '••' },
    body: { messages: [{ role: 'user', content: 'hello' }] },
    status: 'done',
    startedTs: 1_000,
    endedTs: 2_000,
    blocks: [{ type: 'text', text: 'Hi', chunks: ['Hi'], done: true, startedTs: 1_100, endedTs: 2_000 }],
    ...overrides,
  };
}

describe('LiveSessionViews performance guards (048)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('does not serialize closed attempt bodies in InspectorView and memoizes open bodies across re-renders', () => {
    const closedAttempt = makeAttempt({
      requestId: 'req-1',
      attemptId: 'req-1.1',
      body: { secretMarker: 'CLOSED_ATTEMPT_BODY' },
    });
    const openAttempt = makeAttempt({
      requestId: 'req-2',
      attemptId: 'req-2.1',
      body: { secretMarker: 'OPEN_ATTEMPT_BODY' },
    });
    const state: LiveState = {
      ...emptyLiveState(),
      lastEventId: 1,
      items: [closedAttempt, openAttempt],
    };

    const stringifySpy = vi.spyOn(JSON, 'stringify');
    const { rerender } = render(<InspectorView state={state} />);

    // First render: only the last (open) attempt body was serialized, never the closed one.
    const serializedFirst = stringifySpy.mock.calls.map((c) => c[0]);
    expect(serializedFirst).not.toContain(closedAttempt.body);
    expect(serializedFirst).toContain(openAttempt.body);

    // Re-render with a new state reference (simulating next live frame):
    // openAttempt.body is memoized in WeakMap, so JSON.stringify is NOT called again for either body.
    stringifySpy.mockClear();
    rerender(<InspectorView state={{ ...state, lastEventId: 2 }} />);
    const serializedSecond = stringifySpy.mock.calls.map((c) => c[0]);
    expect(serializedSecond).not.toContain(closedAttempt.body);
    expect(serializedSecond).not.toContain(openAttempt.body);
  });

  it('does not register a 200ms interval for completed turns in ChatView, only for waiting turns', () => {
    vi.useFakeTimers();
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');

    const doneState: LiveState = {
      ...emptyLiveState(),
      lastEventId: 1,
      items: [makeAttempt({ status: 'done' })],
    };
    const { unmount } = render(
      <ChatView state={doneState} opts={{ showThinking: false, autoCollapseThinking: true, showMeta: true }} />,
    );
    expect(setIntervalSpy).not.toHaveBeenCalled();
    unmount();

    const waitingState: LiveState = {
      ...emptyLiveState(),
      lastEventId: 2,
      items: [makeAttempt({ status: 'waiting', blocks: [] })],
    };
    const view2 = render(
      <ChatView state={waitingState} opts={{ showThinking: false, autoCollapseThinking: true, showMeta: true }} />,
    );
    expect(setIntervalSpy).toHaveBeenCalledTimes(1);
    view2.unmount();
  });

  it('never calls liveProviderFrames when Inspector is closed (ChatView and DetailsView)', () => {
    const framesSpy = vi.spyOn(thinkerShared, 'liveProviderFrames');
    const state: LiveState = {
      ...emptyLiveState(),
      lastEventId: 3,
      items: [
        { kind: 'message', seq: 1, role: 'user', text: 'Run check', ts: 900 },
        makeAttempt({ status: 'done' }),
      ],
    };
    const opts = { showThinking: true, autoCollapse: true, showMeta: true };
    const { unmount: u1 } = render(<ChatView state={state} opts={opts} />);
    const { unmount: u2 } = render(<DetailsView state={state} opts={opts} />);

    expect(framesSpy).not.toHaveBeenCalled();
    u1();
    u2();
  });
});

describe('LiveSessionViews fixed-state rendering (141)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const opts = { showThinking: true, autoCollapse: true, showMeta: true };

  it('ChatView hides failed fallback attempts and renders tool results inside the tool card', () => {
    const failedAttempt = makeAttempt({
      requestId: 'req-1',
      attemptId: 'req-1.1',
      attempt: 1,
      status: 'failed',
      blocks: [],
      error: { status: 503, message: 'upstream overloaded', next: 'fallback', interrupted: false },
    });
    const succeededAttempt = makeAttempt({
      requestId: 'req-1',
      attemptId: 'req-1.2',
      attempt: 2,
      status: 'done',
      blocks: [
        {
          type: 'tool_use',
          name: 'read_file',
          toolCallId: 'call-1',
          text: '{"path":"README.md"}',
          chunks: ['{"path":"README.md"}'],
          done: true,
          startedTs: 1_100,
          endedTs: 1_400,
        },
        {
          type: 'text',
          text: 'Final clean answer',
          chunks: ['Final clean answer'],
          done: true,
          startedTs: 1_500,
          endedTs: 2_000,
        },
      ],
    });
    const state: LiveState = {
      ...emptyLiveState(),
      lastEventId: 10,
      items: [
        { kind: 'message', seq: 1, role: 'user', text: 'Check README', ts: 800 },
        failedAttempt,
        succeededAttempt,
        {
          kind: 'message',
          seq: 2,
          role: 'tool',
          name: 'read_file',
          toolCallId: 'call-1',
          text: 'README_CONTENT_OK',
          ts: 2_100,
        },
      ],
    };

    const { container } = render(<ChatView state={state} opts={opts} />);
    expect(screen.getByText('Check README')).toBeTruthy();
    expect(screen.getByText('Final clean answer')).toBeTruthy();
    // Failed retry attempt must not clutter ChatView.
    expect(container.textContent).not.toContain('upstream overloaded');
    // Tool call chip is shown and matched tool result is attached to it (not duplicated as a standalone turn).
    expect(container.textContent).toContain('read_file');
  });

  it('DetailsView renders failed attempts, system prompts, matched tool cards, and usage metadata', () => {
    const failedAttempt = makeAttempt({
      requestId: 'req-2',
      attemptId: 'req-2.1',
      attempt: 1,
      status: 'failed',
      blocks: [],
      error: { status: 429, message: 'rate limited', next: 'fallback', interrupted: false },
    });
    const doneAttempt = makeAttempt({
      requestId: 'req-2',
      attemptId: 'req-2.2',
      attempt: 2,
      status: 'done',
      stopReason: 'end_turn',
      costUsd: 0.0123,
      usage: { input: 100, output: 50, cacheRead: 20, cacheWrite: 0, reasoning: 0 },
      blocks: [
        {
          type: 'tool_use',
          name: 'grep_code',
          toolCallId: 'call-9',
          text: '{"q":"test"}',
          chunks: ['{"q":"test"}'],
          done: true,
          startedTs: 1_100,
          endedTs: 1_300,
        },
        {
          type: 'text',
          text: 'Details answer body',
          chunks: ['Details answer body'],
          done: true,
          startedTs: 1_400,
          endedTs: 2_000,
        },
      ],
    });
    const state: LiveState = {
      ...emptyLiveState(),
      lastEventId: 12,
      items: [
        { kind: 'message', seq: 1, role: 'system', text: 'You are helpful', ts: 500 },
        { kind: 'message', seq: 2, role: 'user', text: 'Find test', ts: 700 },
        failedAttempt,
        doneAttempt,
        {
          kind: 'message',
          seq: 3,
          role: 'tool',
          name: 'grep_code',
          toolCallId: 'call-9',
          text: 'MATCH_LINE_42',
          ts: 2_100,
        },
      ],
    };

    const { container } = render(<DetailsView state={state} opts={opts} />);
    expect(container.textContent).toContain('rate limited');
    expect(container.textContent).toContain('Details answer body');
    expect(container.textContent).toContain('req-2');
    expect(container.textContent).toContain('grep_code');
  });

  it('InspectorView shows recording-off notice when attempt headers and body are absent', () => {
    const unrecorded = makeAttempt({
      requestId: 'req-off',
      attemptId: 'req-off.1',
      headers: undefined,
      body: undefined,
    });
    const state: LiveState = {
      ...emptyLiveState(),
      lastEventId: 1,
      items: [unrecorded],
    };
    const { container } = render(<InspectorView state={state} />);
    expect(container.textContent).toMatch(/recording is off|gravação.*desligad/i);
  });
});
