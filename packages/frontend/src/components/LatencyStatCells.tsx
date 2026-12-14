import { t } from '../i18n/index.js';
import { formatDuration, formatTokensPerSecond } from '../services/formatters.js';

/** Latency aggregates of one model or connection (#756). */
export interface LatencyStats {
  avg_ttft_ms?: number | null;
  p50_ttft_ms?: number | null;
  avg_tokens_per_second?: number | null;
  p50_tokens_per_second?: number | null;
}

/** Median TTFT and tokens/s cells; the mean shows on hover. */
export function LatencyStatCells({ stats }: { stats?: LatencyStats }) {
  const ttft = stats?.p50_ttft_ms;
  const tps = stats?.p50_tokens_per_second;
  return (
    <>
      <td
        className="num whitespace-nowrap"
        title={
          stats?.avg_ttft_ms != null
            ? t('overview.latency.mean', { value: formatDuration(stats.avg_ttft_ms) })
            : undefined
        }
      >
        {ttft != null ? formatDuration(ttft) : '—'}
      </td>
      <td
        className="num whitespace-nowrap"
        title={
          stats?.avg_tokens_per_second != null
            ? t('overview.latency.mean', {
                value: formatTokensPerSecond(stats.avg_tokens_per_second),
              })
            : undefined
        }
      >
        {tps != null ? formatTokensPerSecond(tps) : '—'}
      </td>
    </>
  );
}
