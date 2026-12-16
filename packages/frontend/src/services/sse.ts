import { signal } from '../lib/signal.js';
import { invalidateCustomProvidersCache } from './api/routing.js';
import { DEFAULT_TTL_MS, invalidateAll, invalidateGroup } from './api/cache.js';
import { getActiveOrganizationId } from './org-context.js';

const RECONNECT_BASE_MS = 1_000;
const RECONNECT_MAX_MS = 30_000;
const EVENT_SOURCE_CLOSED = 2;

// pingCount counts ANY event from the bus (legacy back-compat for callers that
// don't care which kind fired). New code should depend on the targeted
// signals so a routing-only change doesn't refetch the message log etc.
// Each ping is a counter; a component that reads one with useSignal re-renders
// (and refetches) when it changes.
export const pingCount = signal(0);
export const messagePing = signal(0);
export const analyticsPing = signal(0);
export const agentPing = signal(0);
export const routingPing = signal(0);

/** Refresh views derived from the harness list after a local mutation. */
export function refreshAgents(): void {
  invalidateGroup('agent');
  agentPing.set((n) => n + 1);
}

export function connectSse(orgId?: string | null): () => void {
  const activeOrgId = orgId !== undefined ? orgId : getActiveOrganizationId();
  const url = activeOrgId
    ? `/api/v1/events?organization=${encodeURIComponent(activeOrgId)}`
    : '/api/v1/events';

  const isHidden = () => typeof document !== 'undefined' && document.hidden;

  // Coalesce message-class bumps. A chatty agent emits one SSE `message` event
  // per ingested record. The recent-message feed refreshes every 500ms while
  // aggregate dashboard resources use the slower analytics bump below.
  // When the tab is hidden, accumulate dirty flags instead of triggering
  // background refetches, and flush once when the user returns to the tab.
  let messageBumpTimer: ReturnType<typeof setTimeout> | null = null;
  let analyticsBumpTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let es: EventSource | null = null;
  let disposed = false;
  let hasOpened = false;
  let needsCatchup = false;
  let reconnectAttempt = 0;

  let dirtyMessage = false;
  let dirtyAnalytics = false;
  let dirtyAgent = false;
  let dirtyRouting = false;
  let dirtyPing = false;
  let dirtyReconnect = false;

  const bumpPing = () => {
    if (isHidden()) {
      dirtyPing = true;
      return;
    }
    pingCount.set((n) => n + 1);
  };

  const bumpMessagePing = () => {
    if (isHidden()) {
      dirtyMessage = true;
      dirtyAnalytics = true;
      return;
    }
    // Aggregate charts and 30-day summaries are much heavier than the recent
    // message feed. Match their server/client cache TTL so sustained ingest
    // cannot force every open dashboard to poll the analytics API every 5s.
    if (!analyticsBumpTimer) {
      analyticsBumpTimer = setTimeout(() => {
        analyticsBumpTimer = null;
        if (isHidden()) {
          dirtyAnalytics = true;
          return;
        }
        invalidateGroup('analytics');
        analyticsPing.set((n) => n + 1);
      }, DEFAULT_TTL_MS);
    }
    if (messageBumpTimer) return;
    messageBumpTimer = setTimeout(() => {
      messageBumpTimer = null;
      if (isHidden()) {
        dirtyMessage = true;
        return;
      }
      // Invalidate the SWR cache BEFORE bumping the ping. The ping drives the
      // resource refetch; if stale message entries were still
      // cached, that refetch would read them and the dashboard wouldn't update
      // live. Dropping them first guarantees the refetch hits the network.
      invalidateGroup('message');
      messagePing.set((n) => n + 1);
    }, 500);
  };

  const catchUpAfterReconnect = () => {
    if (isHidden()) {
      dirtyReconnect = true;
      return;
    }
    invalidateAll();
    invalidateCustomProvidersCache();
    messagePing.set((n) => n + 1);
    analyticsPing.set((n) => n + 1);
    agentPing.set((n) => n + 1);
    routingPing.set((n) => n + 1);
    pingCount.set((n) => n + 1);
  };

  const flushDirtyOnVisible = () => {
    if (disposed || isHidden()) return;
    if (dirtyReconnect) {
      dirtyReconnect = false;
      dirtyMessage = false;
      dirtyAnalytics = false;
      dirtyAgent = false;
      dirtyRouting = false;
      dirtyPing = false;
      catchUpAfterReconnect();
      return;
    }
    if (dirtyMessage) {
      dirtyMessage = false;
      invalidateGroup('message');
      messagePing.set((n) => n + 1);
    }
    if (dirtyAnalytics) {
      dirtyAnalytics = false;
      invalidateGroup('analytics');
      analyticsPing.set((n) => n + 1);
    }
    if (dirtyAgent) {
      dirtyAgent = false;
      refreshAgents();
    }
    if (dirtyRouting) {
      dirtyRouting = false;
      invalidateGroup('routing');
      invalidateCustomProvidersCache();
      routingPing.set((n) => n + 1);
    }
    if (dirtyPing) {
      dirtyPing = false;
      pingCount.set((n) => n + 1);
    }
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', flushDirtyOnVisible);
  }

  const scheduleReconnect = () => {
    if (disposed || reconnectTimer !== null) return;
    const delayMs = Math.min(RECONNECT_BASE_MS * 2 ** reconnectAttempt, RECONNECT_MAX_MS);
    reconnectAttempt += 1;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (!disposed) openStream();
    }, delayMs);
  };

  const openStream = () => {
    if (disposed) return;
    const current = new EventSource(url);
    es = current;

    current.addEventListener('open', () => {
      if (disposed || es !== current) return;
      reconnectAttempt = 0;
      if (hasOpened || needsCatchup) {
        needsCatchup = false;
        catchUpAfterReconnect();
      }
      hasOpened = true;
    });

    current.addEventListener('error', () => {
      if (disposed || es !== current) return;
      needsCatchup = true;
      const closedState =
        typeof EventSource !== 'undefined' && typeof EventSource.CLOSED === 'number'
          ? EventSource.CLOSED
          : EVENT_SOURCE_CLOSED;
      // Per the HTML spec, non-200 HTTP responses (e.g. 502/503 during a
      // deploy behind a reverse proxy) transition EventSource permanently to
      // CLOSED without auto-reconnecting. Reopen manually with backoff.
      if (current.readyState === closedState) {
        current.close();
        es = null;
        scheduleReconnect();
      }
    });

    current.addEventListener('message', () => {
      bumpMessagePing();
      bumpPing();
    });
    current.addEventListener('agent', () => {
      if (isHidden()) {
        dirtyAgent = true;
        dirtyPing = true;
        return;
      }
      // Drop agent-list/per-agent GET cache before the agentPing refetch reads it.
      refreshAgents();
      bumpPing();
    });
    current.addEventListener('routing', () => {
      if (isHidden()) {
        dirtyRouting = true;
        dirtyPing = true;
        return;
      }
      // Custom providers are user-global; a routing change (incl. a custom-provider
      // create/update/delete on any agent) can change every agent's list, so drop
      // the cached lists before the routingPing-driven refetch reads them. Order
      // matters: invalidate the SWR cache (and the custom-providers cache) BEFORE
      // bumping routingPing so the refetch reads fresh routing/provider data.
      invalidateGroup('routing');
      invalidateCustomProvidersCache();
      routingPing.set((n) => n + 1);
      bumpPing();
    });
  };

  openStream();

  return () => {
    disposed = true;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', flushDirtyOnVisible);
    }
    if (messageBumpTimer) clearTimeout(messageBumpTimer);
    if (analyticsBumpTimer) clearTimeout(analyticsBumpTimer);
    if (reconnectTimer) clearTimeout(reconnectTimer);
    messageBumpTimer = null;
    analyticsBumpTimer = null;
    reconnectTimer = null;
    es?.close();
    es = null;
  };
}
