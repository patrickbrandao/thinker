import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ProviderQuotaSnapshot } from '../entities/provider-quota-snapshot.entity';
import { readQuotaHeaders } from './quota-header-reader';
import {
  emptySnapshot,
  isEmptyReading,
  mergeReading,
  type QuotaReading,
  type QuotaSnapshot,
  type QuotaSource,
} from './quota-snapshot';

export interface QuotaConnectionRef {
  /** `tenant_providers.id`. Without it (local runners) nothing is tracked. */
  connectionId?: string | null;
  tenantId?: string | null;
  provider: string;
  authType?: string;
  model?: string;
}

interface Entry {
  tenantId: string;
  snapshot: QuotaSnapshot;
  dirty: boolean;
  persistedAt: number;
}

/** A connection's snapshot is written to the database at most this often. */
export const QUOTA_PERSIST_INTERVAL_MS = 30_000;
const MAX_TRACKED_CONNECTIONS = 5_000;

/**
 * Holds the quota snapshot of each connection in memory and persists it with
 * a throttle. `observeHeaders` runs on the proxy hot path: it parses headers
 * and updates a map, and never waits on I/O.
 */
@Injectable()
export class QuotaSnapshotService implements OnModuleDestroy {
  private readonly logger = new Logger(QuotaSnapshotService.name);
  private readonly entries = new Map<string, Entry>();
  private flushTimer: NodeJS.Timeout | null = null;
  /** When the proxy last got a response through each connection. */
  private readonly traffic = new Map<string, { tenantId: string; at: number }>();
  private quotaErrorListener: ((ref: QuotaConnectionRef) => void) | null = null;

  constructor(
    @InjectRepository(ProviderQuotaSnapshot)
    private readonly repo: Repository<ProviderQuotaSnapshot>,
  ) {}

  /** On shutdown the pending snapshots are written, so a restart keeps them. */
  async onModuleDestroy(): Promise<void> {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    await this.flush(true).catch(() => undefined);
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
  }

  /** Fold the quota headers of an inference response into the snapshot. */
  observeHeaders(ref: QuotaConnectionRef, headers: Headers | null | undefined): void {
    if (!ref.connectionId || !ref.tenantId || !headers) return;
    this.noteTraffic(ref.connectionId, ref.tenantId);
    try {
      const reading = readQuotaHeaders(
        { provider: ref.provider, authType: ref.authType, model: ref.model },
        headers,
      );
      if (isEmptyReading(reading)) return;
      this.apply(ref, reading!, 'headers');
    } catch (err) {
      // A header the parser did not expect must never break a request.
      this.logger.debug(`Quota headers ignored for ${ref.provider}: ${String(err)}`);
    }
  }

  private noteTraffic(connectionId: string, tenantId: string): void {
    if (!this.traffic.has(connectionId) && this.traffic.size >= MAX_TRACKED_CONNECTIONS) {
      this.traffic.delete(this.traffic.keys().next().value as string);
    }
    this.traffic.set(connectionId, { tenantId, at: Date.now() });
  }

  /** Connections the proxy used since `since` (epoch ms). */
  recentTraffic(since: number): Array<{ connectionId: string; tenantId: string }> {
    const out: Array<{ connectionId: string; tenantId: string }> = [];
    for (const [connectionId, entry] of this.traffic) {
      if (entry.at >= since) out.push({ connectionId, tenantId: entry.tenantId });
      else this.traffic.delete(connectionId);
    }
    return out;
  }

  /** The poller registers here to ask the provider again after a quota error. */
  onQuotaError(listener: (ref: QuotaConnectionRef) => void): void {
    this.quotaErrorListener = listener;
  }

  /** The proxy saw this connection run out of quota. Never throws. */
  noteQuotaError(ref: QuotaConnectionRef): void {
    if (!ref.connectionId || !ref.tenantId) return;
    this.noteTraffic(ref.connectionId, ref.tenantId);
    try {
      this.quotaErrorListener?.(ref);
    } catch (err) {
      this.logger.debug(`Quota error listener failed: ${String(err)}`);
    }
  }

  /** Fold any reading (a poll, an error) into the snapshot. */
  apply(
    ref: QuotaConnectionRef,
    reading: QuotaReading,
    source: QuotaSource,
    poll?: QuotaSnapshot['poll'],
  ): QuotaSnapshot | null {
    if (!ref.connectionId || !ref.tenantId) return null;
    const now = Date.now();
    const current = this.entries.get(ref.connectionId);
    const base =
      current?.snapshot ??
      emptySnapshot(ref.connectionId, ref.provider.toLowerCase(), ref.authType ?? 'api_key', now);
    const merged = isEmptyReading(reading) ? base : mergeReading(base, reading, source, now);
    const snapshot = poll ? { ...merged, poll } : merged;
    if (!current && this.entries.size >= MAX_TRACKED_CONNECTIONS) this.evictOldest();
    this.entries.set(ref.connectionId, {
      tenantId: ref.tenantId,
      snapshot,
      dirty: true,
      persistedAt: current?.persistedAt ?? 0,
    });
    this.scheduleFlush();
    return snapshot;
  }

