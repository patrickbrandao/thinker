import {
  backoffWithJitterMs,
  parseUpstreamRetryPolicy,
  planRetryWait,
  resolveUpstreamRetryPolicy,
  statedRetryWaitMs,
  validateUpstreamRetrySettings,
} from './upstream-retry';

const NOW = Date.UTC(2026, 11, 9, 12, 0, 0);

describe('upstream retry', () => {
  describe('statedRetryWaitMs', () => {
    it('reads Retry-After in seconds and as an HTTP date', () => {
      expect(statedRetryWaitMs(503, { 'retry-after': '3' }, NOW)).toBe(3000);
      const date = new Date(NOW + 2500).toUTCString();
      // HTTP dates have whole seconds.
      expect(statedRetryWaitMs(429, { 'Retry-After': date }, NOW)).toBe(2000);
      expect(
        statedRetryWaitMs(429, { 'retry-after': new Date(NOW - 5000).toUTCString() }, NOW),
      ).toBe(0);
    });

    it('prefers retry-after-ms', () => {
      expect(statedRetryWaitMs(429, { 'retry-after-ms': '750', 'retry-after': '9' }, NOW)).toBe(
        750,
      );
    });

    it('reads known reset headers on a 429 only, taking the longest', () => {
      const headers = { 'x-ratelimit-reset-requests': '1s', 'x-ratelimit-reset-tokens': '6m0s' };
      expect(statedRetryWaitMs(429, headers, NOW)).toBe(360_000);
      expect(statedRetryWaitMs(503, headers, NOW)).toBeUndefined();
      expect(
        statedRetryWaitMs(
          429,
          { 'anthropic-ratelimit-requests-reset': new Date(NOW + 4000).toISOString() },
          NOW,
        ),
      ).toBe(4000);
      expect(statedRetryWaitMs(429, { 'x-ratelimit-reset': '2' }, NOW)).toBe(2000);
      expect(
        statedRetryWaitMs(429, { 'x-ratelimit-reset': String((NOW + 3000) / 1000) }, NOW),
      ).toBe(3000);
    });

    it('is undefined without any hint', () => {
      expect(statedRetryWaitMs(429, {}, NOW)).toBeUndefined();
      expect(statedRetryWaitMs(429, { 'retry-after': 'soon' }, NOW)).toBeUndefined();
    });
  });

  describe('backoffWithJitterMs', () => {
    it('doubles per attempt with up to half of jitter', () => {
      expect(backoffWithJitterMs(1000, 1, () => 0)).toBe(500);
      expect(backoffWithJitterMs(1000, 1, () => 1)).toBe(1000);
      expect(backoffWithJitterMs(1000, 3, () => 0)).toBe(2000);
      expect(backoffWithJitterMs(1000, 3, () => 1)).toBe(4000);
      expect(backoffWithJitterMs(0, 3, () => 1)).toBe(0);
      expect(backoffWithJitterMs(60_000, 5, () => 1)).toBe(60_000);
    });
  });

  describe('planRetryWait', () => {
    const policy = { delayMs: 1000, maxWaitMs: 5000 };

    it('honors a stated wait within the cap', () => {
      expect(
        planRetryWait({ status: 429, headers: { 'retry-after': '4' } }, 1, policy, NOW),
      ).toEqual({
        retry: true,
        waitMs: 4000,
        source: 'stated',
      });
    });

    it('goes to the fallback when the stated wait is over the cap', () => {
      expect(
        planRetryWait({ status: 429, headers: { 'retry-after': '30' } }, 1, policy, NOW),
      ).toEqual({
        retry: false,
        reason: 'wait-too-long',
      });
    });

    it('backs off with jitter when nothing is stated', () => {
      expect(planRetryWait({ status: 503, headers: {} }, 2, policy, NOW, () => 0)).toEqual({
        retry: true,
        waitMs: 1000,
        source: 'backoff',
      });
    });

    it('never repeats an exhausted quota without a reset in time', () => {
      expect(
        planRetryWait({ status: 429, headers: {}, quotaExhausted: true }, 1, policy, NOW),
      ).toEqual({ retry: false, reason: 'quota-exhausted' });
      expect(
        planRetryWait(
          { status: 429, headers: {}, quotaExhausted: true, quotaResetMs: 2000 },
          1,
          policy,
          NOW,
        ),
      ).toEqual({ retry: true, waitMs: 2000, source: 'stated' });
    });
  });

  describe('policy resolution', () => {
    const base = parseUpstreamRetryPolicy({
      THINKER_UPSTREAM_RETRY_MODE: 'last-route',
      THINKER_UPSTREAM_RETRY_STATUSES: '502,503',
    });

    it('reads the env defaults and treats blank THINKER_UPSTREAM_RETRY_STATUSES as default', () => {
      expect(base.mode).toBe('last-route');
      expect([...base.statuses]).toEqual([502, 503]);
      expect(base.maxWaitMs).toBe(5000);
      expect(parseUpstreamRetryPolicy({ THINKER_UPSTREAM_RETRY_MODE: 'off' }).mode).toBe('off');
      expect([
        ...parseUpstreamRetryPolicy({ THINKER_UPSTREAM_RETRY_STATUSES: '' }).statuses,
      ]).toEqual([500, 502, 503]);
    });

    it('applies the instance override, then the connection mode', () => {
      const instance = resolveUpstreamRetryPolicy(base, { mode: 'always', statuses: [429, 503] });
      expect(instance.mode).toBe('always');
      expect([...instance.statuses]).toEqual([429, 503]);
      expect(instance.retries).toBe(base.retries);
      expect(resolveUpstreamRetryPolicy(base, { mode: 'always' }, 'off').mode).toBe('off');
      expect(resolveUpstreamRetryPolicy(base, null, 'bogus').mode).toBe('last-route');
    });

    it('validates a submitted override', () => {
      expect(validateUpstreamRetrySettings({ mode: 'always', statuses: [503, 429, 503] })).toEqual({
        ok: true,
        value: { mode: 'always', statuses: [429, 503] },
      });
      expect(validateUpstreamRetrySettings({ retries: 9 }).ok).toBe(false);
      expect(validateUpstreamRetrySettings({ statuses: [200] }).ok).toBe(false);
      expect(validateUpstreamRetrySettings({ other: 1 }).ok).toBe(false);
    });
  });
});
