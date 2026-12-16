/**
 * Detects whether the current page loaded over HTTP/2 or HTTP/3 (multiplexed
 * streams) versus HTTP/1.1 (browsers cap connections at 6 per origin across
 * all tabs). Defaults to false (HTTP/1.1) when Navigation Timing is unavailable.
 */
export function isHttp2OrHigher(): boolean {
  try {
    const nav = performance.getEntriesByType('navigation')[0] as
      PerformanceNavigationTiming | undefined;
    const proto = nav?.nextHopProtocol ?? '';
    return /^(h2|h3)/.test(proto);
  } catch {
    return false;
  }
}

/**
 * Max auto-connected floating live windows across tabs over HTTP/1.1 so
 * dashboard SSE + floating windows + API fetches stay within the 6-connection
 * per-host browser limit.
 */
export const MAX_LIVE_WINDOWS_HTTP1 = 2;
