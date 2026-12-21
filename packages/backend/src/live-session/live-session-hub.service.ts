import { Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import {
  applyLiveEvent,
  emptyLiveState,
  LIVE_STATE_BODIES_KEPT,
  LIVE_STATE_MAX_ITEMS,
  liveGlance,
  trimLiveState,
  type LiveGlance,
  type LiveAttempt,
  type LiveEvent,
  type LiveEventType,
  type LiveSessionMeta,
  type LiveState,
} from 'thinker-shared';
import { detectHarnessSession } from '../routing/proxy/harness-session';
import type { ProxyApiMode } from '../routing/proxy/proxy-types';
import { ConversationTracker } from './live-conversation';
import { LiveRequestCapture } from './live-request-capture';
import { proxyMetrics } from '../metrics/proxy-metrics';
import {
  accessKey,
  eventForViewer,
  fillTitle,
  harnessName,
  sseFrame,
  type LiveViewerAccess,
} from './live-wire';

/** Limits of the in-memory hub (docs/dev/janela-sessao-ao-vivo.md, "Hub"). */
export const LIVE_BUFFER_MAX_EVENTS = 5000;
export const LIVE_BUFFER_MAX_BYTES = 4 * 1024 * 1024;
export const LIVE_IDLE_TTL_MS = 10 * 60 * 1000;
export const LIVE_MAX_CONNECTIONS_PER_TENANT = 20;
export const LIVE_MAX_ENTRIES = 1000;
export const LIVE_MAX_TOTAL_BYTES = 256 * 1024 * 1024;
/** Attempts whose headers/body stay in the snapshot state (older ones drop them). */
const STATE_BODIES_KEPT = LIVE_STATE_BODIES_KEPT;
/** Items kept in the snapshot state; older ones fall out first. */
const STATE_MAX_ITEMS = LIVE_STATE_MAX_ITEMS;
/** Max estimated bytes kept in a single entry's reducer state. */
export const STATE_MAX_BYTES = 4 * 1024 * 1024;
const SWEEP_INTERVAL_MS = 60 * 1000;
const CUSTOM_NAMES_TTL_MS = 60 * 1000;

export interface StoredLiveEvent {
  event: LiveEvent;
  size: number;
  /** Lazily serialized full event (admin view); populated only when a subscriber reads it. */
  fullJson: string | null;
}

const ESTIMATE_DEPTH_LIMIT = 12;

function estimateValueBytes(value: unknown, budget: number, depth = 0): number {
  if (budget <= 0 || value === null || value === undefined) return 4;
  const t = typeof value;
  if (t === 'string') return (value as string).length + 2;
  if (t === 'number' || t === 'boolean') return 8;
  if (depth >= ESTIMATE_DEPTH_LIMIT || t !== 'object') return 16;
  let total = 2;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length && total < budget; i++) {
      total += estimateValueBytes(value[i], budget - total, depth + 1) + 1;
    }
    return total;
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    total += k.length + 4 + estimateValueBytes(v, budget - total, depth + 1);
    if (total >= budget) break;
  }
  return total;
}

function estimateEventBytes(event: LiveEvent): number {
  return 96 + estimateValueBytes(event.data, LIVE_BUFFER_MAX_BYTES * 2);
}

export interface LiveSubscriber {
  access: LiveViewerAccess;
  /** Writes one SSE chunk; the subscriber closes itself when it falls behind. */
  send(chunk: string): void;
  close(): void;
}

/** One session in `GET /live-sessions/glance`. */
export interface LiveGlanceItem extends LiveGlance {
  id: string;
  /** Main session of a subagent session; null for a main session. */
  parentId: string | null;
  agentName: string | null;
  /** Time since the session's last activity. */
  idleMs: number;
}

export class LiveSessionEntry {
  readonly createdAtMs = Date.now();
  lastActivityMs = Date.now();
  /**
   * Ids start at the entry's creation time (ms) so an id from an earlier
   * lifetime of the same session (restart, eviction) never lands inside
   * this buffer: such a client gets a snapshot instead of a wrong replay.
   */
  nextId = Date.now();
  readonly events: StoredLiveEvent[] = [];
  bytes = 0;
  /** Estimated bytes retained by `this.state` (bodies, headers, messages, blocks). */
  stateBytes = 0;
  /** True once the buffer dropped its oldest events. */
  dropped = false;
  readonly state: LiveState = emptyLiveState();
  readonly subscribers = new Set<LiveSubscriber>();
  readonly conversation = new ConversationTracker();
  /** Requests this entry saw, so a DB seed does not repeat them. */
  readonly requestIds = new Set<string>();
  /** The entry emitted a conversation.reset (its messages are complete). */
  hadReset = false;
  /** Requests whose attempts are still on the wire. */
  inFlight = 0;
  /** Session that spawned this one (a subagent's main session), once a request named it. */
  parentId: string | null = null;

