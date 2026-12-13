import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { createHmac, randomUUID } from 'crypto';
import type { IncomingMessage } from 'http';
import { DataSource } from 'typeorm';
import { clientIpInfo } from '../common/utils/client-ip';
import { getEncryptionSecret } from '../common/utils/crypto.util';
import { API_KEY_PREFIX } from '../common/constants/api-key.constants';
import { InstanceSettingsService } from './instance-settings.service';

const HOUR_MS = 3_600_000;
const FLUSH_MS = 10_000;
/** Distinct buckets held between flushes; past it, new ones are dropped. */
const MAX_PENDING = 5_000;
/** Buckets remembered per window to enforce the per-origin limit. */
const MAX_TRACKED = 50_000;
/** Fingerprint of the fold-over row an origin's extra rows go into. */
export const OVERFLOW_FINGERPRINT = 'overflow';
const OVERFLOW_CODE = '*';

export interface InvalidKeyHit {
  clientIp: string;
  /** The presented token, or undefined when the request carried none. */
  token?: string;
  errorCode: string;
  method?: string;
  path?: string;
  userAgent?: string;
  /** Epoch ms; defaults to now. */
  at?: number;
}

interface PendingBucket {
  windowStart: number;
  clientIp: string;
  fingerprint: string;
  keyKind: string;
  errorCode: string;
  count: number;
  firstSeen: number;
  lastSeen: number;
  method: string | null;
  path: string | null;
  userAgent: string | null;
}

function clip(value: string | undefined, max: number): string | null {
  if (!value) return null;
  return value.length > max ? value.slice(0, max) : value;
}

/** The token a rejected request presented (Bearer or one of the key headers), if any. */
export function presentedToken(req: IncomingMessage): string | undefined {
  const raw =
    req.headers['authorization'] ??
    req.headers['x-api-key'] ??
    req.headers['api-key'] ??
    req.headers['x-goog-api-key'] ??
    req.headers['xi-api-key'];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return undefined;
  return value.startsWith('Bearer ') ? value.slice(7) : value;
}

/**
 * Log of proxy requests refused before the key resolved to a harness (#769).
 * Hits are aggregated in memory and written every 10 s as one upsert per
 * bucket (hour, origin IP, key fingerprint, error code), so a client stuck
 * in a retry loop costs a counter, not a row per request. Each origin may
 * add at most `maxRowsPerHour` buckets per hour (per replica); the rest fold
 * into one overflow bucket. Never throws into the request path.
 */
