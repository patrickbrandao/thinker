import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { decryptWithAny, getDecryptionSecrets } from '../common/utils/crypto.util';
import {
  clearProxyAgentCache,
  runWithOutboundScope,
  setOutboundHopSink,
  type EgressItem,
  type HopEvent,
  type OutboundProxy,
  type OutboundScope,
} from '../common/outbound/outbound-proxy';
import { LOCAL_SERVER_TYPES } from '../common/constants/local-servers';
import { allowsPrivateDestination } from '../common/utils/private-url-policy';
import { groupLines, type ProfileLine } from './profile-lines';

export const PROXY_TARGET_TYPES = ['provider', 'connection', 'trigger', 'email_config'] as const;
export type ProxyTargetType = (typeof PROXY_TARGET_TYPES)[number];
export type ProxyMode = 'global' | 'direct' | 'profile' | 'proxy';
/** Provider defaults are kept apart for local, usage-based and subscription connections. */
export type ProviderAuthKind = 'local' | 'api_key' | 'subscription';

export function providerTargetId(kind: ProviderAuthKind, provider: string): string {
  return `${kind}:${provider.toLowerCase()}`;
}

export function authKindOf(authType: string | null | undefined): ProviderAuthKind {
  if (authType === 'local') return 'local';
  return authType === 'subscription' ? 'subscription' : 'api_key';
}

/** Local server types; the default of every server of a type is `local:<type>`. */
export const LOCAL_PROVIDERS: ReadonlySet<string> = new Set(LOCAL_SERVER_TYPES);

/**
 * Provider part of a connection's default target: local servers (custom
 * providers with a `local_type`) share the default of their type.
 */
export function defaultTargetOf(
  kind: ProviderAuthKind,
  provider: string,
  localType?: string | null,
): string {
  return providerTargetId(kind, kind === 'local' && localType ? localType : provider);
}

export interface ProxyServerRow {
  id: string;
  tenant_id: string;
  name: string;
  scheme: 'http' | 'https';
  host: string;
  port: number;
  username: string | null;
  password_encrypted: string | null;
  enabled: boolean;
  allow_private_destination?: boolean;
  connect_timeout_ms: number;
  debug_enabled: boolean;
  debug_until: string | Date | null;
  log_retention_days: number | null;
  created_at: string | Date;
  updated_at: string | Date;
}

interface ConnectionMeta {
  provider: string;
  auth_type: string;
  label: string;
}

interface Assignment {
  mode: ProxyMode;
  profile_id: string | null;
  proxy_id?: string | null;
}

interface Snapshot {
  proxies: Map<string, OutboundProxy>;
  /** Profile id → ordered lines. */
  profiles: Map<string, ProfileLine[]>;
  /** `${target_type}:${target_id}` → how the object leaves. */
  assignments: Map<string, Assignment>;
  connections: Map<string, ConnectionMeta>;
  /** `custom:<id>` → local server type. */
  localTypes: Map<string, string>;
}

const SNAPSHOT_TTL_MS = 30_000;
/** Negative cache TTL when the first snapshot load fails (avoids 5 queries per request while the DB is down). */
const SNAPSHOT_FAILURE_TTL_MS = 5_000;
const SNAPSHOT_LIMIT = 2_000;

export function isDebugActive(row: Pick<ProxyServerRow, 'debug_enabled' | 'debug_until'>): boolean {
  if (!row.debug_enabled) return false;
  if (row.debug_until === null) return true;
  return new Date(row.debug_until).getTime() > Date.now();
}

export function decryptProxyPassword(stored: string | null): string | null {
  if (!stored) return null;
  try {
    return decryptWithAny(stored, getDecryptionSecrets()).plaintext;
  } catch {
    return null;
  }
}

export function toOutboundProxy(row: ProxyServerRow): OutboundProxy {
  return {
    id: row.id,
    name: row.name,
    scheme: row.scheme === 'https' ? 'https' : 'http',
    host: row.host,
    port: Number(row.port),
    username: row.username,
    password: decryptProxyPassword(row.password_encrypted),
    enabled: row.enabled,
    connectTimeoutMs: Number(row.connect_timeout_ms),
    debug: isDebugActive(row),
    version: new Date(row.updated_at).toISOString(),
    allowPrivate: allowsPrivateDestination(row.allow_private_destination),
  };
}

/**
 * A chain that never lets a call out: used when an object must leave through a
 * proxy that cannot be resolved. An empty chain would go out directly.
 */