  constructor(
    readonly key: string,
    readonly tenantId: string,
    readonly sessionId: string,
    public meta: LiveSessionMeta,
  ) {
    this.state.lastEventId = this.nextId - 1;
  }

  get lastId(): number {
    return this.nextId - 1;
  }

  get firstBufferedId(): number {
    return this.events[0]?.event.id ?? this.nextId;
  }
}

/** The tenant + session key: two organizations never share an entry. */
export function liveKey(tenantId: string, sessionId: string): string {
  return `${tenantId}\u0000${sessionId}`;
}

export interface OpenLiveRequest {
  tenantId: string;
  agentName: string | null;
  headers: Record<string, string | string[] | undefined>;
  requestId: string;
  apiMode: ProxyApiMode;
  body: Record<string, unknown>;
  /** Attempt recording is on for the harness (gates headers/body). */
  recording: boolean;
}

@Injectable()
export class LiveSessionHubService implements OnModuleDestroy {
  private readonly logger = new Logger(LiveSessionHubService.name);
  private readonly entries = new Map<string, LiveSessionEntry>();
  private readonly connections = new Map<string, number>();
  private readonly customNames = new Map<string, { at: number; names: Map<string, string> }>();
  private totalBytes = 0;
  private readonly sweepTimer: ReturnType<typeof setInterval>;
  private readonly unregisterMetrics: () => void;

  constructor(@Optional() @InjectDataSource() private readonly ds?: DataSource) {
    this.sweepTimer = setInterval(() => this.sweep(), SWEEP_INTERVAL_MS);
    this.sweepTimer.unref?.();
    this.unregisterMetrics = proxyMetrics.registerGaugeCollector('live_session_hub', () => {
      let activeConnections = 0;
      for (const count of this.connections.values()) activeConnections += count;
      return [
        {
          name: 'thinker_memory_cache_entries',
          help: 'Current entry count of in-memory backend caches and maps.',
          labels: { cache: 'live_session_entries' },
          value: this.entries.size,
        },
        {
          name: 'thinker_memory_cache_entries',
          help: 'Current entry count of in-memory backend caches and maps.',
          labels: { cache: 'live_session_connections' },
          value: activeConnections,
        },
        {
          name: 'thinker_memory_cache_entries',
          help: 'Current entry count of in-memory backend caches and maps.',
          labels: { cache: 'live_session_custom_names' },
          value: this.customNames.size,
        },
        {
          name: 'thinker_live_session_hub_bytes',
          help: 'Estimated memory bytes currently retained by the live session hub.',
          value: this.totalBytes,
        },
      ];
    });
  }

  onModuleDestroy(): void {
    clearInterval(this.sweepTimer);
    this.unregisterMetrics();
    for (const entry of this.entries.values()) {
      for (const sub of entry.subscribers) sub.close();
    }
    this.entries.clear();
    this.totalBytes = 0;
  }

  /** Total bytes currently accounted across all live entries (event buffers + reducer state). */
  get memoryBytes(): number {
    return this.totalBytes;
  }

  // ------------------------------------------------------------ proxy side

  /**
   * Starts the live capture of one harness request, or returns null when the
   * request names no session. Never throws: a failure only disables the
   * capture for this request.
   */
  openRequest(input: OpenLiveRequest): LiveRequestCapture | null {
    try {
      const session = detectHarnessSession(input.headers);
      if (!session) return null;
      const entry = this.entryFor(input.tenantId, session.id, {
        sessionId: session.id,
        agentName: input.agentName,
        harness: harnessName(input.headers),
      });
      if (!entry.meta.harness) entry.meta.harness = harnessName(input.headers);
      if (session.parentId) entry.parentId = session.parentId;
      entry.requestIds.add(input.requestId);
      entry.lastActivityMs = Date.now();
      this.refreshCustomNames(input.tenantId);
      const capture = new LiveRequestCapture(this, entry, input, this.logger);
      capture.scheduleConversation(input.body, input.apiMode);
      return capture;
    } catch (error) {
      this.logger.warn(
        `Live session capture disabled for request ${input.requestId}: ${String(error)}`,
      );
      return null;
    }
  }

  /** Custom provider display names of a tenant (refreshed in the background). */
  customProviderNames(tenantId: string): ReadonlyMap<string, string> | undefined {
    return this.customNames.get(tenantId)?.names;
  }

