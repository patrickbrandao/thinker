import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { proxyAgentCacheSize } from '../common/outbound/outbound-proxy';
import { proxyMetrics, type GaugeSample } from './proxy-metrics';

interface PgPoolStats {
  totalCount?: number;
  idleCount?: number;
  waitingCount?: number;
}

@Injectable()
export class MetricsService {
  constructor(@Optional() @InjectDataSource() private readonly ds?: DataSource) {}

  async renderPrometheus(): Promise<string> {
    const extra: GaugeSample[] = [];
    const mem = process.memoryUsage();
    extra.push(
      {
        name: 'thinker_process_uptime_seconds',
        help: 'Process uptime in seconds.',
        value: Number(process.uptime().toFixed(3)),
      },
      {
        name: 'thinker_process_resident_memory_bytes',
        help: 'Process resident set size in bytes.',
        value: mem.rss,
      },
      {
        name: 'thinker_process_heap_used_bytes',
        help: 'V8 heap used in bytes.',
        value: mem.heapUsed,
      },
      {
        name: 'thinker_memory_cache_entries',
        help: 'Current entry count of in-memory backend caches and maps.',
        labels: { cache: 'outbound_proxy_agents' },
        value: proxyAgentCacheSize(),
      },
    );

    await this.collectDatabaseMetrics(extra);
    return proxyMetrics.renderPrometheus(extra);
  }

  private async collectDatabaseMetrics(out: GaugeSample[]): Promise<void> {
    if (!this.ds || !this.ds.isInitialized) return;

    const driver = this.ds.driver as { master?: PgPoolStats } | undefined;
    const pool = driver?.master;
    if (pool) {
      const states: Array<[string, number | undefined]> = [
        ['total', pool.totalCount],
        ['idle', pool.idleCount],
        ['waiting', pool.waitingCount],
      ];
      for (const [state, value] of states) {
        if (typeof value === 'number' && Number.isFinite(value)) {
          out.push({
            name: 'thinker_db_pool_connections',
            help: 'Current PostgreSQL connection pool counts by state.',
            labels: { state },
            value,
          });
        }
      }
    }

    const started = performance.now();
    try {
      await this.ds.query('SELECT 1');
      const seconds = (performance.now() - started) / 1000;
      proxyMetrics.observeDbPingDurationSeconds(seconds);
      out.push({
        name: 'thinker_db_pool_last_ping_duration_seconds',
        help: 'Duration of the most recent local PostgreSQL SELECT 1 pool ping in seconds.',
        value: Number(seconds.toFixed(6)),
      });
    } catch {
      // Do not fail scrape if DB is momentarily unavailable; pool gauges still report saturation.
    }
  }
}