  /**
   * Forget what a poll contributed (spend, usage, balance, poll status) and
   * keep the header windows: the credential that could read it is gone.
   */
  dropPolled(tenantId: string, connectionId: string): void {
    const entry = this.entries.get(connectionId);
    const update = (snapshot: QuotaSnapshot): QuotaSnapshot => {
      const next: QuotaSnapshot = {
        ...snapshot,
        windows: snapshot.windows.filter((w) => w.source !== 'poll'),
      };
      if (next.spend?.source === 'poll') delete next.spend;
      if (next.usage?.source === 'poll') delete next.usage;
      if (next.balance?.every((b) => b.source === 'poll')) delete next.balance;
      delete next.poll;
      return next;
    };
    if (entry) {
      if (entry.tenantId !== tenantId) return;
      entry.snapshot = update(entry.snapshot);
      entry.dirty = true;
      entry.persistedAt = 0;
      void this.flush().catch(() => undefined);
      return;
    }
    void this.repo
      .findOne({ where: { tenant_provider_id: connectionId, tenant_id: tenantId } })
      .then((row) =>
        row
          ? this.repo.upsert(
              {
                tenant_provider_id: connectionId,
                tenant_id: tenantId,
                snapshot: update(row.snapshot),
              },
              ['tenant_provider_id'],
            )
          : undefined,
      )
      .catch(() => undefined);
  }

  /** The snapshot of one connection of the tenant: memory first, then the database. */
  async get(tenantId: string, connectionId: string): Promise<QuotaSnapshot | null> {
    const entry = this.entries.get(connectionId);
    if (entry) return entry.tenantId === tenantId ? entry.snapshot : null;
    const row = await this.repo.findOne({
      where: { tenant_provider_id: connectionId, tenant_id: tenantId },
    });
    if (!row) return null;
    this.entries.set(connectionId, {
      tenantId,
      snapshot: row.snapshot,
      dirty: false,
      persistedAt: Date.now(),
    });
    return row.snapshot;
  }

  /** Every stored snapshot of the tenant, the in-memory copy winning. */
  async list(tenantId: string): Promise<QuotaSnapshot[]> {
    const rows = await this.repo.find({ where: { tenant_id: tenantId } });
    const byId = new Map<string, QuotaSnapshot>(
      rows.map((row) => [row.tenant_provider_id, row.snapshot]),
    );
    for (const [id, entry] of this.entries) {
      if (entry.tenantId === tenantId) byId.set(id, entry.snapshot);
    }
    return [...byId.values()];
  }

  /** Write every changed snapshot now (also used by tests and shutdown). */
  async flush(force = false): Promise<void> {
    const now = Date.now();
    const pending: Array<[string, Entry]> = [];
    for (const item of this.entries) {
      const entry = item[1];
      if (!entry.dirty) continue;
      if (!force && now - entry.persistedAt < QUOTA_PERSIST_INTERVAL_MS) continue;
      entry.dirty = false;
      entry.persistedAt = now;
      pending.push(item);
    }
    for (const [connectionId, entry] of pending) {
      try {
        await this.repo.upsert(
          {
            tenant_provider_id: connectionId,
            tenant_id: entry.tenantId,
            snapshot: entry.snapshot,
          },
          ['tenant_provider_id'],
        );
      } catch (err) {
        // The connection may have been deleted meanwhile (foreign key): drop it.
        this.entries.delete(connectionId);
        this.logger.debug(`Quota snapshot not saved for ${connectionId}: ${String(err)}`);
      }
    }
    if ([...this.entries.values()].some((entry) => entry.dirty)) this.scheduleFlush();
  }

  private scheduleFlush(): void {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flush().catch(() => undefined);
    }, QUOTA_PERSIST_INTERVAL_MS);
    this.flushTimer.unref?.();
  }

  private evictOldest(): void {
    let oldest: string | null = null;
    let oldestAt = Number.POSITIVE_INFINITY;
    for (const [id, entry] of this.entries) {
      const at = Date.parse(entry.snapshot.observedAt);
      if (at < oldestAt) {
        oldestAt = at;
        oldest = id;
      }
    }
    if (oldest) this.entries.delete(oldest);
  }
}