  private refreshCustomNames(tenantId: string): void {
    const cached = this.customNames.get(tenantId);
    if (!this.ds || (cached && Date.now() - cached.at < CUSTOM_NAMES_TTL_MS)) return;
    // Mark first so concurrent requests do not stampede the query.
    this.customNames.set(tenantId, { at: Date.now(), names: cached?.names ?? new Map() });
    this.ds
      .query('SELECT id, name FROM custom_providers WHERE tenant_id = $1', [tenantId])
      .then((rows: Array<{ id: string; name: string }>) => {
        this.customNames.set(tenantId, {
          at: Date.now(),
          names: new Map(rows.map((r) => [String(r.id), String(r.name)])),
        });
      })
      .catch((e: unknown) => this.logger.warn(`Live session provider names: ${String(e)}`));
  }

  /** Appends one event to the session: id, buffer, state, subscribers. */
  emit(entry: LiveSessionEntry, type: LiveEventType, data: Record<string, unknown>): LiveEvent {
    const event: LiveEvent = { id: entry.nextId++, type, ts: Date.now(), data };
    // An evicted entry may still be referenced by an in-flight capture; ignore
    // it so orphan events never leak into `totalBytes` or drive cascading evictions.
    if (this.entries.get(entry.key) !== entry) {
      return event;
    }
    const size = estimateEventBytes(event);
    const stored: StoredLiveEvent = { event, size, fullJson: null };
    entry.events.push(stored);
    entry.bytes += stored.size;
    this.totalBytes += stored.size;
    entry.lastActivityMs = event.ts;
    while (
      entry.events.length > 1 &&
      (entry.events.length > LIVE_BUFFER_MAX_EVENTS || entry.bytes > LIVE_BUFFER_MAX_BYTES)
    ) {
      const old = entry.events.shift()!;
      entry.bytes -= old.size;
      this.totalBytes -= old.size;
      entry.dropped = true;
    }
    if (type === 'conversation.reset') entry.hadReset = true;
    if (type === 'conversation.reset' && Array.isArray(data.messages)) {
      fillTitle(entry.meta, data.messages as Array<{ role: string; text: string }>);
    } else if (type === 'message.appended') {
      fillTitle(entry.meta, [data as { role: string; text: string }]);
    }
    applyLiveEvent(entry.state, event);
    const stateDelta =
      type === 'block.delta' && typeof data.delta === 'string'
        ? data.delta.length * 2
        : type === 'message.appended'
          ? String(data.text ?? '').length + 128
          : type === 'request.started'
            ? stored.size
            : 0;
    if (stateDelta > 0) {
      entry.stateBytes += stateDelta;
      this.totalBytes += stateDelta;
    }
    if (
      type === 'request.started' ||
      type === 'conversation.reset' ||
      entry.state.items.length > STATE_MAX_ITEMS ||
      entry.stateBytes > STATE_MAX_BYTES
    ) {
      const nextStateBytes = trimState(entry.state);
      this.totalBytes += nextStateBytes - entry.stateBytes;
      entry.stateBytes = nextStateBytes;
    }
    for (const sub of entry.subscribers) {
      try {
        sub.send(this.frame(stored, sub.access));
      } catch {
        sub.close();
      }
    }
    if (this.totalBytes > LIVE_MAX_TOTAL_BYTES) this.evict();
    return event;
  }

  /** The SSE frame of a stored event for a viewer's access. */
  frame(stored: StoredLiveEvent, access: LiveViewerAccess): string {
    const json =
      accessKey(access) === 'full'
        ? (stored.fullJson ??= JSON.stringify(stored.event))
        : JSON.stringify(eventForViewer(stored.event, access));
    return sseFrame(stored.event, json);
  }

  // --------------------------------------------------------- consumer side

  find(tenantId: string, sessionId: string): LiveSessionEntry | undefined {
    return this.entries.get(liveKey(tenantId, sessionId));
  }

  /**
   * One-icon summary of every session the tenant has in memory: what its
   * conversation ends with and whether that is streaming now. Carries no
   * content, only the kind.
   */
  glance(tenantId: string, now = Date.now()): LiveGlanceItem[] {
    const out: LiveGlanceItem[] = [];
    for (const entry of this.entries.values()) {
      if (entry.tenantId !== tenantId) continue;
      out.push({
        id: entry.sessionId,
        parentId: entry.parentId,
        agentName: entry.meta.agentName,
        idleMs: Math.max(0, now - entry.lastActivityMs),
        ...liveGlance(entry.state),
      });
    }
    return out;
  }

  /** The session's entry, created (empty) when it has none. */
  entryFor(tenantId: string, sessionId: string, meta: LiveSessionMeta): LiveSessionEntry {
    const key = liveKey(tenantId, sessionId);
    let entry = this.entries.get(key);
    if (!entry) {
      if (this.entries.size >= LIVE_MAX_ENTRIES) this.evict(true);
      entry = new LiveSessionEntry(key, tenantId, sessionId, meta);
      this.entries.set(key, entry);
    }
    return entry;
  }

