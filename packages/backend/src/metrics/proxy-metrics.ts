/**
 * Lightweight, zero-dependency local Prometheus metrics registry for the proxy
 * and runtime subsystems (ADR 0003: strictly local exposition, zero outbound
 * network calls).
 *
 * Cardinality rules:
 * - Never accept request IDs, user IDs, model names, or arbitrary error strings
 *   as metric labels.
 * - Dynamic tenant slot gauges are capped (`MAX_TENANT_GAUGE_SERIES`) to keep
 *   Prometheus scrape payloads bounded even under adversarial traffic.
 */

export const HOPS_HISTOGRAM_BUCKETS = [1, 2, 3, 4, 5, 8, 12] as const;
export const CONCURRENCY_SLOTS_BUCKETS = [1, 2, 4, 8, 16, 32, 64] as const;
export const DB_PING_DURATION_BUCKETS = [
  0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5,
] as const;

/** Hard cap on per-tenant active-slot series emitted during a scrape. */
export const MAX_TENANT_GAUGE_SERIES = 50;

export type RateLimitCode = 'M201' | 'M202' | 'M203';

export interface GaugeSample {
  name: string;
  help: string;
  labels?: Record<string, string>;
  value: number;
}

export type GaugeCollector = () => GaugeSample[];

interface HistogramState {
  readonly buckets: readonly number[];
  readonly counts: number[];
  sum: number;
  count: number;
}

function createHistogram(buckets: readonly number[]): HistogramState {
  return {
    buckets,
    counts: new Array<number>(buckets.length).fill(0),
    sum: 0,
    count: 0,
  };
}

function observeHistogram(h: HistogramState, value: number): void {
  if (!Number.isFinite(value) || value < 0) return;
  h.sum += value;
  h.count += 1;
  for (let i = 0; i < h.buckets.length; i++) {
    if (value <= h.buckets[i]!) h.counts[i]! += 1;
  }
}

export function escapePrometheusLabelValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/"/g, '\\"');
}

function formatLabels(labels?: Record<string, string>): string {
  if (!labels) return '';
  const entries = Object.entries(labels);
  if (entries.length === 0) return '';
  const inner = entries.map(([k, v]) => `${k}="${escapePrometheusLabelValue(v)}"`).join(',');
  return `{${inner}}`;
}

function sanitizeEnumLabel(raw: string): string {
  const normalized = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_');
  return normalized.length > 0 ? normalized.slice(0, 64) : 'unknown';
}

export class ProxyMetricsRegistry {
  private readonly warmupFailures = new Map<string, number>();
  private readonly streamFailures = new Map<string, number>();
  private readonly rateLimitRejections = new Map<RateLimitCode, number>();
  private hopsHistogram = createHistogram(HOPS_HISTOGRAM_BUCKETS);
  private concurrencySlotsHistogram = createHistogram(CONCURRENCY_SLOTS_BUCKETS);
  private dbPingDurationHistogram = createHistogram(DB_PING_DURATION_BUCKETS);
  private readonly gaugeCollectors = new Map<string, GaugeCollector>();

  recordWarmupFailure(reason: string): void {
    const key = sanitizeEnumLabel(reason);
    this.warmupFailures.set(key, (this.warmupFailures.get(key) ?? 0) + 1);
  }

  recordStreamFailure(reason: string): void {
    const key = sanitizeEnumLabel(reason);
    this.streamFailures.set(key, (this.streamFailures.get(key) ?? 0) + 1);
  }

  recordRateLimitRejection(code: RateLimitCode): void {
    this.rateLimitRejections.set(code, (this.rateLimitRejections.get(code) ?? 0) + 1);
  }

  observeRequestHops(hops: number): void {
    if (!Number.isFinite(hops) || hops < 1) return;
    observeHistogram(this.hopsHistogram, hops);
  }

  observeConcurrencySlotsAcquired(slotsInUse: number): void {
    if (!Number.isFinite(slotsInUse) || slotsInUse < 1) return;
    observeHistogram(this.concurrencySlotsHistogram, slotsInUse);
  }

  observeDbPingDurationSeconds(seconds: number): void {
    if (!Number.isFinite(seconds) || seconds < 0) return;
    observeHistogram(this.dbPingDurationHistogram, seconds);
  }

