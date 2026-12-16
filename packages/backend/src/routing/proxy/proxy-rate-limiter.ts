import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Injectable,
  OnModuleDestroy,
} from '@nestjs/common';
import type { Request } from 'express';
import { ThinkerError } from '../../common/errors/thinker-error';
import { optionalPositiveInteger } from '../../config/env.util';
import {
  MAX_TENANT_GAUGE_SERIES,
  proxyMetrics,
  type GaugeSample,
} from '../../metrics/proxy-metrics';
import type { IngestionContext } from '../../otlp/interfaces/ingestion-context.interface';

const RATE_WINDOW_MS = 60_000;
const DEFAULT_RATE_MAX_REQUESTS = 200;
const DEFAULT_IP_RATE_MAX_REQUESTS = 500;
const MAX_RATE_ENTRIES = 50_000;
const DEFAULT_CONCURRENCY_MAX = 10;
const CLEANUP_INTERVAL_MS = 60_000;

interface RateEntry {
  count: number;
  windowStart: number;
}

const RATE_LIMIT_CHECKED = Symbol('thinker.proxyRateLimitChecked');
type WithRateLimitChecked = { [RATE_LIMIT_CHECKED]?: boolean };

/** Marks a request whose M201/M202 counters were already charged at entry (e.g. background/async). */
export function markRateLimitChecked(req: object): void {
  (req as WithRateLimitChecked)[RATE_LIMIT_CHECKED] = true;
}

/** True when M201/M202 was already enforced on this exact request object (not inherited via prototype). */
export function isRateLimitChecked(req: object): boolean {
  return (
    Object.hasOwn(req, RATE_LIMIT_CHECKED) &&
    (req as WithRateLimitChecked)[RATE_LIMIT_CHECKED] === true
  );
}

@Injectable()
export class ProxyRateLimiter implements OnModuleDestroy {
  private readonly rates = new Map<string, RateEntry>();
  private readonly ipRates = new Map<string, RateEntry>();
  private readonly concurrency = new Map<string, number>();
  private readonly concurrencyMax =
    optionalPositiveInteger(process.env.THINKER_CONCURRENCY_MAX) ?? DEFAULT_CONCURRENCY_MAX;
  // Operator overrides must be plain positive integers; anything else keeps
  // the default so a typo in .env can never disable a guardrail.
  private readonly rateMaxRequests =
    optionalPositiveInteger(process.env.THINKER_RATE_MAX_REQUESTS) ?? DEFAULT_RATE_MAX_REQUESTS;
  private readonly ipRateMaxRequests =
    optionalPositiveInteger(process.env.THINKER_IP_RATE_MAX_REQUESTS) ??
    DEFAULT_IP_RATE_MAX_REQUESTS;
  private readonly cleanupTimer: ReturnType<typeof setInterval>;
  private readonly unregisterMetrics: () => void;

  constructor() {
    this.cleanupTimer = setInterval(() => this.evictExpired(), CLEANUP_INTERVAL_MS);
    if (typeof this.cleanupTimer === 'object' && 'unref' in this.cleanupTimer) {
      this.cleanupTimer.unref();
    }
    this.unregisterMetrics = proxyMetrics.registerGaugeCollector('proxy_rate_limiter', () =>
      this.collectMetrics(),
    );
  }

  onModuleDestroy(): void {
    clearInterval(this.cleanupTimer);
    this.unregisterMetrics();
  }

  /**
   * Check if the tenant is over the rate limit and increment the counter.
   * All requests count toward the limit (both successful and failed).
   */
  checkLimit(tenantId: string): void {
    const now = Date.now();
    let entry = this.rates.get(tenantId);

    if (!entry || now - entry.windowStart >= RATE_WINDOW_MS) {
      entry = { count: 0, windowStart: now };
    }

    if (entry.count >= this.rateMaxRequests) {
      proxyMetrics.recordRateLimitRejection('M201');
      throw new ThinkerError('M201', HttpStatus.TOO_MANY_REQUESTS);
    }

    entry.count++;
    // LRU touch: delete-then-set re-inserts at tail of insertion order so
    // evictLruIfNeeded() drops genuinely-stale entries instead of arbitrary
    // long-lived ones during overflow.
    this.rates.delete(tenantId);
    this.rates.set(tenantId, entry);
    this.evictLruIfNeeded();
  }

  /**
   * Check if the IP is over the per-IP rate limit and increment the counter.
   * This catches abuse even when many requests share a single tenantId (e.g. dev).
   */
  checkIpLimit(ip: string): void {
    const now = Date.now();
    let entry = this.ipRates.get(ip);

    if (!entry || now - entry.windowStart >= RATE_WINDOW_MS) {
      entry = { count: 0, windowStart: now };
    }

    if (entry.count >= this.ipRateMaxRequests) {
      proxyMetrics.recordRateLimitRejection('M202');
      throw new ThinkerError('M202', HttpStatus.TOO_MANY_REQUESTS);
    }

    entry.count++;
    // LRU touch — see checkLimit().
    this.ipRates.delete(ip);
    this.ipRates.set(ip, entry);
    this.evictIpLruIfNeeded();
  }

