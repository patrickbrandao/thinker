import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Each test does `vi.resetModules()` + `await import(...)`, which re-transforms
// the sse module; under heavy parallel-suite load that occasionally exceeds the
// default 5s test timeout. Give the suite headroom so it doesn't flake on load.
describe('sse', { timeout: 20000 }, () => {
  let mockEventSource: any;

  function getHandler(type: string) {
    return mockEventSource.addEventListener.mock.calls.find((c: any[]) => c[0] === type)?.[1];
  }

  beforeEach(() => {
    mockEventSource = {
      addEventListener: vi.fn(),
      close: vi.fn(),
    };
    // Must be a `function` (not an arrow): the source does `new EventSource(...)`,
    // and vitest 4 constructs the mock implementation — arrows can't be `new`ed.
    vi.stubGlobal(
      'EventSource',
      vi.fn(function (this: unknown) {
        return mockEventSource;
      }),
    );
    vi.resetModules();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('creates EventSource with correct URL', async () => {
    const { connectSse } = await import('../../src/services/sse');
    connectSse();
    expect(EventSource).toHaveBeenCalledWith('/api/v1/events');
  });

  it('appends ?organization= when an active organization is pinned', async () => {
    const { connectSse } = await import('../../src/services/sse');
    connectSse('org-42');
    expect(EventSource).toHaveBeenCalledWith('/api/v1/events?organization=org-42');
  });

  it('returns a cleanup function that closes the connection', async () => {
    const { connectSse } = await import('../../src/services/sse');
    const cleanup = connectSse();
    cleanup();
    expect(mockEventSource.close).toHaveBeenCalled();
  });

  it("does not register a legacy 'ping' listener", async () => {
    const { connectSse } = await import('../../src/services/sse');
    connectSse();
    expect(getHandler('ping')).toBeUndefined();
  });

  it('refreshes messages after 500ms and analytics after the 30s cache TTL', async () => {
    vi.useFakeTimers();
    const { connectSse, pingCount, messagePing, analyticsPing } =
      await import('../../src/services/sse');
    connectSse();
    const handler = getHandler('message');
    expect(handler).toBeDefined();
    const beforePing = pingCount();
    const beforeMessage = messagePing();
    const beforeAnalytics = analyticsPing();
    handler();
    expect(pingCount()).toBe(beforePing + 1);
    expect(messagePing()).toBe(beforeMessage);
    expect(analyticsPing()).toBe(beforeAnalytics);
    vi.advanceTimersByTime(500);
    expect(messagePing()).toBe(beforeMessage + 1);
    expect(analyticsPing()).toBe(beforeAnalytics);
    vi.advanceTimersByTime(29_500);
    expect(analyticsPing()).toBe(beforeAnalytics + 1);
  });

  it('coalesces message and analytics bursts at their separate cadences', async () => {
    vi.useFakeTimers();
    const { connectSse, messagePing, analyticsPing } = await import('../../src/services/sse');
    connectSse();
    const handler = getHandler('message');
    const beforeMessage = messagePing();
    const beforeAnalytics = analyticsPing();
    // Five events inside 100ms collapse into one scheduled bump.
    for (let i = 0; i < 5; i++) handler();
    vi.advanceTimersByTime(100);
    expect(messagePing()).toBe(beforeMessage);
    vi.advanceTimersByTime(400);
    expect(messagePing()).toBe(beforeMessage + 1);
    // A later event opens a fresh window.
    handler();
    vi.advanceTimersByTime(500);
    expect(messagePing()).toBe(beforeMessage + 2);
    expect(analyticsPing()).toBe(beforeAnalytics);
    vi.advanceTimersByTime(29_000);
    expect(analyticsPing()).toBe(beforeAnalytics + 1);
  });

  it('clears pending message and analytics bump timers on cleanup', async () => {
    vi.useFakeTimers();
    const { connectSse, messagePing, analyticsPing } = await import('../../src/services/sse');
    const cleanup = connectSse();
    const handler = getHandler('message');
    const beforeMessage = messagePing();
    const beforeAnalytics = analyticsPing();
    handler();
    cleanup();
    vi.advanceTimersByTime(30_000);
    // Neither scheduled bump may fire after cleanup.
    expect(messagePing()).toBe(beforeMessage);
    expect(analyticsPing()).toBe(beforeAnalytics);
    expect(mockEventSource.close).toHaveBeenCalled();
  });

  it('increments agentPing AND pingCount without scheduling message analytics', async () => {
    vi.useFakeTimers();
    const { connectSse, pingCount, agentPing, messagePing, analyticsPing } =
      await import('../../src/services/sse');
    connectSse();
    const handler = getHandler('agent');
    expect(handler).toBeDefined();
    const beforePing = pingCount();
    const beforeAgent = agentPing();
    const beforeMessage = messagePing();
    const beforeAnalytics = analyticsPing();
    handler();
    expect(agentPing()).toBe(beforeAgent + 1);
    expect(pingCount()).toBe(beforePing + 1);
    // 'agent' must NOT schedule either message-derived bump.
    vi.advanceTimersByTime(30_000);
    expect(messagePing()).toBe(beforeMessage);
    expect(analyticsPing()).toBe(beforeAnalytics);
  });

  it("increments routingPing AND pingCount on 'routing' event without invalidating message/analytics", async () => {
    vi.useFakeTimers();
    const { connectSse, pingCount, routingPing, messagePing, analyticsPing } =
      await import('../../src/services/sse');
    connectSse();
    const handler = getHandler('routing');
    expect(handler).toBeDefined();
    const beforePing = pingCount();
    const beforeRouting = routingPing();
    const beforeMessage = messagePing();
    const beforeAnalytics = analyticsPing();
    handler();
    expect(routingPing()).toBe(beforeRouting + 1);
    expect(pingCount()).toBe(beforePing + 1);
    vi.advanceTimersByTime(30_000);
    expect(messagePing()).toBe(beforeMessage);
    expect(analyticsPing()).toBe(beforeAnalytics);
  });
});

// SSE-driven SWR cache invalidation. These tests mock the cache + routing modules
// so they can assert (a) the right key group is invalidated for each event and
// (b) the invalidation runs BEFORE the corresponding ping signal is bumped — the
// ordering that keeps live dashboard updates working with caching in place.
describe('sse cache invalidation', () => {
  let mockEventSource: any;
  const invalidateAll = vi.fn();
  const invalidateGroup = vi.fn();
  const invalidateCustomProvidersCache = vi.fn();
  // Records the order of invalidateGroup vs ping-bump observations.
  let order: string[] = [];

  function getHandler(type: string) {
    return mockEventSource.addEventListener.mock.calls.find((c: any[]) => c[0] === type)?.[1];
  }

  beforeEach(() => {
    order = [];
    mockEventSource = { addEventListener: vi.fn(), close: vi.fn() };
    // Must be a `function` (not an arrow): the source does `new EventSource(...)`,
    // and vitest 4 constructs the mock implementation — arrows can't be `new`ed.
    vi.stubGlobal(
      'EventSource',
      vi.fn(function (this: unknown) {
        return mockEventSource;
      }),
    );
    vi.resetModules();
    invalidateAll.mockReset();
    invalidateGroup.mockReset();
    invalidateCustomProvidersCache.mockReset();
    invalidateGroup.mockImplementation((g: string) => order.push(`invalidate:${g}`));
    vi.doMock('../../src/services/api/cache.js', () => ({
      DEFAULT_TTL_MS: 30_000,
      invalidateAll,
      invalidateGroup,
    }));
    vi.doMock('../../src/services/api/routing.js', () => ({
      invalidateCustomProvidersCache,
    }));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.doUnmock('../../src/services/api/cache.js');
    vi.doUnmock('../../src/services/api/routing.js');
  });

  it("invalidates the 'message' group BEFORE bumping messagePing", async () => {
    vi.useFakeTimers();
    const { connectSse, messagePing } = await import('../../src/services/sse');
    connectSse();
    const handler = getHandler('message');
    const before = messagePing();
    handler();
    // The coalesced bump (and its invalidation) fire after 500ms.
    vi.advanceTimersByTime(500);
    expect(messagePing()).toBe(before + 1);
    // Invalidation happened, targeting the message group.
    expect(invalidateGroup).toHaveBeenCalledWith('message');
    // And it happened inside the same tick, before the signal observers run.
    expect(order[0]).toBe('invalidate:message');
  });

  it("invalidates the 'analytics' group BEFORE the slower analyticsPing", async () => {
    vi.useFakeTimers();
    const { connectSse, analyticsPing } = await import('../../src/services/sse');
    connectSse();
    const handler = getHandler('message');
    const before = analyticsPing();
    handler();
    vi.advanceTimersByTime(29_999);
    expect(analyticsPing()).toBe(before);
    expect(invalidateGroup).not.toHaveBeenCalledWith('analytics');
    vi.advanceTimersByTime(1);
    expect(analyticsPing()).toBe(before + 1);
    expect(invalidateGroup).toHaveBeenCalledWith('analytics');
    expect(order.at(-1)).toBe('invalidate:analytics');
  });

  it("invalidates the 'agent' group BEFORE bumping agentPing", async () => {
    const { connectSse, agentPing } = await import('../../src/services/sse');
    connectSse();
    const handler = getHandler('agent');
    const before = agentPing();
    // The invalidate spy records its call; capture the ping value at call time.
    invalidateGroup.mockImplementation((g: string) => {
      order.push(`invalidate:${g}@ping=${agentPing()}`);
    });
    handler();
    expect(agentPing()).toBe(before + 1);
    // Invalidation observed the pre-bump ping value → it ran first.
    expect(order[0]).toBe(`invalidate:agent@ping=${before}`);
  });

  it('invalidates routing group AND custom-providers cache BEFORE bumping routingPing', async () => {
    const { connectSse, routingPing } = await import('../../src/services/sse');
    connectSse();
    const handler = getHandler('routing');
    const before = routingPing();
    invalidateGroup.mockImplementation((g: string) => {
      order.push(`invalidate:${g}@ping=${routingPing()}`);
    });
    invalidateCustomProvidersCache.mockImplementation(() => {
      order.push(`custom@ping=${routingPing()}`);
    });
    handler();
    expect(routingPing()).toBe(before + 1);
    // Both invalidations ran before the ping bump.
    expect(invalidateGroup).toHaveBeenCalledWith('routing');
    expect(invalidateCustomProvidersCache).toHaveBeenCalled();
    expect(order).toEqual([`invalidate:routing@ping=${before}`, `custom@ping=${before}`]);
  });

  it('clears pending message and analytics timers on cleanup without invalidating', async () => {
    vi.useFakeTimers();
    const { connectSse, messagePing, analyticsPing } = await import('../../src/services/sse');
    const cleanup = connectSse();
    const handler = getHandler('message');
    const before = messagePing();
    const beforeAnalytics = analyticsPing();
    handler();
    cleanup();
    vi.advanceTimersByTime(30_000);
    // Neither the bump nor its invalidation fire after cleanup.
    expect(messagePing()).toBe(before);
    expect(analyticsPing()).toBe(beforeAnalytics);
    expect(invalidateGroup).not.toHaveBeenCalled();
  });

  it('reconnects with exponential backoff when EventSource transitions to CLOSED (e.g. HTTP 502) and invalidates all caches on reopen', async () => {
    vi.useFakeTimers();
    const instances: Array<{
      url: string;
      readyState: number;
      listeners: Record<string, () => void>;
      addEventListener: ReturnType<typeof vi.fn>;
      close: ReturnType<typeof vi.fn>;
    }> = [];
    const FakeEventSource = Object.assign(
      vi.fn(function (this: unknown, url: string) {
        const listeners: Record<string, () => void> = {};
        const inst = {
          url,
          readyState: 1,
          listeners,
          addEventListener: vi.fn((type: string, cb: () => void) => {
            listeners[type] = cb;
          }),
          close: vi.fn(),
        };
        instances.push(inst);
        return inst;
      }),
      { CONNECTING: 0, OPEN: 1, CLOSED: 2 },
    );
    vi.stubGlobal('EventSource', FakeEventSource);

    const { connectSse, pingCount, messagePing, analyticsPing, agentPing, routingPing } =
      await import('../../src/services/sse');
    const cleanup = connectSse('org-1');
    expect(instances).toHaveLength(1);

    // Initial open should NOT invalidate caches.
    instances[0].listeners.open();
    expect(invalidateAll).not.toHaveBeenCalled();

    // Simulate HTTP 502: browser puts EventSource into CLOSED state.
    instances[0].readyState = FakeEventSource.CLOSED;
    instances[0].listeners.error();
    expect(instances[0].close).toHaveBeenCalledTimes(1);

    // First retry after 1s.
    vi.advanceTimersByTime(999);
    expect(instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(instances).toHaveLength(2);
    expect(instances[1].url).toBe('/api/v1/events?organization=org-1');

    // Second failure -> 2s backoff.
    instances[1].readyState = FakeEventSource.CLOSED;
    instances[1].listeners.error();
    vi.advanceTimersByTime(1_999);
    expect(instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(instances).toHaveLength(3);

    // Reopen triggers full cache invalidation + all ping bumps and resets backoff.
    const before = {
      ping: pingCount(),
      msg: messagePing(),
      ana: analyticsPing(),
      agent: agentPing(),
      routing: routingPing(),
    };
    instances[2].listeners.open();
    expect(invalidateAll).toHaveBeenCalledTimes(1);
    expect(invalidateCustomProvidersCache).toHaveBeenCalledTimes(1);
    expect(pingCount()).toBe(before.ping + 1);
    expect(messagePing()).toBe(before.msg + 1);
    expect(analyticsPing()).toBe(before.ana + 1);
    expect(agentPing()).toBe(before.agent + 1);
    expect(routingPing()).toBe(before.routing + 1);

    // Backoff was reset to 1s after successful open; cleanup cancels pending timer.
    instances[2].readyState = FakeEventSource.CLOSED;
    instances[2].listeners.error();
    cleanup();
    vi.advanceTimersByTime(30_000);
    expect(instances).toHaveLength(3);
  });

  it('defers SSE pings while document.hidden is true and flushes once when visible again', async () => {
    vi.useFakeTimers();
    let hidden = true;
    const origHidden = Object.getOwnPropertyDescriptor(document, 'hidden');
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => hidden,
    });
    try {
      const { connectSse, pingCount, messagePing, analyticsPing, agentPing, routingPing } =
        await import('../../src/services/sse');
      const cleanup = connectSse();
      const before = {
        ping: pingCount(),
        msg: messagePing(),
        ana: analyticsPing(),
        agent: agentPing(),
        routing: routingPing(),
      };

      // Multiple events arrive while the tab is hidden: no invalidations or signal bumps happen.
      getHandler('message')();
      getHandler('message')();
      getHandler('agent')();
      getHandler('routing')();
      vi.advanceTimersByTime(60_000);

      expect(pingCount()).toBe(before.ping);
      expect(messagePing()).toBe(before.msg);
      expect(analyticsPing()).toBe(before.ana);
      expect(agentPing()).toBe(before.agent);
      expect(routingPing()).toBe(before.routing);
      expect(invalidateGroup).not.toHaveBeenCalled();

      // Returning to the tab flushes each dirty channel exactly once.
      hidden = false;
      document.dispatchEvent(new Event('visibilitychange'));

      expect(pingCount()).toBe(before.ping + 1);
      expect(messagePing()).toBe(before.msg + 1);
      expect(analyticsPing()).toBe(before.ana + 1);
      expect(agentPing()).toBe(before.agent + 1);
      expect(routingPing()).toBe(before.routing + 1);
      expect(invalidateGroup).toHaveBeenCalledWith('message');
      expect(invalidateGroup).toHaveBeenCalledWith('analytics');
      expect(invalidateGroup).toHaveBeenCalledWith('agent');
      expect(invalidateGroup).toHaveBeenCalledWith('routing');

      // A second visibilitychange without new events does nothing.
      document.dispatchEvent(new Event('visibilitychange'));
      expect(pingCount()).toBe(before.ping + 1);
      cleanup();
    } finally {
      if (origHidden) Object.defineProperty(document, 'hidden', origHidden);
      else delete (document as unknown as Record<string, unknown>).hidden;
    }
  });
});
