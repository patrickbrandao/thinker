import { useEffect, useRef, type DependencyList } from 'react';

export interface PollingOptions {
  /** Whether polling is active (defaults to true). */
  enabled?: boolean;
  /** Run once immediately when enabled or `deps` change (defaults to false). */
  immediate?: boolean;
  /** Pause while `document.hidden` is true and refresh when visible again (defaults to true). */
  pauseWhenHidden?: boolean;
  /** Extra dependencies that restart the polling schedule (and re-run if `immediate`). */
  deps?: DependencyList;
}

/**
 * Serialized polling hook: schedules the next tick via `setTimeout` only AFTER
 * the previous async callback finishes, so a slow backend never piles up
 * overlapping requests. Automatically pauses when the browser tab is hidden
 * and triggers a fresh poll when the tab becomes visible again.
 */
export function usePolling(
  fn: () => Promise<unknown> | unknown,
  intervalMs: number,
  options: PollingOptions = {},
): void {
  const { enabled = true, immediate = false, pauseWhenHidden = true, deps = [] } = options;
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    if (!enabled || intervalMs <= 0) return;
    let active = true;
    let inFlight = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const clear = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const isHidden = () => pauseWhenHidden && typeof document !== 'undefined' && document.hidden;

    const schedule = () => {
      clear();
      if (!active || isHidden()) return;
      timer = setTimeout(() => {
        timer = null;
        void tick();
      }, intervalMs);
    };

    const tick = async () => {
      if (!active || inFlight || isHidden()) return;
      inFlight = true;
      try {
        await fnRef.current();
      } catch {
        // Callers handle their own errors; never break the polling loop.
      } finally {
        inFlight = false;
        if (active) schedule();
      }
    };

    const onVisibilityChange = () => {
      if (!active) return;
      if (isHidden()) {
        clear();
      } else if (!inFlight) {
        void tick();
      }
    };

    if (pauseWhenHidden && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }

    if (immediate) void tick();
    else schedule();

    return () => {
      active = false;
      clear();
      if (pauseWhenHidden && typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, intervalMs, immediate, pauseWhenHidden, ...deps]);
}
