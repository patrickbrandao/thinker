import { describe, expect, it, vi, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import { usePolling } from '../../src/lib/use-polling';

function Harness({
  fn,
  intervalMs,
  enabled = true,
  immediate = false,
}: {
  fn: () => Promise<unknown> | unknown;
  intervalMs: number;
  enabled?: boolean;
  immediate?: boolean;
}) {
  usePolling(fn, intervalMs, { enabled, immediate });
  return null;
}

describe('usePolling (047)', () => {
  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
  });

  it('keeps at most 1 request in flight when backend latency (3s) exceeds interval (1s)', async () => {
    vi.useFakeTimers();
    let inFlight = 0;
    let peak = 0;
    let calls = 0;
    const slowFetch = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          calls += 1;
          inFlight += 1;
          peak = Math.max(peak, inFlight);
          setTimeout(() => {
            inFlight -= 1;
            resolve();
          }, 3_000);
        }),
    );

    const { unmount } = render(<Harness fn={slowFetch} intervalMs={1_000} />);

    // At 1s, first poll starts; stays in flight through 2s and 3s (no overlapping polls!).
    await vi.advanceTimersByTimeAsync(1_000);
    expect(calls).toBe(1);
    expect(inFlight).toBe(1);

    await vi.advanceTimersByTimeAsync(2_500); // t=3.5s, first still settling at t=4s
    expect(calls).toBe(1);
    expect(peak).toBe(1);

    // At t=4s first settles; next poll is scheduled 1s later at t=5s.
    await vi.advanceTimersByTimeAsync(1_500);
    expect(calls).toBe(2);
    expect(peak).toBe(1);

    unmount();
  });

  it('pauses while document is hidden and triggers a fresh poll when visible again', async () => {
    vi.useFakeTimers();
    const poll = vi.fn().mockResolvedValue(undefined);
    const { unmount } = render(<Harness fn={poll} intervalMs={1_000} />);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(poll).toHaveBeenCalledTimes(1);

    // Hide the tab: no polls fire while hidden.
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(poll).toHaveBeenCalledTimes(1);

    // Tab becomes visible again: polls immediately and resumes schedule.
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(poll).toHaveBeenCalledTimes(2);

    unmount();
  });
});
