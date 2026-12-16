import { describe, expect, it, vi, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import { emptyLiveState, type LiveAttempt, type LiveState } from 'thinker-shared';
import { ChatView, InspectorView } from '../../src/components/live-session/LiveSessionViews';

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
});