@Injectable()
export class InvalidKeyLogService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(InvalidKeyLogService.name);
  private pending = new Map<string, PendingBucket>();
  private window = 0;
  private tracked = new Set<string>();
  private perOrigin = new Map<string, number>();
  private dropped = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private flushing: Promise<void> | null = null;
  private secret: string | null = null;

  constructor(
    private readonly dataSource: DataSource,
    private readonly settings: InstanceSettingsService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.flush(), FLUSH_MS);
    this.timer.unref?.();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.flush();
  }

  /** Note one rejected request; reads the client IP and token from it. */
  noteRequest(
    req: IncomingMessage & { path?: string; originalUrl?: string },
    errorCode: string,
  ): void {
    try {
      const ua = req.headers['user-agent'];
      this.note({
        clientIp: clientIpInfo(req).clientIp,
        token: presentedToken(req),
        errorCode,
        method: req.method,
        path: req.path ?? (req.originalUrl ?? req.url ?? '').split('?')[0],
        userAgent: Array.isArray(ua) ? ua[0] : ua,
      });
    } catch (err) {
      this.logger.debug(`Invalid-key hit not noted: ${(err as Error).message}`);
    }
  }

  note(hit: InvalidKeyHit): void {
    const policy = this.settings.invalidKeyPolicy();
    if (!policy.record) return;
    const at = hit.at ?? Date.now();
    const windowStart = Math.floor(at / HOUR_MS) * HOUR_MS;
    if (windowStart !== this.window) {
      this.window = windowStart;
      this.tracked.clear();
      this.perOrigin.clear();
    }
    const clientIp = clip(hit.clientIp, 64) ?? '';
    let fingerprint = hit.token ? this.fingerprint(hit.token) : '';
    let keyKind = !hit.token
      ? 'missing'
      : hit.token.startsWith(API_KEY_PREFIX)
        ? 'thinker'
        : 'other';
    let errorCode = hit.errorCode.slice(0, 8);
    let bucketKey = `${windowStart}|${clientIp}|${fingerprint}|${errorCode}`;
    if (!this.tracked.has(bucketKey)) {
      const used = this.perOrigin.get(clientIp) ?? 0;
      if (used >= policy.maxRowsPerHour || this.tracked.size >= MAX_TRACKED) {
        fingerprint = OVERFLOW_FINGERPRINT;
        keyKind = 'overflow';
        errorCode = OVERFLOW_CODE;
        bucketKey = `${windowStart}|${clientIp}|${fingerprint}|${errorCode}`;
      } else {
        this.perOrigin.set(clientIp, used + 1);
        this.tracked.add(bucketKey);
      }
    }
    const existing = this.pending.get(bucketKey);
    if (existing) {
      existing.count++;
      existing.lastSeen = Math.max(existing.lastSeen, at);
      return;
    }
    if (this.pending.size >= MAX_PENDING) {
      this.dropped++;
      return;
    }
    this.pending.set(bucketKey, {
      windowStart,
      clientIp,
      fingerprint,
      keyKind,
      errorCode,
      count: 1,
      firstSeen: at,
      lastSeen: at,
      method: clip(hit.method, 10),
      path: clip(hit.path, 200),
      userAgent: clip(hit.userAgent, 200),
    });
  }

  /** Write the pending buckets. Concurrent calls share one run. */
  flush(): Promise<void> {
    if (this.flushing) return this.flushing;
    this.flushing = this.writePending().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  private async writePending(): Promise<void> {
    if (this.dropped > 0) {
      this.logger.warn(
        `Invalid-key log buffer full: ${this.dropped} rejected request(s) not recorded`,
      );
      this.dropped = 0;
    }
    if (this.pending.size === 0) return;
    const buckets = [...this.pending.values()];
    this.pending = new Map();
    const CHUNK = 500;
    for (let i = 0; i < buckets.length; i += CHUNK) {
      const chunk = buckets.slice(i, i + CHUNK);
      const params: unknown[] = [];
      const rows = chunk.map((b) => {
        const base = params.length;
        params.push(
          randomUUID(),
          new Date(b.windowStart),
          new Date(b.firstSeen),
          new Date(b.lastSeen),
          b.clientIp,
          b.fingerprint,
          b.keyKind,
          b.errorCode,
          b.count,
          b.method,
          b.path,
          b.userAgent,
        );
        return `(${Array.from({ length: 12 }, (_, k) => `$${base + k + 1}`).join(', ')})`;
      });
      try {
        await this.dataSource.query(
          `INSERT INTO invalid_key_requests
             (id, window_start, first_seen_at, last_seen_at, client_ip, key_fingerprint,
              key_kind, error_code, request_count, method, path, user_agent)
           VALUES ${rows.join(', ')}
           ON CONFLICT (window_start, client_ip, key_fingerprint, error_code) DO UPDATE SET
             request_count = invalid_key_requests.request_count + EXCLUDED.request_count,
             last_seen_at = GREATEST(invalid_key_requests.last_seen_at, EXCLUDED.last_seen_at),
             method = EXCLUDED.method,
             path = EXCLUDED.path,
             user_agent = EXCLUDED.user_agent`,
          params,
        );
      } catch (err) {
        this.logger.warn(`Invalid-key log write failed: ${(err as Error).message}`);
      }
    }
  }

  /**
   * A keyed hash that groups repeats of one token without storing it. Keyed
   * with the instance's encryption secret so a short guessable token cannot
   * be recovered from the table alone.
   */
  private fingerprint(token: string): string {
    if (this.secret === null) {
      try {
        this.secret = getEncryptionSecret();
      } catch {
        this.secret = 'thinker-invalid-key';
      }
    }
    return createHmac('sha256', this.secret).update(token).digest('hex').slice(0, 24);
  }
}
