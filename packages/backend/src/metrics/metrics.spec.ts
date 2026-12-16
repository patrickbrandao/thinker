import { ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import type { DataSource } from 'typeorm';
import {
  MAX_TENANT_GAUGE_SERIES,
  ProxyMetricsRegistry,
  escapePrometheusLabelValue,
  proxyMetrics,
} from './proxy-metrics';
import { MetricsService } from './metrics.service';
import { MetricsController, isMetricsEnabled } from './metrics.controller';
import { ProxyRateLimiter } from '../routing/proxy/proxy-rate-limiter';

const mockGetSession = jest.fn();
jest.mock('../auth/auth.instance', () => ({
  auth: {
    api: {
      getSession: (...args: unknown[]) => mockGetSession(...args),
    },
  },
}));
jest.mock('better-auth/node', () => ({
  fromNodeHeaders: jest.fn(() => new Headers()),
}));

describe('ProxyMetricsRegistry', () => {
  it('renders histograms, counters, and grouped gauges in Prometheus text format', () => {
    const reg = new ProxyMetricsRegistry();
    reg.observeRequestHops(1);
    reg.observeRequestHops(3);
    reg.observeConcurrencySlotsAcquired(2);
    reg.recordWarmupFailure('timeout');
    reg.recordWarmupFailure('timeout');
    reg.recordStreamFailure('stream_idle_timeout');
    reg.recordRateLimitRejection('M203');
    reg.registerGaugeCollector('test', () => [
      {
        name: 'thinker_memory_cache_entries',
        help: 'Current entry count.',
        labels: { cache: 'a' },
        value: 4,
      },
      {
        name: 'thinker_memory_cache_entries',
        help: 'Current entry count.',
        labels: { cache: 'b' },
        value: 9,
      },
    ]);

    const text = reg.renderPrometheus();
    expect(text).toContain('# TYPE thinker_proxy_request_hops histogram');
    expect(text).toContain('thinker_proxy_request_hops_bucket{le="1"} 1');
    expect(text).toContain('thinker_proxy_request_hops_bucket{le="2"} 1');
    expect(text).toContain('thinker_proxy_request_hops_bucket{le="3"} 2');
    expect(text).toContain('thinker_proxy_request_hops_bucket{le="+Inf"} 2');
    expect(text).toContain('thinker_proxy_request_hops_sum 4');
    expect(text).toContain('thinker_proxy_request_hops_count 2');

    expect(text).toContain('thinker_proxy_warmup_failures_total{reason="timeout"} 2');
    expect(text).toContain('thinker_proxy_stream_failures_total{reason="stream_idle_timeout"} 1');
    expect(text).toContain('thinker_proxy_rate_limit_rejections_total{code="M203"} 1');

    // Grouped gauge family emits # HELP / # TYPE once
    expect(text.match(/# TYPE thinker_memory_cache_entries gauge/g)).toHaveLength(1);
    expect(text).toContain('thinker_memory_cache_entries{cache="a"} 4');
    expect(text).toContain('thinker_memory_cache_entries{cache="b"} 9');
  });

  it('escapes special characters in Prometheus label values', () => {
    expect(escapePrometheusLabelValue('a\\b"c\nd')).toBe('a\\\\b\\"c\\nd');
  });
});

describe('ProxyRateLimiter metrics integration', () => {
  afterEach(() => {
    proxyMetrics.resetForTests();
  });

  it('exposes in-flight slots, rate-limit rejection counters, and caps per-tenant cardinality', () => {
    const limiter = new ProxyRateLimiter();
    try {
      for (let i = 0; i < MAX_TENANT_GAUGE_SERIES + 10; i++) {
        limiter.acquireSlot(`tenant-${i}`);
      }
      limiter.acquireSlot('tenant-0');

      const out = proxyMetrics.renderPrometheus();
      expect(out).toContain(
        `thinker_proxy_concurrency_slots_in_use_total ${MAX_TENANT_GAUGE_SERIES + 11}`,
      );
      expect(out).toContain(
        `thinker_proxy_concurrency_active_tenants ${MAX_TENANT_GAUGE_SERIES + 10}`,
      );
      expect(out).toContain('thinker_proxy_concurrency_slots_max_per_tenant 2');

      const tenantSeries = out.match(/^thinker_proxy_tenant_in_flight_slots\{/gm) ?? [];
      expect(tenantSeries).toHaveLength(MAX_TENANT_GAUGE_SERIES);
      expect(out).toContain('thinker_proxy_tenant_in_flight_slots{tenant_id="tenant-0"} 2');
    } finally {
      limiter.onModuleDestroy();
    }
  });

  it('counts M203 rejections when concurrency limit is reached', () => {
    const prev = process.env['THINKER_CONCURRENCY_MAX'];
    process.env['THINKER_CONCURRENCY_MAX'] = '1';
    const limiter = new ProxyRateLimiter();
    try {
      limiter.acquireSlot('t1');
      expect(() => limiter.acquireSlot('t1')).toThrow();
      const out = proxyMetrics.renderPrometheus();
      expect(out).toContain('thinker_proxy_rate_limit_rejections_total{code="M203"} 1');
    } finally {
      limiter.onModuleDestroy();
      if (prev === undefined) delete process.env['THINKER_CONCURRENCY_MAX'];
      else process.env['THINKER_CONCURRENCY_MAX'] = prev;
    }
  });
});

describe('MetricsService', () => {
  afterEach(() => {
    proxyMetrics.resetForTests();
  });

  it('collects process gauges, outbound proxy cache size, and PostgreSQL pool stats/ping', async () => {
    const ds = {
      isInitialized: true,
      driver: {
        master: {
          totalCount: 6,
          idleCount: 4,
          waitingCount: 1,
        },
      },
      query: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
    } as unknown as DataSource;

    const svc = new MetricsService(ds);
    const out = await svc.renderPrometheus();

    expect(out).toContain('thinker_process_uptime_seconds ');
    expect(out).toContain('thinker_process_resident_memory_bytes ');
    expect(out).toContain('thinker_memory_cache_entries{cache="outbound_proxy_agents"} ');
    expect(out).toContain('thinker_db_pool_connections{state="total"} 6');
    expect(out).toContain('thinker_db_pool_connections{state="idle"} 4');
    expect(out).toContain('thinker_db_pool_connections{state="waiting"} 1');
    expect(out).toContain('thinker_db_pool_ping_duration_seconds_count 1');
    expect(out).toContain('thinker_db_pool_last_ping_duration_seconds ');
  });

  it('still renders metrics when the DB ping fails', async () => {
    const ds = {
      isInitialized: true,
      driver: { master: { totalCount: 10, idleCount: 0, waitingCount: 5 } },
      query: jest.fn().mockRejectedValue(new Error('pool exhausted')),
    } as unknown as DataSource;

    const svc = new MetricsService(ds);
    const out = await svc.renderPrometheus();
    expect(out).toContain('thinker_db_pool_connections{state="waiting"} 5');
    expect(out).toContain('thinker_db_pool_ping_duration_seconds_count 0');
  });
});

describe('MetricsController', () => {
  const savedEnabled = process.env['THINKER_METRICS_ENABLED'];
  const savedToken = process.env['THINKER_METRICS_TOKEN'];

  const renderPrometheus = jest.fn().mockResolvedValue('# TYPE test gauge\ntest 1\n');
  const apiKeyAuth = { authenticate: jest.fn() };
  const tenantCache = { resolveAccess: jest.fn() };

  function makeController() {
    return new MetricsController(
      { renderPrometheus } as unknown as MetricsService,
      apiKeyAuth as never,
      tenantCache as never,
    );
  }

  function makeReq(headers: Record<string, string> = {}): Request {
    return { headers } as unknown as Request;
  }

  beforeEach(() => {
    delete process.env['THINKER_METRICS_ENABLED'];
    delete process.env['THINKER_METRICS_TOKEN'];
    jest.clearAllMocks();
  });

  afterAll(() => {
    if (savedEnabled === undefined) delete process.env['THINKER_METRICS_ENABLED'];
    else process.env['THINKER_METRICS_ENABLED'] = savedEnabled;
    if (savedToken === undefined) delete process.env['THINKER_METRICS_TOKEN'];
    else process.env['THINKER_METRICS_TOKEN'] = savedToken;
  });

  it('is disabled by default and answers 404', async () => {
    expect(isMetricsEnabled({})).toBe(false);
    await expect(makeController().getMetrics(makeReq())).rejects.toThrow(NotFoundException);
  });

  it('accepts a valid THINKER_METRICS_TOKEN bearer header and rejects invalid tokens', async () => {
    process.env['THINKER_METRICS_TOKEN'] = 'scrape-secret-123';
    expect(isMetricsEnabled()).toBe(true);

    const ok = await makeController().getMetrics(
      makeReq({ authorization: 'Bearer scrape-secret-123' }),
    );
    expect(ok).toContain('test 1');

    await expect(
      makeController().getMetrics(makeReq({ authorization: 'Bearer wrong-token' })),
    ).rejects.toThrow(UnauthorizedException);

    await expect(makeController().getMetrics(makeReq())).rejects.toThrow(UnauthorizedException);
  });

  it('allows instance-admin API keys and rejects non-admin API keys when THINKER_METRICS_ENABLED=true', async () => {
    process.env['THINKER_METRICS_ENABLED'] = 'true';

    apiKeyAuth.authenticate.mockResolvedValueOnce({
      kind: 'root',
      keyId: null,
      keyName: 'root',
      expiresAt: null,
      ctx: { tenantId: 't1', userId: 'u1', role: 'owner', isInstanceAdmin: true },
    });
    await expect(
      makeController().getMetrics(makeReq({ 'x-api-key': 'thk_root_x' })),
    ).resolves.toContain('test 1');

    apiKeyAuth.authenticate.mockResolvedValueOnce({
      kind: 'api_key',
      keyId: 'k1',
      keyName: 'org-admin',
      expiresAt: null,
      ctx: { tenantId: 't1', userId: 'u2', role: 'admin', isInstanceAdmin: false },
    });
    await expect(
      makeController().getMetrics(makeReq({ 'x-api-key': 'thk_adm_x' })),
    ).rejects.toThrow(ForbiddenException);
  });

  it('allows instance-admin session cookies and rejects non-admin sessions', async () => {
    process.env['THINKER_METRICS_ENABLED'] = 'true';

    mockGetSession.mockResolvedValueOnce({ user: { id: 'admin-1' } });
    tenantCache.resolveAccess.mockResolvedValueOnce({
      tenantId: 't1',
      role: 'owner',
      isInstanceAdmin: true,
    });
    await expect(
      makeController().getMetrics(makeReq({ cookie: 'better-auth.session=abc' })),
    ).resolves.toContain('test 1');

    mockGetSession.mockResolvedValueOnce({ user: { id: 'member-1' } });
    tenantCache.resolveAccess.mockResolvedValueOnce({
      tenantId: 't1',
      role: 'member',
      isInstanceAdmin: false,
    });
    await expect(
      makeController().getMetrics(makeReq({ cookie: 'better-auth.session=xyz' })),
    ).rejects.toThrow(ForbiddenException);
  });
});