  acquireSlot(tenantId: string): void {
    const current = this.concurrency.get(tenantId) ?? 0;
    if (current >= this.concurrencyMax) {
      proxyMetrics.recordRateLimitRejection('M203');
      throw new ThinkerError('M203', HttpStatus.TOO_MANY_REQUESTS);
    }
    const next = current + 1;
    this.concurrency.set(tenantId, next);
    proxyMetrics.observeConcurrencySlotsAcquired(next);
  }

  releaseSlot(tenantId: string): void {
    const current = this.concurrency.get(tenantId) ?? 0;
    if (current <= 1) {
      this.concurrency.delete(tenantId);
    } else {
      this.concurrency.set(tenantId, current - 1);
    }
  }

  private collectMetrics(): GaugeSample[] {
    let totalSlots = 0;
    let maxSlots = 0;
    const activeEntries: Array<[string, number]> = [];
    for (const [tenantId, slots] of this.concurrency) {
      if (slots <= 0) continue;
      totalSlots += slots;
      if (slots > maxSlots) maxSlots = slots;
      activeEntries.push([tenantId, slots]);
    }
    const samples: GaugeSample[] = [
      {
        name: 'thinker_proxy_concurrency_slots_in_use_total',
        help: 'Total concurrent in-flight proxy slots currently held across all tenants.',
        value: totalSlots,
      },
      {
        name: 'thinker_proxy_concurrency_active_tenants',
        help: 'Number of tenants with at least one in-flight proxy slot.',
        value: activeEntries.length,
      },
      {
        name: 'thinker_proxy_concurrency_slots_max_per_tenant',
        help: 'Highest number of concurrent in-flight slots currently held by any single tenant.',
        value: maxSlots,
      },
      {
        name: 'thinker_proxy_concurrency_limit',
        help: 'Configured per-tenant concurrent in-flight request limit (THINKER_CONCURRENCY_MAX).',
        value: this.concurrencyMax,
      },
      {
        name: 'thinker_memory_cache_entries',
        help: 'Current entry count of in-memory backend caches and maps.',
        labels: { cache: 'rate_limit_tenants' },
        value: this.rates.size,
      },
      {
        name: 'thinker_memory_cache_entries',
        help: 'Current entry count of in-memory backend caches and maps.',
        labels: { cache: 'rate_limit_ips' },
        value: this.ipRates.size,
      },
    ];
    activeEntries.sort((a, b) => b[1] - a[1]);
    for (const [tenantId, slots] of activeEntries.slice(0, MAX_TENANT_GAUGE_SERIES)) {
      samples.push({
        name: 'thinker_proxy_tenant_in_flight_slots',
        help: 'Current in-flight proxy slots for an active tenant (capped at top 50 active tenants).',
        labels: { tenant_id: tenantId },
        value: slots,
      });
    }
    return samples;
  }

  private evictExpired(): void {
    const now = Date.now();
    for (const [key, entry] of this.rates) {
      if (now - entry.windowStart >= RATE_WINDOW_MS) {
        this.rates.delete(key);
      }
    }
    for (const [key, entry] of this.ipRates) {
      if (now - entry.windowStart >= RATE_WINDOW_MS) {
        this.ipRates.delete(key);
      }
    }
  }

  private evictLruIfNeeded(): void {
    while (this.rates.size > MAX_RATE_ENTRIES) {
      const oldest = this.rates.keys().next().value as string;
      this.rates.delete(oldest);
    }
  }

  private evictIpLruIfNeeded(): void {
    while (this.ipRates.size > MAX_RATE_ENTRIES) {
      const oldest = this.ipRates.keys().next().value as string;
      this.ipRates.delete(oldest);
    }
  }
}

/**
 * Guard that runs after `AgentKeyAuthGuard` and BEFORE route interceptors
 * (such as Multer file upload interceptors), enforcing M201/M202 before any
 * multipart payload is buffered in RAM and marking the request so downstream
 * handlers do not double-charge.
 */
@Injectable()
export class ProxyRateLimitGuard implements CanActivate {
  constructor(private readonly rateLimiter: ProxyRateLimiter) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context
      .switchToHttp()
      .getRequest<Request & { ingestionContext?: IngestionContext }>();
    const tenantId = req.ingestionContext?.tenantId;
    if (!tenantId || isRateLimitChecked(req)) return true;
    this.rateLimiter.checkLimit(tenantId);
    this.rateLimiter.checkIpLimit(req.ip ?? '');
    markRateLimitChecked(req);
    return true;
  }
}