function blockedChain(name: string): EgressItem[] {
  return [
    {
      kind: 'proxy',
      proxy: {
        id: 'unavailable',
        name,
        scheme: 'http',
        host: 'unavailable.invalid',
        port: 1,
        username: null,
        password: null,
        enabled: false,
        connectTimeoutMs: 1,
        debug: false,
        version: 'unavailable',
      },
    },
  ];
}

function unwrap<T>(result: unknown): T[] {
  return (Array.isArray(result) && Array.isArray(result[0]) ? result[0] : result) as T[];
}

const FLUSH_INTERVAL_MS = 5_000;
const MAX_PENDING_USAGE_KEYS = 2_000;
const MAX_PENDING_LOGS = 500;

interface PendingProxyLog {
  id: string;
  tenantId: string;
  proxyId: string;
  proxyName: string;
  startedAt: string;
  durationMs: number;
  tunnelMs: number | null;
  sourceType: string;
  sourceId: string | null;
  sourceLabel: string | null;
  destination: string;
  position: number;
  result: string;
  statusCode: number | null;
  bytesSent: number;
  bytesReceived: number;
  requestId: string | null;
  agentMessageId: string | null;
  error: string | null;
}

interface UsageDelta {
  tenantId: string;
  proxyId: string;
  proxyName: string;
  day: string;
  sourceType: string;
  sourceId: string;
  connections: number;
  successes: number;
  failures: number;
  failuresByCode: Record<string, number>;
  tunnelMsSum: number;
  tunnelMsMax: number;
  tunnelSamples: number;
  bytesSent: number;
  bytesReceived: number;
  fallbackUses: number;
}

/**
 * Resolves the outbound proxy chain of each bound object (cached per
 * workspace, invalidated on every change) and stores what the outbound helper
 * reports: proxy logs (failures, or everything in debug) and the daily rollup.
 */