  registerGaugeCollector(id: string, collector: GaugeCollector): () => void {
    this.gaugeCollectors.set(id, collector);
    return () => {
      if (this.gaugeCollectors.get(id) === collector) {
        this.gaugeCollectors.delete(id);
      }
    };
  }

  renderPrometheus(extraGauges: GaugeSample[] = []): string {
    const lines: string[] = [];

    // 1. Histograms
    this.appendHistogram(
      lines,
      'thinker_proxy_request_hops',
      'Number of upstream provider route attempts per proxy request.',
      this.hopsHistogram,
    );
    this.appendHistogram(
      lines,
      'thinker_proxy_concurrency_slots_acquired',
      'Concurrent in-flight slots held by a tenant at slot acquisition time.',
      this.concurrencySlotsHistogram,
    );
    this.appendHistogram(
      lines,
      'thinker_db_pool_ping_duration_seconds',
      'Local PostgreSQL pool round-trip latency observed via SELECT 1.',
      this.dbPingDurationHistogram,
    );

    // 2. Counters
    this.appendCounterMap(
      lines,
      'thinker_proxy_warmup_failures_total',
      'Total streaming warm-up failures by reason.',
      'reason',
      this.warmupFailures,
    );
    this.appendCounterMap(
      lines,
      'thinker_proxy_stream_failures_total',
      'Total mid-stream StreamFailure errors by reason.',
      'reason',
      this.streamFailures,
    );
    this.appendCounterMap(
      lines,
      'thinker_proxy_rate_limit_rejections_total',
      'Total proxy requests rejected by in-memory rate or concurrency limits.',
      'code',
      this.rateLimitRejections,
    );

    // 3. Gauges (grouped by metric name so # HELP / # TYPE appear once per family)
    const grouped = new Map<string, { help: string; samples: GaugeSample[] }>();
    const addSample = (sample: GaugeSample) => {
      if (!Number.isFinite(sample.value)) return;
      let group = grouped.get(sample.name);
      if (!group) {
        group = { help: sample.help, samples: [] };
        grouped.set(sample.name, group);
      }
      group.samples.push(sample);
    };

    for (const collector of this.gaugeCollectors.values()) {
      try {
        for (const sample of collector()) addSample(sample);
      } catch {
        // Never fail a scrape if an individual collector throws during teardown.
      }
    }
    for (const sample of extraGauges) addSample(sample);

    for (const [name, { help, samples }] of grouped) {
      lines.push(`# HELP ${name} ${help}`);
      lines.push(`# TYPE ${name} gauge`);
      for (const s of samples) {
        lines.push(`${name}${formatLabels(s.labels)} ${s.value}`);
      }
    }

    return `${lines.join('\n')}\n`;
  }

  resetForTests(): void {
    this.warmupFailures.clear();
    this.streamFailures.clear();
    this.rateLimitRejections.clear();
    this.hopsHistogram = createHistogram(HOPS_HISTOGRAM_BUCKETS);
    this.concurrencySlotsHistogram = createHistogram(CONCURRENCY_SLOTS_BUCKETS);
    this.dbPingDurationHistogram = createHistogram(DB_PING_DURATION_BUCKETS);
    this.gaugeCollectors.clear();
  }

  private appendHistogram(lines: string[], name: string, help: string, h: HistogramState): void {
    lines.push(`# HELP ${name} ${help}`);
    lines.push(`# TYPE ${name} histogram`);
    for (let i = 0; i < h.buckets.length; i++) {
      lines.push(`${name}_bucket{le="${h.buckets[i]!}"} ${h.counts[i]!}`);
    }
    lines.push(`${name}_bucket{le="+Inf"} ${h.count}`);
    lines.push(`${name}_sum ${h.sum}`);
    lines.push(`${name}_count ${h.count}`);
  }

  private appendCounterMap(
    lines: string[],
    name: string,
    help: string,
    labelName: string,
    values: Map<string, number>,
  ): void {
    lines.push(`# HELP ${name} ${help}`);
    lines.push(`# TYPE ${name} counter`);
    for (const [key, count] of values) {
      lines.push(`${name}${formatLabels({ [labelName]: key })} ${count}`);
    }
  }
}

/** Shared process-local registry used by proxy hot paths and `MetricsService`. */
export const proxyMetrics = new ProxyMetricsRegistry();