  /**
   * Buffered events after `lastEventId`, or null when that id is not
   * covered by the buffer (the client needs a snapshot).
   */
  eventsAfter(entry: LiveSessionEntry, lastEventId: number | null): StoredLiveEvent[] | null {
    if (lastEventId === null || !Number.isFinite(lastEventId)) return null;
    if (lastEventId > entry.lastId || lastEventId < entry.firstBufferedId - 1) return null;
    return entry.events.filter((e) => e.event.id > lastEventId);
  }

  /**
   * The reducer state at the entry's last id, for a viewer. `seed` holds
   * what happened before the entry existed (synthesized from the database).
   */
  snapshotState(
    entry: LiveSessionEntry,
    access: LiveViewerAccess,
    seed?: LiveState | null,
  ): LiveState {
    const state = structuredClone(entry.state);
    if (seed && seed.items.length > 0) {
      const seedItems = entry.hadReset
        ? seed.items.filter((i) => i.kind === 'attempt')
        : seed.items;
      state.items = [...structuredClone(seedItems), ...state.items];
      state.totals = {
        requests: state.totals.requests + seed.totals.requests,
        input: state.totals.input + seed.totals.input,
        output: state.totals.output + seed.totals.output,
        costUsd: state.totals.costUsd + seed.totals.costUsd,
      };
      trimState(state);
    }
    stripStateForViewer(state, access);
    state.lastEventId = entry.lastId;
    return state;
  }

  subscribe(entry: LiveSessionEntry, sub: LiveSubscriber): () => void {
    entry.subscribers.add(sub);
    entry.lastActivityMs = Date.now();
    return () => {
      entry.subscribers.delete(sub);
      entry.lastActivityMs = Date.now();
    };
  }

  /** Reserves one live connection for the tenant; false past the limit. */
  acquireConnection(tenantId: string): boolean {
    const n = this.connections.get(tenantId) ?? 0;
    if (n >= LIVE_MAX_CONNECTIONS_PER_TENANT) return false;
    this.connections.set(tenantId, n + 1);
    return true;
  }

  releaseConnection(tenantId: string): void {
    const n = (this.connections.get(tenantId) ?? 1) - 1;
    if (n <= 0) this.connections.delete(tenantId);
    else this.connections.set(tenantId, n);
  }

  // ------------------------------------------------------------ eviction

  /** Drops idle entries nobody watches (10 minutes after the last activity). */
  sweep(now = Date.now()): void {
    for (const [key, entry] of this.entries) {
      if (
        entry.subscribers.size === 0 &&
        entry.inFlight === 0 &&
        now - entry.lastActivityMs > LIVE_IDLE_TTL_MS
      ) {
        this.drop(key, entry);
      }
    }
  }

  /**
   * Memory pressure: idle entries leave before in-flight entries, unwatched
   * before watched, oldest activity first.
   */
  private evict(forEntryCount = false): void {
    const over = () =>
      forEntryCount
        ? this.entries.size >= LIVE_MAX_ENTRIES
        : this.totalBytes > LIVE_MAX_TOTAL_BYTES;
    const byAge = [...this.entries].sort((a, b) => a[1].lastActivityMs - b[1].lastActivityMs);
    for (const busy of [false, true]) {
      for (const watched of [false, true]) {
        for (const [key, entry] of byAge) {
          if (!over()) return;
          if (entry.inFlight > 0 !== busy) continue;
          if (entry.subscribers.size > 0 !== watched) continue;
          for (const sub of entry.subscribers) sub.close();
          this.drop(key, entry);
        }
      }
    }
  }

  private drop(key: string, entry: LiveSessionEntry): void {
    if (!this.entries.delete(key)) return;
    this.totalBytes = Math.max(0, this.totalBytes - entry.bytes - entry.stateBytes);
  }
}

/** Keeps the snapshot state bounded by item count, body count, and estimated bytes. */
function trimState(state: LiveState, maxBytes = STATE_MAX_BYTES): number {
  return trimLiveState(state, {
    maxItems: STATE_MAX_ITEMS,
    bodiesKept: STATE_BODIES_KEPT,
    maxBytes,
  });
}

function stripStateForViewer(state: LiveState, access: LiveViewerAccess): void {
  for (const item of state.items) {
    if (item.kind !== 'attempt') continue;
    const attempt = item as LiveAttempt;
    if (!access.headers) delete attempt.headers;
    if (!access.bodies) delete attempt.body;
  }
}