@Injectable()
export class ProxyEgressService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ProxyEgressService.name);
  private readonly snapshots = new Map<string, { data: Promise<Snapshot>; expiresAt: number }>();
  /** Last snapshot that loaded, used when a reload fails (stale beats direct). */
  private readonly lastGood = new Map<string, Snapshot>();
  private readonly pendingUsage = new Map<string, UsageDelta>();
  private readonly pendingLogs: PendingProxyLog[] = [];
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private flushing: Promise<void> | null = null;

  constructor(private readonly ds: DataSource) {}

  onModuleInit(): void {
    setOutboundHopSink((event) => {
      void this.record(event).catch((err) =>
        this.logger.warn(
          `Failed to record proxy usage: ${err instanceof Error ? err.message : err}`,
        ),
      );
    });
    this.flushTimer = setInterval(() => {
      void this.flush().catch((err) =>
        this.logger.warn(
          `Failed to flush proxy usage batch: ${err instanceof Error ? err.message : err}`,
        ),
      );
    }, FLUSH_INTERVAL_MS);
    if (typeof this.flushTimer === 'object' && 'unref' in this.flushTimer) {
      this.flushTimer.unref();
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    setOutboundHopSink(null);
    await this.flush().catch((err) =>
      this.logger.warn(
        `Failed to flush proxy usage on shutdown: ${err instanceof Error ? err.message : err}`,
      ),
    );
    await clearProxyAgentCache();
  }

  invalidate(tenantId: string): void {
    this.snapshots.delete(tenantId);
  }

  private snapshot(tenantId: string): Promise<Snapshot> {
    const cached = this.snapshots.get(tenantId);
    if (cached && cached.expiresAt > Date.now()) return cached.data;
    const data = this.load(tenantId).then(
      (snap) => {
        this.lastGood.set(tenantId, snap);
        return snap;
      },
      (err: unknown) => {
        const stale = this.lastGood.get(tenantId);
        if (stale) return stale;
        throw err;
      },
    );
    if (this.lastGood.size > SNAPSHOT_LIMIT) {
      const first = this.lastGood.keys().next().value;
      if (first !== undefined) this.lastGood.delete(first);
    }
    if (this.snapshots.size >= SNAPSHOT_LIMIT) {
      const first = this.snapshots.keys().next().value;
      if (first !== undefined) this.snapshots.delete(first);
    }
    const entry = { data, expiresAt: Date.now() + SNAPSHOT_TTL_MS };
    this.snapshots.set(tenantId, entry);
    data.catch(() => {
      if (this.snapshots.get(tenantId) === entry) {
        entry.expiresAt = Date.now() + SNAPSHOT_FAILURE_TTL_MS;
      }
    });
    return data;
  }

  private async load(tenantId: string): Promise<Snapshot> {
    const [proxies, bindings, assignments, connections, locals] = await Promise.all([
      this.ds.query(`SELECT * FROM proxy_servers WHERE tenant_id = $1`, [tenantId]),
      this.ds.query(
        `SELECT b.target_id, b.line, b.position, b.proxy_id, l.mode, l.on_failure, l.no_session
           FROM proxy_bindings b
           LEFT JOIN proxy_profile_lines l
             ON l.tenant_id = b.tenant_id AND l.profile_id = b.target_id AND l.line = b.line
          WHERE b.tenant_id = $1 AND b.target_type = 'profile'
          ORDER BY b.target_id, b.position`,
        [tenantId],
      ),
      this.ds.query(
        `SELECT target_type, target_id, mode, profile_id, proxy_id FROM proxy_assignments
          WHERE tenant_id = $1`,
        [tenantId],
      ),
      this.ds.query(
        `SELECT id, provider, auth_type, label FROM tenant_providers WHERE tenant_id = $1`,
        [tenantId],
      ),
      this.ds.query(
        `SELECT 'custom:' || id AS id, local_type FROM custom_providers
          WHERE tenant_id = $1 AND local_type IS NOT NULL`,
        [tenantId],
      ),
    ]);
    const snap: Snapshot = {
      proxies: new Map(),
      profiles: new Map(),
      assignments: new Map(),
      connections: new Map(),
      localTypes: new Map(),
    };
    for (const row of unwrap<ProxyServerRow>(proxies))
      snap.proxies.set(row.id, toOutboundProxy(row));
    const rowsByProfile = new Map<string, Array<Parameters<typeof groupLines>[0][number]>>();
    for (const row of unwrap<Parameters<typeof groupLines>[0][number] & { target_id: string }>(
      bindings,
    )) {
      const list = rowsByProfile.get(row.target_id) ?? [];
      list.push(row);
      rowsByProfile.set(row.target_id, list);
    }
    for (const [id, rows] of rowsByProfile) snap.profiles.set(id, groupLines(rows));
    for (const row of unwrap<Assignment & { target_type: string; target_id: string }>(
      assignments,
    )) {
      snap.assignments.set(`${row.target_type}:${row.target_id}`, {
        mode: row.mode,
        profile_id: row.profile_id,
        proxy_id: row.proxy_id ?? null,
      });
    }
    for (const row of unwrap<ConnectionMeta & { id: string }>(connections)) {
      snap.connections.set(row.id, row);
    }
    for (const row of unwrap<{ id: string; local_type: string }>(locals ?? [])) {
      snap.localTypes.set(row.id.toLowerCase(), row.local_type.toLowerCase());
    }
    return snap;
  }

  private items(
    tenantId: string,
    snap: Snapshot,
    profileId: string,
    lines: ProfileLine[] | undefined,
  ): EgressItem[] | null {
    if (!lines || lines.length === 0) return null;
    const items: EgressItem[] = [];
    lines.forEach((line, index) => {
      if (line.mode === 'direct') {
        items.push({ kind: 'direct' });
        return;
      }
      const members = line.proxies
        .map((id) => snap.proxies.get(id))
        .filter((p): p is OutboundProxy => !!p);
      if (members.length === 0) return;
      if ((line.mode === 'affinity' || line.mode === 'request') && members.length > 1) {
        items.push({
          kind: 'group',
          key: `${tenantId}:${profileId}:${index + 1}`,
          mode: line.mode,
          members,
          onFailure: line.on_failure,
          noSession: line.no_session,
        });
        return;
      }
      items.push({ kind: 'proxy', proxy: members[0]! });
    });
    return items.length > 0 ? items : null;
  }

  /**
   * Chain of an assignment: null for global (or an empty profile), [Direct] for
   * direct, and only the proxy itself in `proxy` mode, so it fails closed.
   */
  private resolve(tenantId: string, snap: Snapshot, assignment: Assignment): EgressItem[] | null {
    if (assignment.mode === 'direct') return [{ kind: 'direct' }];
    if (assignment.mode === 'proxy') {
      const proxy = assignment.proxy_id ? snap.proxies.get(assignment.proxy_id) : undefined;
      return proxy ? [{ kind: 'proxy', proxy }] : blockedChain('missing proxy server');
    }
    if (assignment.mode === 'profile' && assignment.profile_id) {
      const id = assignment.profile_id;
      return this.items(tenantId, snap, id, snap.profiles.get(id));
    }
    return null;
  }

  async chainFor(
    tenantId: string,
    targetType: ProxyTargetType,
    targetId: string,
  ): Promise<EgressItem[] | null> {
    const snap = await this.snapshot(tenantId);
    const assignment = snap.assignments.get(`${targetType}:${targetId}`);
    return assignment ? this.resolve(tenantId, snap, assignment) : null;
  }

  /**
   * Scope of a provider connection: its own assignment, else the default of
   * its provider (usage-based or subscription), else the global proxy.
   * Without a connection (OAuth flows) `authKind` picks the provider default.
   * Local servers use the default of their type (`local:<type>`).
   */
  async scopeForConnection(
    tenantId: string | null | undefined,
    provider: string,
    connectionId: string | null | undefined,
    authKind?: ProviderAuthKind,
  ): Promise<OutboundScope> {
    const providerName = provider.toLowerCase();
    if (!tenantId) {
      return {
        tenantId: null,
        sourceType: 'provider',
        sourceId: providerName,
        sourceLabel: providerName,
        chain: null,
        hops: [],
      };
    }
    try {
      const snap = await this.snapshot(tenantId);
      const conn = connectionId ? snap.connections.get(connectionId) : undefined;
      const name = (conn?.provider ?? providerName).toLowerCase();
      const label = conn ? `${name} / ${conn.label}` : name;
      const own = connectionId ? snap.assignments.get(`connection:${connectionId}`) : undefined;
      const kind = conn
        ? authKindOf(conn.auth_type)
        : LOCAL_PROVIDERS.has(name)
          ? 'local'
          : (authKind ?? 'api_key');
      const target = defaultTargetOf(kind, name, snap.localTypes.get(name));
      const assignment = own ?? snap.assignments.get(`provider:${target}`);
      return {
        tenantId,
        sourceType: connectionId ? 'connection' : 'provider',
        sourceId: connectionId ?? name,
        sourceLabel: label,
        chain: assignment ? this.resolve(tenantId, snap, assignment) : null,
        hops: [],
      };
    } catch (err) {
      // Never loaded for this workspace (database down): the object may be bound
      // to a proxy server, so the call is refused instead of going out directly.
      this.logger.warn(
        `Could not resolve the outbound proxy chain: ${err instanceof Error ? err.message : err}`,
      );
      return {
        tenantId,
        sourceType: 'provider',
        sourceId: providerName,
        sourceLabel: providerName,
        chain: blockedChain('outbound settings unavailable'),
        hops: [],
      };
    }
  }

  async scopeForTarget(
    tenantId: string,
    targetType: 'trigger' | 'email_config',
    targetId: string,
    label: string,
  ): Promise<OutboundScope> {
    return {
      tenantId,
      sourceType: targetType,
      sourceId: targetId,
      sourceLabel: label,
      chain: await this.chainFor(tenantId, targetType, targetId),
      hops: [],
    };
  }

  /** Runs `fn` with the connection's (or provider's) chain active. */
  async runForConnection<T>(
    tenantId: string | null | undefined,
    provider: string,
    connectionId: string | null | undefined,
    fn: () => Promise<T>,
    authKind?: ProviderAuthKind,
  ): Promise<T> {
    const scope = await this.scopeForConnection(tenantId, provider, connectionId, authKind);
    return runWithOutboundScope(scope, fn);
  }

  /**
   * Buffers one proxy hop in memory for periodic batched persistence, avoiding
   * per-hop row lock and pool contention on `proxy_usage_daily` and `proxy_logs`.
   * Explicit proxy test runs and buffer-cap thresholds flush immediately.
   */
  async record(event: HopEvent): Promise<void> {
    const tenantId = event.scope.tenantId;
    if (!tenantId) return;
    const { hop, proxy, scope } = event;
    const success = hop.result === 'ok';
    if (!success || proxy.debug || scope.sourceType === 'test') {
      if (this.pendingLogs.length >= MAX_PENDING_LOGS) {
        this.pendingLogs.shift();
      }
      this.pendingLogs.push({
        id: randomUUID(),
        tenantId,
        proxyId: proxy.id,
        proxyName: proxy.name,
        startedAt: event.startedAt.toISOString(),
        durationMs: hop.ms,
        tunnelMs: hop.tunnel_ms,
        sourceType: scope.sourceType,
        sourceId: scope.sourceId,
        sourceLabel: scope.sourceLabel,
        destination: event.destination,
        position: hop.position,
        result: hop.result,
        statusCode: hop.status,
        bytesSent: event.bytesSent,
        bytesReceived: event.bytesReceived,
        requestId: scope.requestId ?? null,
        agentMessageId: scope.agentMessageId ?? null,
        error: hop.error ?? null,
      });
    }

    const day = event.startedAt.toISOString().slice(0, 10);
    const sourceId = scope.sourceId ?? '';
    const key = `${tenantId}\0${proxy.id}\0${day}\0${scope.sourceType}\0${sourceId}`;
    const tunnel = hop.tunnel_ms;
    let delta = this.pendingUsage.get(key);
    if (!delta) {
      delta = {
        tenantId,
        proxyId: proxy.id,
        proxyName: proxy.name,
        day,
        sourceType: scope.sourceType,
        sourceId,
        connections: 0,
        successes: 0,
        failures: 0,
        failuresByCode: {},
        tunnelMsSum: 0,
        tunnelMsMax: 0,
        tunnelSamples: 0,
        bytesSent: 0,
        bytesReceived: 0,
        fallbackUses: 0,
      };
      this.pendingUsage.set(key, delta);
    }
    delta.proxyName = proxy.name;
    delta.connections += 1;
    if (success) {
      delta.successes += 1;
    } else {
      delta.failures += 1;
      delta.failuresByCode[hop.result] = (delta.failuresByCode[hop.result] ?? 0) + 1;
    }
    if (tunnel !== null) {
      delta.tunnelMsSum += tunnel;
      if (tunnel > delta.tunnelMsMax) delta.tunnelMsMax = tunnel;
      delta.tunnelSamples += 1;
    }
    delta.bytesSent += event.bytesSent;
    delta.bytesReceived += event.bytesReceived;
    if (hop.position > 1) delta.fallbackUses += 1;

    if (
      scope.sourceType === 'test' ||
      this.pendingUsage.size >= MAX_PENDING_USAGE_KEYS ||
      this.pendingLogs.length >= MAX_PENDING_LOGS
    ) {
      await this.flush();
    }
  }

  /** Persists all buffered proxy logs and daily usage deltas in batched SQL statements. */
  async flush(): Promise<void> {
    if (this.flushing) {
      await this.flushing;
      if (this.pendingLogs.length === 0 && this.pendingUsage.size === 0) return;
    }
    const run = this.drainBuffers();
    this.flushing = run;
    try {
      await run;
    } finally {
      if (this.flushing === run) this.flushing = null;
    }
  }

  private async drainBuffers(): Promise<void> {
    if (this.pendingLogs.length > 0) {
      const logs = this.pendingLogs.splice(0, this.pendingLogs.length);
      await this.ds.query(
        `INSERT INTO proxy_logs
           (id, tenant_id, proxy_id, proxy_name, started_at, duration_ms, tunnel_ms, source_type,
            source_id, source_label, destination, position, result, status_code, bytes_sent,
            bytes_received, request_id, agent_message_id, error)
         SELECT w.id, w.tenant_id, p.id, w.proxy_name, w.started_at, w.duration_ms, w.tunnel_ms,
                w.source_type, w.source_id, w.source_label, w.destination, w.position, w.result,
                w.status_code, w.bytes_sent, w.bytes_received, w.request_id, w.agent_message_id, w.error
           FROM unnest(
             $1::varchar[], $2::varchar[], $3::varchar[], $4::varchar[], $5::timestamp[],
             $6::int[], $7::int[], $8::varchar[], $9::varchar[], $10::varchar[],
             $11::varchar[], $12::int[], $13::varchar[], $14::int[], $15::bigint[],
             $16::bigint[], $17::varchar[], $18::varchar[], $19::text[]
           ) AS w(
             id, tenant_id, wanted_proxy_id, proxy_name, started_at, duration_ms, tunnel_ms,
             source_type, source_id, source_label, destination, position, result, status_code,
             bytes_sent, bytes_received, request_id, agent_message_id, error
           )
           LEFT JOIN proxy_servers p ON p.id = w.wanted_proxy_id`,
        [
          logs.map((l) => l.id),
          logs.map((l) => l.tenantId),
          logs.map((l) => l.proxyId),
          logs.map((l) => l.proxyName),
          logs.map((l) => l.startedAt),
          logs.map((l) => l.durationMs),
          logs.map((l) => l.tunnelMs),
          logs.map((l) => l.sourceType),
          logs.map((l) => l.sourceId),
          logs.map((l) => l.sourceLabel),
          logs.map((l) => l.destination),
          logs.map((l) => l.position),
          logs.map((l) => l.result),
          logs.map((l) => l.statusCode),
          logs.map((l) => l.bytesSent),
          logs.map((l) => l.bytesReceived),
          logs.map((l) => l.requestId),
          logs.map((l) => l.agentMessageId),
          logs.map((l) => l.error),
        ],
      );
    }

    if (this.pendingUsage.size > 0) {
      const deltas = [...this.pendingUsage.values()];
      this.pendingUsage.clear();
      await this.ds.query(
        `INSERT INTO proxy_usage_daily
           (tenant_id, proxy_id, proxy_name, day, source_type, source_id, connections, successes,
            failures, failures_by_code, tunnel_ms_sum, tunnel_ms_max, tunnel_samples, bytes_sent,
            bytes_received, fallback_uses)
         SELECT * FROM unnest(
           $1::varchar[], $2::varchar[], $3::varchar[], $4::date[], $5::varchar[], $6::varchar[],
           $7::int[], $8::int[], $9::int[], $10::jsonb[], $11::bigint[], $12::int[],
           $13::int[], $14::bigint[], $15::bigint[], $16::int[]
         )
         ON CONFLICT (tenant_id, proxy_id, day, source_type, source_id) DO UPDATE SET
           proxy_name = EXCLUDED.proxy_name,
           connections = proxy_usage_daily.connections + EXCLUDED.connections,
           successes = proxy_usage_daily.successes + EXCLUDED.successes,
           failures = proxy_usage_daily.failures + EXCLUDED.failures,
           failures_by_code = CASE
             WHEN EXCLUDED.failures > 0 THEN (
               SELECT COALESCE(jsonb_object_agg(k, v), '{}'::jsonb)
               FROM (
                 SELECT key AS k, SUM(value::int) AS v
                 FROM (
                   SELECT key, value FROM jsonb_each_text(COALESCE(proxy_usage_daily.failures_by_code, '{}'::jsonb))
                   UNION ALL
                   SELECT key, value FROM jsonb_each_text(COALESCE(EXCLUDED.failures_by_code, '{}'::jsonb))
                 ) merged
                 GROUP BY key
               ) summed
             )
             ELSE proxy_usage_daily.failures_by_code
           END,
           tunnel_ms_sum = proxy_usage_daily.tunnel_ms_sum + EXCLUDED.tunnel_ms_sum,
           tunnel_ms_max = GREATEST(proxy_usage_daily.tunnel_ms_max, EXCLUDED.tunnel_ms_max),
           tunnel_samples = proxy_usage_daily.tunnel_samples + EXCLUDED.tunnel_samples,
           bytes_sent = proxy_usage_daily.bytes_sent + EXCLUDED.bytes_sent,
           bytes_received = proxy_usage_daily.bytes_received + EXCLUDED.bytes_received,
           fallback_uses = proxy_usage_daily.fallback_uses + EXCLUDED.fallback_uses`,
        [
          deltas.map((d) => d.tenantId),
          deltas.map((d) => d.proxyId),
          deltas.map((d) => d.proxyName),
          deltas.map((d) => d.day),
          deltas.map((d) => d.sourceType),
          deltas.map((d) => d.sourceId),
          deltas.map((d) => d.connections),
          deltas.map((d) => d.successes),
          deltas.map((d) => d.failures),
          deltas.map((d) => JSON.stringify(d.failuresByCode)),
          deltas.map((d) => d.tunnelMsSum),
          deltas.map((d) => d.tunnelMsMax),
          deltas.map((d) => d.tunnelSamples),
          deltas.map((d) => d.bytesSent),
          deltas.map((d) => d.bytesReceived),
          deltas.map((d) => d.fallbackUses),
        ],
      );
    }
  }

  /** Debug turns itself off once its duration expires. */
  @Cron(CronExpression.EVERY_10_MINUTES, { name: 'proxy-debug-expiry' })
  async expireDebug(): Promise<void> {
    try {
      const rows = unwrap<{ tenant_id: string }>(
        await this.ds.query(
          `UPDATE proxy_servers SET debug_enabled = false, debug_until = NULL, updated_at = NOW()
            WHERE debug_enabled AND debug_until IS NOT NULL AND debug_until < NOW()
            RETURNING tenant_id`,
        ),
      );
      for (const row of rows) this.invalidate(row.tenant_id);
    } catch (err) {
      this.logger.warn(`Proxy debug expiry failed: ${err instanceof Error ? err.message : err}`);
    }
  }
}
